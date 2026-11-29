import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  ValidateNested,
} from 'class-validator';
import {
  AuthUser,
  CurrentUser,
  JwtAuthGuard,
  ParseMongoIdPipe,
} from '../../common';
import { AssessmentHistoryQueryDto } from '../dto/assessment-history-query.dto';
import { AttemptAnswerDto } from '../dto/attempt.dto';
import { ComprehensiveAssessmentService } from '../services/comprehensive-assessment.service';
import {
  OVERALL_QUESTIONS_PER_TOPIC,
  OVERALL_TOPICS,
} from '../utils/comprehensive-assessment';

const QUESTION_COUNT = OVERALL_QUESTIONS_PER_TOPIC * OVERALL_TOPICS.length;

class ComprehensiveSubmitDto {
  @IsArray()
  @ArrayMinSize(QUESTION_COUNT)
  @ArrayMaxSize(QUESTION_COUNT)
  @ValidateNested({ each: true })
  @Type(() => AttemptAnswerDto)
  answers!: AttemptAnswerDto[];
}

@ApiTags('comprehensive-assessment')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('me/comprehensive-assessment')
export class ComprehensiveAssessmentController {
  constructor(private readonly assessment: ComprehensiveAssessmentService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  summary(@CurrentUser() user: AuthUser) {
    return this.assessment.summary(user.id);
  }

  @Post('attempts')
  @Header('Cache-Control', 'private, no-store')
  start(@CurrentUser() user: AuthUser) {
    return this.assessment.start(user.id);
  }

  @Get('attempts/:id')
  @Header('Cache-Control', 'private, no-store')
  get(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseMongoIdPipe) id: string,
  ) {
    return this.assessment.get(user.id, id);
  }

  @Post('attempts/:id/submit')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  submit(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseMongoIdPipe) id: string,
    @Body() dto: ComprehensiveSubmitDto,
  ) {
    return this.assessment.submit(user.id, id, dto.answers);
  }

  @Get('history')
  @Header('Cache-Control', 'private, no-store')
  history(
    @CurrentUser() user: AuthUser,
    @Query() query: AssessmentHistoryQueryDto,
  ) {
    return this.assessment.history(user.id, query);
  }
}
