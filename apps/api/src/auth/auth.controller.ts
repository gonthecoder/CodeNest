import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AuthUser, CurrentUser, JwtAuthGuard } from '../common';
import { AuthService, EmailDto, LoginDto, ProfileDto, RegisterDto } from './auth.service';
@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}
  @Get('capabilities') capabilities() { return this.auth.capabilities(); }
  @Post('register') register(@Body() dto: RegisterDto) { return this.auth.register(dto); }
  @Post('resend-verification') resend(@Body() dto: EmailDto) { return this.auth.resendVerification(dto); }
  @Post('verify-email') verify(@Body('token') token: string) { return this.auth.verifyEmail(token); }
  @HttpCode(HttpStatus.OK) @Post('login') login(@Body() dto: LoginDto, @Res({ passthrough: true }) response: Response) { return this.auth.login(dto, response); }
  @HttpCode(HttpStatus.OK) @Post('refresh') refresh(@Req() request: Request, @Res({ passthrough: true }) response: Response) { return this.auth.refresh(request.cookies?.codenest_refresh, response); }
  @HttpCode(HttpStatus.OK) @Post('logout') logout(@Req() request: Request, @Res({ passthrough: true }) response: Response) { return this.auth.logout(request.cookies?.codenest_refresh, response); }
  @Get('google') google(@Res() response: Response) { return this.auth.googleStart(response); }
  @Get('google/callback') callback(@Query('code') code: string, @Query('state') state: string, @Req() request: Request, @Res() response: Response) { return this.auth.googleCallback(code, state, request, response); }

}

@ApiTags('profile')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class ProfileController {
  constructor(private readonly auth: AuthService) {}
  @Get('me') me(@CurrentUser() user: AuthUser) { return this.auth.profile(user.id); }
  @Patch('me') update(@CurrentUser() user: AuthUser, @Body() dto: ProfileDto) { return this.auth.updateProfile(user.id, dto); }
  @Delete('me/learning-data') clear(@CurrentUser() user: AuthUser) { return this.auth.clearLearningData(user.id); }
}
