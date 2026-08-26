import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { AuthUser, CurrentUser, JwtAuthGuard, Roles, RolesGuard } from '../common';
import { CourseDto, LearningService, ProgressDto, UploadDto } from './courses.service';
@ApiTags('courses')
@Controller('courses')
export class LearningController {
  constructor(private readonly learning: LearningService) {}
  @Get() list(@Query('tag') tag?: string, @Query('q') q?: string) { return this.learning.list({ tag, q }); }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard, RolesGuard) @Roles('tutor', 'admin') @Get('mine') mine(@CurrentUser() user: AuthUser) { return this.learning.mine(user); }
  @Get(':id') detail(@Param('id') id: string) { return this.learning.detail(id); }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard, RolesGuard) @Roles('tutor', 'admin') @Post() create(@CurrentUser() user: AuthUser, @Body() dto: CourseDto) { return this.learning.create(user, dto); }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard, RolesGuard) @Roles('tutor', 'admin') @Patch(':id') update(@Param('id') id: string, @CurrentUser() user: AuthUser, @Body() dto: CourseDto) { return this.learning.update(id, user, dto); }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard, RolesGuard) @Roles('tutor', 'admin') @Post(':id/publish') publish(@Param('id') id: string, @CurrentUser() user: AuthUser) { return this.learning.publish(id, user); }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Get(':id/learn') learn(@Param('id') id: string, @CurrentUser() user: AuthUser) { return this.learning.learningCourse(id, user); }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Post(':id/enrol') enrol(@Param('id') id: string, @CurrentUser() user: AuthUser) { return this.learning.enrolFree(id, user); }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Post(':courseId/lessons/:lessonId/progress') progress(@Param('courseId') courseId: string, @Param('lessonId') lessonId: string, @CurrentUser() user: AuthUser, @Body() dto: ProgressDto) { return this.learning.updateProgress(courseId, lessonId, user, dto); }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Post(':courseId/lessons/:lessonId/upload-url') uploadUrl(@Param('courseId') courseId: string, @Param('lessonId') lessonId: string, @CurrentUser() user: AuthUser, @Body() dto: UploadDto) { return this.learning.uploadUrl(courseId, lessonId, user, dto); }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Get(':courseId/lessons/:lessonId/video-url') videoUrl(@Param('courseId') courseId: string, @Param('lessonId') lessonId: string, @CurrentUser() user: AuthUser) { return this.learning.videoUrl(courseId, lessonId, user); }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Post(':id/checkout') checkout(@Param('id') id: string, @CurrentUser() user: AuthUser) { return this.learning.checkout(id, user); }
}

@ApiTags('enrolments')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('enrolments')
export class EnrolmentController {
  constructor(private readonly learning: LearningService) {}
  @Get() list(@CurrentUser() user: AuthUser) { return this.learning.listEnrolments(user); }
}

@ApiTags('payments')
@Controller('payments')
export class PaymentController {
  constructor(private readonly learning: LearningService) {}
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Get('checkout/:sessionId/status') status(@Param('sessionId') sessionId: string, @CurrentUser() user: AuthUser) { return this.learning.paymentStatus(sessionId, user); }
  @Post('stripe/webhook') webhook(@Req() request: Request & { rawBody?: Buffer }) { return this.learning.fulfilStripeWebhook(request.rawBody, request.headers['stripe-signature'] as string | undefined); }
}
