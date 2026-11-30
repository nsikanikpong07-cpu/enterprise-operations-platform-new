import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreatePlatformAccessProvisioning1791762400000 implements MigrationInterface {
  name = 'CreatePlatformAccessProvisioning1791762400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS vendor.platform_admins (
        user_id uuid PRIMARY KEY REFERENCES iam.users(id) ON DELETE CASCADE,
        is_active boolean NOT NULL DEFAULT true,
        granted_at timestamptz NOT NULL DEFAULT now(),
        granted_by uuid REFERENCES iam.users(id) ON DELETE SET NULL
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS vendor.platform_invitations (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        email varchar(255) NOT NULL,
        first_name varchar(100) NOT NULL,
        last_name varchar(100) NOT NULL,
        role varchar(30) NOT NULL CHECK (role IN ('platform_admin', 'platform_reviewer')),
        token_hash varchar(64) NOT NULL UNIQUE,
        invited_by uuid REFERENCES iam.users(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        accepted_at timestamptz,
        revoked_at timestamptz
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_platform_invitations_pending
      ON vendor.platform_invitations (role, expires_at)
      WHERE accepted_at IS NULL AND revoked_at IS NULL
    `);
    await queryRunner.query(`ALTER TABLE iam.auth_mail_outbox ALTER COLUMN user_id DROP NOT NULL`);
    await queryRunner.query(`ALTER TABLE iam.auth_mail_outbox ADD COLUMN IF NOT EXISTS purpose varchar(30) NOT NULL DEFAULT 'password_reset'`);
    await queryRunner.query(`ALTER TABLE iam.auth_mail_outbox ADD COLUMN IF NOT EXISTS reference_id uuid`);
    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE iam.auth_mail_outbox
          ADD CONSTRAINT auth_mail_outbox_purpose_check
          CHECK (purpose IN ('password_reset', 'platform_invitation'));
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$
    `);
    await queryRunner.query(`
      DO $$ BEGIN
        ALTER TABLE iam.auth_mail_outbox
          ADD CONSTRAINT auth_mail_outbox_invitation_fk
          FOREIGN KEY (reference_id) REFERENCES vendor.platform_invitations(id) ON DELETE CASCADE;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$
    `);
  }

  async down(): Promise<void> {
    throw new Error('Platform access records must be reviewed before rollback');
  }
}
