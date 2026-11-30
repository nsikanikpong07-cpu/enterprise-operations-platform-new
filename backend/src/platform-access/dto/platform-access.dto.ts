import { IsEmail, IsIn, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';

export class InvitePlatformReviewerDto {
  @IsEmail()
  @MaxLength(255)
  email!: string;

  @IsString()
  @Length(1, 100)
  firstName!: string;

  @IsString()
  @Length(1, 100)
  lastName!: string;
}

export class AcceptPlatformInvitationDto {
  @IsString()
  @Length(43, 43)
  @Matches(/^[A-Za-z0-9_-]+$/)
  token!: string;

  @IsOptional()
  @IsString()
  @Length(15, 128)
  newPassword?: string;
}

export class UpdateReviewerStatusDto {
  @IsIn(['active', 'inactive'])
  status!: 'active' | 'inactive';
}
