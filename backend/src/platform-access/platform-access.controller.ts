import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard, type AuthenticatedRequest } from '../auth/guards/jwt-auth.guard.js';
import { PlatformAdminGuard } from '../auth/guards/platform-admin.guard.js';
import { AcceptPlatformInvitationDto, InvitePlatformReviewerDto, UpdateReviewerStatusDto } from './dto/platform-access.dto.js';
import { PlatformAccessService } from './platform-access.service.js';

@Controller('platform-access')
export class PlatformAccessController {
  constructor(private readonly platformAccess: PlatformAccessService) {}

  @Get('invitation')
  invitation(@Query('token') token: string) {
    return this.platformAccess.invitationDetails(token ?? '');
  }

  @Post('accept')
  @HttpCode(HttpStatus.OK)
  accept(@Body() dto: AcceptPlatformInvitationDto, @Req() request: Request) {
    return this.platformAccess.acceptInvitation(dto.token, dto.newPassword, request.ip ?? request.socket.remoteAddress ?? 'unknown');
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  me(@Req() request: AuthenticatedRequest) {
    return this.platformAccess.me(request.user.id);
  }
}

@Controller('platform-access/admin')
@UseGuards(JwtAuthGuard, PlatformAdminGuard)
export class PlatformAdminController {
  constructor(private readonly platformAccess: PlatformAccessService) {}

  @Get('reviewers')
  reviewers() {
    return this.platformAccess.listReviewers();
  }

  @Post('invitations')
  invite(@Body() dto: InvitePlatformReviewerDto, @Req() request: AuthenticatedRequest) {
    return this.platformAccess.inviteReviewer(dto, request.user.id);
  }

  @Patch('reviewers/:userId/status')
  updateReviewerStatus(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: UpdateReviewerStatusDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.platformAccess.updateReviewerStatus(userId, dto.status, request.user.id);
  }

  @Post('reviewers/:userId/promote-admin')
  promoteReviewer(@Param('userId', ParseUUIDPipe) userId: string, @Req() request: AuthenticatedRequest) {
    return this.platformAccess.promoteReviewerToAdmin(userId, request.user.id);
  }

  @Delete('invitations/:invitationId')
  @HttpCode(HttpStatus.OK)
  revokeInvitation(@Param('invitationId', ParseUUIDPipe) id: string, @Req() request: AuthenticatedRequest) {
    return this.platformAccess.revokeInvitation(id, request.user.id);
  }
}
