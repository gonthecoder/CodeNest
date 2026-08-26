import { BadRequestException, Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser, JwtAuthGuard, Roles, RolesGuard } from '../common';
import { AssessmentService, AttemptDto, GenerateDto, QuestionEditDto, QuizDto } from './assessment.service';
@ApiTags('assessment')
@Controller()
export class AssessmentController {
  constructor(private readonly assessment: AssessmentService) {}
  @Get('quizzes') quizzes() { return this.assessment.listQuizzes(); }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Get('quizzes/:id') take(@Param('id') id: string) { return this.assessment.takeQuiz(id); }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Post('quizzes/:id/attempts') submit(@Param('id') id: string, @CurrentUser() user: AuthUser, @Body() dto: AttemptDto) { return this.assessment.submit(id, user, dto); }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard, RolesGuard) @Roles('tutor', 'admin') @Get('question-bank') bank(@CurrentUser() user: AuthUser) { return this.assessment.listBank(user); }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard, RolesGuard) @Roles('tutor', 'admin') @Post('question-bank/generate') generate(@CurrentUser() user: AuthUser, @Body() dto: GenerateDto) { return this.assessment.generate(user, dto); }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard, RolesGuard) @Roles('tutor', 'admin') @Patch('question-bank/:id') edit(@Param('id') id: string, @CurrentUser() user: AuthUser, @Body() dto: QuestionEditDto) { return this.assessment.edit(id, user, dto); }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard, RolesGuard) @Roles('tutor', 'admin') @Post('question-bank/:id/:status') status(@Param('id') id: string, @Param('status') status: string, @CurrentUser() user: AuthUser) { if (status !== 'approved' && status !== 'rejected') throw new BadRequestException('Question status must be approved or rejected.'); return this.assessment.setStatus(id, user, status); }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard, RolesGuard) @Roles('tutor', 'admin') @Post('quizzes') create(@CurrentUser() user: AuthUser, @Body() dto: QuizDto) { return this.assessment.createQuiz(user, dto); }
}
