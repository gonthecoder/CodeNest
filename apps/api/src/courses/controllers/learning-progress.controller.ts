import { Body, Controller, Get, Param, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  AuthUser,
  CurrentUser,
  JwtAuthGuard,
  ParseMongoIdPipe,
  Roles,
  RolesGuard,
} from '../../common';
import { CurrentLessonDto, LessonCompletionDto } from '../dto/progress.dto';
import { LearningProgressService } from '../services/learning-progress.service';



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
