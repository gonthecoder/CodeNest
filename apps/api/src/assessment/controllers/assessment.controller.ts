import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  AuthUser,
  CurrentUser,
  JwtAuthGuard,
  ParseMongoIdPipe,
  Roles,
  RolesGuard,
} from '../../common';
import { AttemptDto } from '../dto/attempt.dto';
import { QuestionCreateDto, QuestionEditDto } from '../dto/question.dto';
import { QuizDto } from '../dto/quiz.dto';
import { AssessmentService } from '../services/assessment.service';
import { AssessmentAnalyticsService } from '../services/assessment-analytics.service';
import { AssessmentHistoryQueryDto } from '../dto/assessment-history-query.dto';

@ApiTags('assessment')
@Controller()
export class AssessmentController {
  constructor(
    private readonly assessment: AssessmentService,
    private readonly analytics: AssessmentAnalyticsService,
  ) {}
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('me/quiz-history')
  history(
    @CurrentUser() user: AuthUser,
    @Query() query: AssessmentHistoryQueryDto,
  ) {
    return this.analytics.history(user.id, query);
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('me/assessment-performance')
  performance(@CurrentUser() user: AuthUser) {
    return this.analytics.performance(user.id);
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('me/skill-estimates')
  @Header('Cache-Control', 'private, no-store')
  skillEstimates(@CurrentUser() user: AuthUser) {
    return this.analytics.skillEstimates(user.id);
  }
  @Get('quizzes') quizzes() {
    return this.assessment.listQuizzes();
  }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Get('quizzes/:id') take(
    @Param('id', ParseMongoIdPipe) id: string,
  ) {
    return this.assessment.takeQuiz(id);
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('quizzes/:id/attempts')
  submit(
    @Param('id', ParseMongoIdPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: AttemptDto,
  ) {
    return this.assessment.submit(id, user, dto);
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('tutor')
  @Get('question-bank')
  bank(@CurrentUser() user: AuthUser) {
    return this.assessment.listBank(user);
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('tutor')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('question-bank')
  createQuestion(
    @CurrentUser() user: AuthUser,
    @Body() dto: QuestionCreateDto,
  ) {
    return this.assessment.createQuestion(user, dto);
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('tutor')
  @Patch('question-bank/:id')
  edit(
    @Param('id', ParseMongoIdPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: QuestionEditDto,
  ) {
    return this.assessment.edit(id, user, dto);
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('tutor')
  @Post('question-bank/:id/:status')
  status(
    @Param('id', ParseMongoIdPipe) id: string,
    @Param('status') status: string,
    @CurrentUser() user: AuthUser,
  ) {
    if (status !== 'approved' && status !== 'rejected')
      throw new BadRequestException(
        'Question status must be approved or rejected.',
      );
    return this.assessment.setStatus(id, user, status);
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('tutor')
  @Post('quizzes')
  create(@CurrentUser() user: AuthUser, @Body() dto: QuizDto) {
    return this.assessment.createQuiz(user, dto);
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('tutor')
  @Get('me/tutor-quizzes')
  tutorQuizzes(@CurrentUser() user: AuthUser) {
    return this.assessment.listTutorQuizzes(user);
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('tutor')
  @Post('quizzes/:id/archive')
  @HttpCode(200)
  archiveQuiz(
    @Param('id', ParseMongoIdPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.assessment.archiveQuiz(id, user);
  }
}
