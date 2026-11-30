import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { AuthRateLimitModule } from '../auth/auth-rate-limit.module.js';
import { PlatformAdminGuard } from '../auth/guards/platform-admin.guard.js';
import { AuditModule } from '../audit/audit.module.js';
import { IamModule } from '../iam/iam.module.js';
import { PlatformAdminController, PlatformAccessController } from './platform-access.controller.js';
import { PlatformAccessService } from './platform-access.service.js';

@Module({
  imports: [AuthModule, AuthRateLimitModule, AuditModule, IamModule],
  controllers: [PlatformAccessController, PlatformAdminController],
  providers: [PlatformAccessService, PlatformAdminGuard],
})
export class PlatformAccessModule {}
