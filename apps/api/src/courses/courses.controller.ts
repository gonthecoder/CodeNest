import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import {
  AuthUser,
  CurrentUser,
  JwtAuthGuard,
  ParseMongoIdPipe,
  Roles,
  RolesGuard,
} from '../common';
import { LearningService } from './courses.service';
import { CurrentLessonDto, LessonCompletionDto } from './dto/progress.dto';
import { LearningProgressService } from './learning-progress.service';

@ApiTags('learning-progress')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('student', 'tutor', 'admin')
@Controller('courses')
export class LearningProgressController {
  constructor(private readonly progress: LearningProgressService) {}

  @Get(':courseId/progress')
  getCourseProgress(
    @Param('courseId', ParseMongoIdPipe) courseId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.progress.getCourseProgress(courseId, user);
  }

  @Patch(':courseId/progress/current-lesson')
  updateCurrentLesson(
    @Param('courseId', ParseMongoIdPipe) courseId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CurrentLessonDto,
  ) {
    return this.progress.updateCurrentLesson(courseId, dto.lessonId, user);
  }

  @Patch(':courseId/lessons/:lessonId/progress')
  updateLessonCompletion(
    @Param('courseId', ParseMongoIdPipe) courseId: string,
    @Param('lessonId', ParseMongoIdPipe) lessonId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: LessonCompletionDto,
  ) {
    return this.progress.setLessonCompletion(
      courseId,
      lessonId,
      user,
      dto.completed,
    );
  }
}

@ApiTags('learning-progress')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('student', 'tutor', 'admin')
@Controller('me/learning-progress')
export class MyLearningProgressController {
  constructor(private readonly progress: LearningProgressService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.progress.listMyLearningProgress(user);
  }
}

@ApiTags('enrolments')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('enrolments')
export class EnrolmentController {
  constructor(private readonly learning: LearningService) {}
  @Get() list(@CurrentUser() user: AuthUser) {
    return this.learning.listEnrolments(user);
  }
}

@ApiTags('payments')
@Controller('payments')
export class PaymentController {
  constructor(private readonly learning: LearningService) {}
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('checkout/:sessionId/status')
  status(@Param('sessionId') sessionId: string, @CurrentUser() user: AuthUser) {
    return this.learning.paymentStatus(sessionId, user);
  }
  @Post('stripe/webhook') webhook(
    @Req() request: Request & { rawBody?: Buffer },
  ) {
    return this.learning.fulfilStripeWebhook(
      request.rawBody,
      request.headers['stripe-signature'] as string | undefined,
    );
  }
}
