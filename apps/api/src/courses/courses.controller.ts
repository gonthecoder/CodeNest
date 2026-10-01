import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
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
import { ListCoursesQueryDto } from './dto/course-query.dto';
import { CourseDto } from './dto/course.dto';
import {
  CurrentLessonDto,
  LessonCompletionDto,
  ProgressDto,
} from './dto/progress.dto';
import { CompleteUploadDto, PartNumbersDto, UploadDto } from './dto/upload.dto';
import { LearningProgressService } from './learning-progress.service';
@ApiTags('courses')
@Controller('courses')
export class LearningController {
  constructor(private readonly learning: LearningService) {}
  @Get() list(@Query() query: ListCoursesQueryDto) {
    return this.learning.list(query);
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('tutor')
  @Get('mine')
  mine(@CurrentUser() user: AuthUser) {
    return this.learning.mine(user);
  }
  @Get(':id') detail(@Param('id', ParseMongoIdPipe) id: string) {
    return this.learning.detail(id);
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('tutor')
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CourseDto) {
    return this.learning.create(user, dto);
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('tutor')
  @Patch(':id')
  update(
    @Param('id', ParseMongoIdPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CourseDto,
  ) {
    return this.learning.update(id, user, dto);
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('tutor')
  @Post(':id/publish')
  publish(
    @Param('id', ParseMongoIdPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.learning.publish(id, user);
  }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Get(':id/learn') learn(
    @Param('id', ParseMongoIdPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.learning.learningCourse(id, user);
  }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Post(':id/enrol') enrol(
    @Param('id', ParseMongoIdPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.learning.enrolFree(id, user);
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post(':courseId/lessons/:lessonId/progress')
  progress(
    @Param('courseId', ParseMongoIdPipe) courseId: string,
    @Param('lessonId', ParseMongoIdPipe) lessonId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: ProgressDto,
  ) {
    return this.learning.updateProgress(courseId, lessonId, user, dto);
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('tutor')
  @Post(':courseId/lessons/:lessonId/uploads')
  createUpload(
    @Param('courseId', ParseMongoIdPipe) courseId: string,
    @Param('lessonId', ParseMongoIdPipe) lessonId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UploadDto,
  ) {
    return this.learning.createUpload(courseId, lessonId, user, dto);
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('tutor')
  @Post(':courseId/lessons/:lessonId/uploads/:uploadId/parts')
  uploadParts(
    @Param('courseId', ParseMongoIdPipe) courseId: string,
    @Param('lessonId', ParseMongoIdPipe) lessonId: string,
    @Param('uploadId', ParseMongoIdPipe) uploadId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: PartNumbersDto,
  ) {
    return this.learning.uploadPartUrls(
      courseId,
      lessonId,
      uploadId,
      user,
      dto,
    );
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('tutor')
  @Post(':courseId/lessons/:lessonId/uploads/:uploadId/complete')
  completeUpload(
    @Param('courseId', ParseMongoIdPipe) courseId: string,
    @Param('lessonId', ParseMongoIdPipe) lessonId: string,
    @Param('uploadId', ParseMongoIdPipe) uploadId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CompleteUploadDto,
  ) {
    return this.learning.completeUpload(
      courseId,
      lessonId,
      uploadId,
      user,
      dto,
    );
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('tutor')
  @Delete(':courseId/lessons/:lessonId/uploads/:uploadId')
  abortUpload(
    @Param('courseId', ParseMongoIdPipe) courseId: string,
    @Param('lessonId', ParseMongoIdPipe) lessonId: string,
    @Param('uploadId', ParseMongoIdPipe) uploadId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.learning.abortUpload(courseId, lessonId, uploadId, user);
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('tutor')
  @Delete(':courseId/lessons/:lessonId/video')
  removeVideo(
    @Param('courseId', ParseMongoIdPipe) courseId: string,
    @Param('lessonId', ParseMongoIdPipe) lessonId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.learning.removeVideo(courseId, lessonId, user);
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get(':courseId/lessons/:lessonId/video-url')
  videoUrl(
    @Param('courseId', ParseMongoIdPipe) courseId: string,
    @Param('lessonId', ParseMongoIdPipe) lessonId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.learning.videoUrl(courseId, lessonId, user);
  }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Post(':id/checkout') checkout(
    @Param('id', ParseMongoIdPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.learning.checkout(id, user);
  }
}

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
