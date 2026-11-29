import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { RecommendationsModule } from '../recommendations/recommendations.module';
import { AssessmentController } from './controllers/assessment.controller';
import { ComprehensiveAssessmentController } from './controllers/comprehensive-assessment.controller';
import { AssessmentService } from './services/assessment.service';
import { AssessmentAnalyticsService } from './services/assessment-analytics.service';
import { ComprehensiveAssessmentService } from './services/comprehensive-assessment.service';

@Module({
  imports: [DatabaseModule, RecommendationsModule, NotificationsModule],
  controllers: [AssessmentController, ComprehensiveAssessmentController],
  providers: [AssessmentService, AssessmentAnalyticsService, ComprehensiveAssessmentService],
  exports: [AssessmentAnalyticsService],
})
export class AssessmentModule {}
