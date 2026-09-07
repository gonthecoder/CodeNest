import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { RecommendationsModule } from '../recommendations/recommendations.module';
import { AssessmentController } from './assessment.controller';
import { AssessmentService } from './assessment.service';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [DatabaseModule, RecommendationsModule, NotificationsModule],
  controllers: [AssessmentController],
  providers: [AssessmentService],
})
export class AssessmentModule {}
