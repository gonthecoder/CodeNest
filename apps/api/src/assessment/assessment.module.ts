import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { RecommendationsModule } from '../recommendations/recommendations.module';
import { AssessmentController } from './assessment.controller';
import { AssessmentService } from './assessment.service';
import { QuestionGenerationService } from './services/question-generation.service';

@Module({
  imports: [DatabaseModule, RecommendationsModule, NotificationsModule],
  controllers: [AssessmentController],
  providers: [AssessmentService, QuestionGenerationService],
})
export class AssessmentModule {}
