import { ForbiddenException, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { AuthenticatedRequest } from './jwt-auth.guard.js';

@Injectable()
export class PlatformAdminGuard implements CanActivate {
  constructor(private readonly db: DataSource) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const admins = await this.db.query(
      'SELECT 1 FROM vendor.platform_admins WHERE user_id = $1 AND is_active = true',
      [request.user.id],
    );
    if (!admins.length) throw new ForbiddenException('Platform administrator access is required');
    return true;
  }
}
