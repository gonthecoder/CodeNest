import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  AuthUser,
  CurrentUser,
  JwtAuthGuard,
  ParseMongoIdPipe,
  Roles,
  RolesGuard,
} from '../../common';
import { ListCoursesQueryDto } from '../dto/course-query.dto';
import { CourseDto } from '../dto/course.dto';
import { ProgressDto } from '../dto/progress.dto';
import {
  CompleteUploadDto,
  PartNumbersDto,
  UploadDto,
} from '../dto/upload.dto';
import { CoursePaymentService } from '../services/course-payment.service';
import { CourseUploadService } from '../services/course-upload.service';
import { EnrolmentService } from '../services/enrolment.service';
import { LearningProgressService } from '../services/learning-progress.service';
import { LearningService } from '../services/learning.service';

@ApiTags('courses')
@Controller('courses')
export class LearningController {
  constructor(
    private readonly learning: LearningService,
    private readonly enrolments: EnrolmentService,
    private readonly uploads: CourseUploadService,
    private readonly payments: CoursePaymentService,
    private readonly progressTracking: LearningProgressService,
  ) {}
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
    return this.enrolments.enrolFree(id, user);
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
    return this.progressTracking.updateWatchTime(
      courseId,
      lessonId,
      user,
      dto.watchedSeconds,
      dto.videoDurationSeconds,
    );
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
    return this.uploads.createUpload(courseId, lessonId, user, dto);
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
    return this.uploads.uploadPartUrls(courseId, lessonId, uploadId, user, dto);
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
    return this.uploads.completeUpload(courseId, lessonId, uploadId, user, dto);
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
    return this.uploads.abortUpload(courseId, lessonId, uploadId, user);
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
    return this.uploads.removeVideo(courseId, lessonId, user);
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get(':courseId/lessons/:lessonId/video-url')
  videoUrl(
    @Param('courseId', ParseMongoIdPipe) courseId: string,
    @Param('lessonId', ParseMongoIdPipe) lessonId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.uploads.videoUrl(courseId, lessonId, user);
  }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Post(':id/checkout') checkout(
    @Param('id', ParseMongoIdPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.payments.checkout(id, user);
  }
}
