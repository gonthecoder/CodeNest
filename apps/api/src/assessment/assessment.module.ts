import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { RecommendationsModule } from '../recommendations/recommendations.module';
import { AssessmentController } from './controllers/assessment.controller';
import { AssessmentService } from './services/assessment.service';
import { QuestionGenerationService } from './services/question-generation.service';
import { AssessmentAnalyticsService } from './services/assessment-analytics.service';

@Module({
  imports: [DatabaseModule, RecommendationsModule, NotificationsModule],
  controllers: [AssessmentController],
  providers: [
    AssessmentService,
    QuestionGenerationService,
    AssessmentAnalyticsService,
  ],
  exports: [AssessmentAnalyticsService],
})
export class AssessmentModule {}
