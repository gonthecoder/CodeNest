import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import {
  AuthUser,
  CurrentUser,
  JwtAuthGuard,
  ParseMongoIdPipe,
} from '../common';
import { AuthService } from './auth.service';
import {
  EmailDto,
  GoogleStartDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
  VerifyEmailDto,
} from './dto/authentication.dto';
import { AvatarConfirmDto, AvatarUploadDto } from './dto/avatar.dto';
import { ProfileDto } from './dto/profile.dto';
@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}
  @Get('capabilities') capabilities() {
    return this.auth.capabilities();
  }
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.auth.register(dto);
  }
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @Post('resend-verification')
  resend(@Body() dto: EmailDto) {
    return this.auth.resendVerification(dto);
  }
  @Post('verify-email') verify(@Body() dto: VerifyEmailDto) {
    return this.auth.verifyEmail(dto.token);
  }
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('forgot-password')
  forgotPassword(@Body() dto: EmailDto) {
    return this.auth.forgotPassword(dto);
  }
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('reset-password')
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.auth.resetPassword(dto);
  }
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('login')
  login(@Body() dto: LoginDto, @Res({ passthrough: true }) response: Response) {
    return this.auth.login(dto, response);
  }
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @Post('refresh')
  refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.auth.refresh(request.cookies?.codenest_refresh, response);
  }
  @HttpCode(HttpStatus.OK) @Post('logout') logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.auth.logout(request.cookies?.codenest_refresh, response);
  }
  @Get('google') google(
    @Query() query: GoogleStartDto,
    @Res() response: Response,
  ) {
    return this.auth.googleStart(response, query.requestedRole || 'student');
  }
  @Get('google/callback') callback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    return this.auth.googleCallback(code, state, error, request, response);
  }
}

@ApiTags('profile')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class ProfileController {
  constructor(private readonly auth: AuthService) {}
  @Get('me') me(@CurrentUser() user: AuthUser) {
    return this.auth.profile(user.id);
  }
  @Patch('me') update(@CurrentUser() user: AuthUser, @Body() dto: ProfileDto) {
    return this.auth.updateProfile(user.id, dto);
  }
  @Get('me/overview') overview(@CurrentUser() user: AuthUser) {
    return this.auth.profileOverview(user.id);
  }
  @Post('me/avatar/upload-url') avatarUpload(
    @CurrentUser() user: AuthUser,
    @Body() dto: AvatarUploadDto,
  ) {
    return this.auth.avatarUploadUrl(user.id, dto);
  }
  @Post('me/avatar/confirm') confirmAvatar(
    @CurrentUser() user: AuthUser,
    @Body() dto: AvatarConfirmDto,
  ) {
    return this.auth.confirmAvatar(user.id, dto);
  }
  @Delete('me/learning-data') clear(@CurrentUser() user: AuthUser) {
    return this.auth.clearLearningData(user.id);
  }
  @Delete('me/learning-data/:scope') clearCategory(
    @CurrentUser() user: AuthUser,
    @Param('scope') scope: 'progress' | 'assessments' | 'subjects' | 'all',
  ) {
    return this.auth.clearLearningData(user.id, scope);
  }
}

@ApiTags('tutors')
@Controller('tutors')
export class TutorProfileController {
  constructor(private readonly auth: AuthService) {}
  @Get(':id') profile(@Param('id', ParseMongoIdPipe) id: string) {
    return this.auth.publicTutorProfile(id);
  }
}

@ApiTags('users')
@Controller('users')
export class UserProfileController {
  constructor(private readonly auth: AuthService) {}
  @Get(':id') profile(@Param('id', ParseMongoIdPipe) id: string) {
    return this.auth.publicUserProfile(id);
  }
}
