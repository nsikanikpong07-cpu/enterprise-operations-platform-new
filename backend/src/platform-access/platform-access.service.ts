import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { DataSource } from 'typeorm';
import { AuditWriterService } from '../audit/providers/audit-writer.service.js';
import { PASSWORD_HASHER, type PasswordHasher } from '../iam/providers/password-hasher.provider.js';
import { AuthRateLimitService } from '../auth/providers/auth-rate-limit.service.js';
import { PasswordMailService } from '../auth/providers/password-mail.service.js';
import type { InvitePlatformReviewerDto } from './dto/platform-access.dto.js';

type PlatformRole = 'platform_admin' | 'platform_reviewer';

@Injectable()
export class PlatformAccessService {
  constructor(
    private readonly db: DataSource,
    private readonly mail: PasswordMailService,
    private readonly rateLimit: AuthRateLimitService,
    private readonly audit: AuditWriterService,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
  ) {}

  async me(userId: string) {
    const rows = await this.db.query(`
      SELECT EXISTS (SELECT 1 FROM vendor.platform_admins WHERE user_id=$1 AND is_active=true) AS is_admin,
             EXISTS (SELECT 1 FROM vendor.platform_reviewers WHERE user_id=$1 AND is_active=true) AS is_reviewer
    `, [userId]);
    return { isPlatformAdmin: rows[0]?.is_admin === true, isPlatformReviewer: rows[0]?.is_reviewer === true };
  }

  async bootstrapFirstAdmin(email: string, firstName: string, lastName: string) {
    return this.createInvitation('platform_admin', { email, firstName, lastName }, null, true);
  }

  async inviteReviewer(dto: InvitePlatformReviewerDto, actorId: string) {
    return this.createInvitation('platform_reviewer', dto, actorId, false);
  }

  private async createInvitation(role: PlatformRole, input: InvitePlatformReviewerDto, actorId: string | null, bootstrap: boolean) {
    const email = input.email.trim().toLowerCase();
    const firstName = input.firstName.trim();
    const lastName = input.lastName.trim();
    if (!firstName || !lastName) throw new BadRequestException('First and last name are required.');

    const token = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const encrypted = this.mail.encrypt(email, token, 'platform_invitation');
    let invitationId = '';
    await this.db.transaction(async (manager) => {
      if (bootstrap) {
        await manager.query("SELECT pg_advisory_xact_lock(hashtext('platform-admin-bootstrap'))");
        const admins = await manager.query('SELECT 1 FROM vendor.platform_admins LIMIT 1');
        if (admins.length) throw new ConflictException('The first platform admin has already been set up.');
        const pending = await manager.query(`
          SELECT 1 FROM vendor.platform_invitations
          WHERE role='platform_admin' AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>now()
          LIMIT 1
        `);
        if (pending.length) throw new ConflictException('A first platform admin invitation is already pending.');
      } else {
        const pending = await manager.query(`
          SELECT id FROM vendor.platform_invitations
          WHERE LOWER(BTRIM(email))=$1 AND role='platform_reviewer'
            AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>now()
          FOR UPDATE
        `, [email]);
        for (const row of pending) {
          await manager.query('UPDATE vendor.platform_invitations SET revoked_at=now() WHERE id=$1', [row.id]);
          await manager.query("UPDATE iam.auth_mail_outbox SET status='cancelled',payload=NULL WHERE reference_id=$1 AND status IN ('pending','processing')", [row.id]);
        }
      }

      const rows = await manager.query(`
        INSERT INTO vendor.platform_invitations (email,first_name,last_name,role,token_hash,invited_by,expires_at)
        VALUES ($1,$2,$3,$4,$5,$6,now()+interval '24 hours')
        RETURNING id
      `, [email, firstName, lastName, role, tokenHash, actorId]);
      invitationId = rows[0].id;
      await manager.query(`
        INSERT INTO iam.auth_mail_outbox (payload,user_id,purpose,reference_id,expires_at)
        VALUES ($1,NULL,'platform_invitation',$2,now()+interval '24 hours')
      `, [encrypted, invitationId]);
      await this.audit.write(manager, {
        action: role === 'platform_admin' ? 'platform_admin_invited' : 'platform_reviewer_invited',
        entityType: 'platform_invitation',
        entityId: invitationId,
        actorId,
        newValues: { roleName: role, status: 'pending', targetEmail: email },
      });
    });
    return { id: invitationId, email, status: 'pending', expiresInHours: 24 };
  }

  async invitationDetails(token: string) {
    const hash = createHash('sha256').update(token).digest('hex');
    const rows = await this.db.query(`
      SELECT id,email,first_name,last_name,role,expires_at FROM vendor.platform_invitations
      WHERE token_hash=$1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>now()
    `, [hash]);
    const invitation = rows[0];
    if (!invitation) throw new BadRequestException('This invitation is invalid or has expired. Ask the platform admin for a new invitation.');
    const existing = await this.db.query('SELECT status FROM iam.users WHERE LOWER(BTRIM(email))=$1', [invitation.email]);
    if (existing[0] && existing[0].status !== 'active') throw new BadRequestException('This account is inactive. Contact the platform admin.');
    return {
      email: invitation.email,
      firstName: invitation.first_name,
      lastName: invitation.last_name,
      role: invitation.role,
      expiresAt: invitation.expires_at,
      requiresPassword: !existing.length,
    };
  }

  async acceptInvitation(token: string, newPassword: string | undefined, ip: string) {
    await this.rateLimit.consume('invite_accept', ip);
    const hash = createHash('sha256').update(token).digest('hex');
    const candidates = await this.db.query('SELECT email FROM vendor.platform_invitations WHERE token_hash=$1', [hash]);
    if (!candidates[0]) throw new BadRequestException('This invitation is invalid or has expired.');
    const email = candidates[0].email as string;

    await this.db.transaction(async (manager) => {
      const invitations = await manager.query(`
        SELECT id,email,first_name,last_name,role FROM vendor.platform_invitations
        WHERE token_hash=$1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>now()
        FOR UPDATE
      `, [hash]);
      const invitation = invitations[0];
      if (!invitation) throw new BadRequestException('This invitation is invalid or has expired.');

      if (invitation.role === 'platform_admin') {
        await manager.query("SELECT pg_advisory_xact_lock(hashtext('platform-admin-bootstrap'))");
        const admins = await manager.query('SELECT 1 FROM vendor.platform_admins LIMIT 1');
        if (admins.length) throw new ConflictException('A platform admin is already active or has previously been provisioned.');
      }

      let users = await manager.query('SELECT id,status FROM iam.users WHERE LOWER(BTRIM(email))=$1 FOR UPDATE', [email]);
      let userId: string;
      if (users[0]) {
        if (users[0].status !== 'active') throw new BadRequestException('This account is inactive. Contact the platform admin.');
        userId = users[0].id;
      } else {
        if (!newPassword) throw new BadRequestException('Choose a password to finish setting up this account.');
        const passwordHash = await this.hasher.hash(newPassword);
        const inserted = await manager.query(`
          INSERT INTO iam.users (email,password_hash,first_name,last_name,status)
          VALUES ($1,$2,$3,$4,'active') RETURNING id
        `, [email, passwordHash, invitation.first_name, invitation.last_name]);
        userId = inserted[0].id;
      }

      if (invitation.role === 'platform_admin') {
        await manager.query('INSERT INTO vendor.platform_admins (user_id,is_active,granted_by) VALUES ($1,true,NULL)', [userId]);
      } else {
        await manager.query(`
          INSERT INTO vendor.platform_reviewers (user_id,is_active,granted_at)
          VALUES ($1,true,now())
          ON CONFLICT (user_id) DO UPDATE SET is_active=true,granted_at=now()
        `, [userId]);
      }
      await manager.query('UPDATE vendor.platform_invitations SET accepted_at=now() WHERE id=$1', [invitation.id]);
      await manager.query("UPDATE iam.auth_mail_outbox SET status='cancelled',payload=NULL WHERE reference_id=$1 AND status IN ('pending','processing')", [invitation.id]);
      await manager.query('UPDATE iam.users SET auth_version=auth_version+1,updated_at=now() WHERE id=$1', [userId]);
      await this.audit.write(manager, {
        action: invitation.role === 'platform_admin' ? 'platform_admin_activated' : 'platform_reviewer_activated',
        entityType: 'platform_user',
        entityId: userId,
        actorId: userId,
        newValues: { roleName: invitation.role, status: 'active', targetEmail: email },
      });
    });
    return { message: 'Platform access is set up. Sign in with your account to continue.' };
  }

  async listReviewers() {
    const [reviewers, invitations] = await Promise.all([
      this.db.query(`
        SELECT u.id,u.email,u.first_name,u.last_name,r.is_active,r.granted_at
             ,EXISTS (SELECT 1 FROM vendor.platform_admins a WHERE a.user_id=u.id AND a.is_active=true) AS is_platform_admin
        FROM vendor.platform_reviewers r JOIN iam.users u ON u.id=r.user_id
        ORDER BY r.granted_at DESC
      `),
      this.db.query(`
        SELECT id,email,first_name,last_name,expires_at,created_at,
          CASE WHEN expires_at<=now() THEN 'expired' ELSE 'pending' END AS status
        FROM vendor.platform_invitations
        WHERE role='platform_reviewer' AND accepted_at IS NULL AND revoked_at IS NULL
        ORDER BY created_at DESC
      `),
    ]);
    return { reviewers, invitations };
  }

  async updateReviewerStatus(targetUserId: string, status: 'active' | 'inactive', actorId: string) {
    await this.db.transaction(async (manager) => {
      const rows = await manager.query(`
        SELECT r.user_id,r.is_active,u.email FROM vendor.platform_reviewers r
        JOIN iam.users u ON u.id=r.user_id WHERE r.user_id=$1 FOR UPDATE
      `, [targetUserId]);
      if (!rows[0]) throw new NotFoundException('Platform reviewer not found.');
      const administrator = await manager.query('SELECT 1 FROM vendor.platform_admins WHERE user_id=$1 AND is_active=true', [targetUserId]);
      if (administrator.length) throw new ConflictException('Reviewer access for an administrator cannot be changed from this control.');
      const isActive = status === 'active';
      await manager.query('UPDATE vendor.platform_reviewers SET is_active=$2 WHERE user_id=$1', [targetUserId, isActive]);
      await manager.query('UPDATE iam.users SET auth_version=auth_version+1,updated_at=now() WHERE id=$1', [targetUserId]);
      await this.audit.write(manager, {
        action: isActive ? 'platform_reviewer_reactivated' : 'platform_reviewer_deactivated',
        entityType: 'platform_user',
        entityId: targetUserId,
        actorId,
        oldValues: { status: rows[0].is_active ? 'active' : 'inactive' },
        newValues: { status, roleName: 'platform_reviewer', targetEmail: rows[0].email },
      });
    });
    return { message: `Reviewer ${status === 'active' ? 'activated' : 'deactivated'}.` };
  }

  async promoteReviewerToAdmin(targetUserId: string, actorId: string) {
    await this.db.transaction(async (manager) => {
      const rows = await manager.query(`
        SELECT u.id,u.email,r.is_active FROM vendor.platform_reviewers r
        JOIN iam.users u ON u.id=r.user_id WHERE r.user_id=$1 FOR UPDATE
      `, [targetUserId]);
      if (!rows[0]) throw new NotFoundException('Platform reviewer not found.');
      if (!rows[0].is_active) throw new ConflictException('Reactivate the reviewer before promoting them.');
      const current = await manager.query('SELECT is_active FROM vendor.platform_admins WHERE user_id=$1 FOR UPDATE', [targetUserId]);
      if (current[0]?.is_active) throw new ConflictException('This user is already a platform admin.');
      await manager.query(`
        INSERT INTO vendor.platform_admins (user_id,is_active,granted_by)
        VALUES ($1,true,$2)
        ON CONFLICT (user_id) DO UPDATE SET is_active=true,granted_at=now(),granted_by=$2
      `, [targetUserId, actorId]);
      await manager.query('UPDATE iam.users SET auth_version=auth_version+1,updated_at=now() WHERE id=$1', [targetUserId]);
      await this.audit.write(manager, {
        action: 'platform_user_promoted',
        entityType: 'platform_user',
        entityId: targetUserId,
        actorId,
        oldValues: { roleName: 'platform_reviewer' },
        newValues: { roleName: 'platform_admin', status: 'active', targetEmail: rows[0].email },
      });
    });
    return { message: 'Reviewer promoted to platform admin.' };
  }

  async revokeInvitation(invitationId: string, actorId: string) {
    await this.db.transaction(async (manager) => {
      const rows = await manager.query(`
        UPDATE vendor.platform_invitations SET revoked_at=now()
        WHERE id=$1 AND role='platform_reviewer' AND accepted_at IS NULL AND revoked_at IS NULL
        RETURNING email
      `, [invitationId]);
      if (!rows[0]) throw new NotFoundException('Pending reviewer invitation not found.');
      await manager.query("UPDATE iam.auth_mail_outbox SET status='cancelled',payload=NULL WHERE reference_id=$1 AND status IN ('pending','processing')", [invitationId]);
      await this.audit.write(manager, {
        action: 'platform_reviewer_invitation_revoked',
        entityType: 'platform_invitation',
        entityId: invitationId,
        actorId,
        newValues: { roleName: 'platform_reviewer', status: 'revoked', targetEmail: rows[0].email },
      });
    });
    return { message: 'Invitation revoked.' };
  }
}
