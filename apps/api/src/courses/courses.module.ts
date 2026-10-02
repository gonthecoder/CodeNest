import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { StorageModule } from '../storage/storage.module';
import { LearningController } from './controllers/learning.controller';
import {
  EnrolmentController,
  LearningProgressController,
  MyLearningProgressController,
  PaymentController,
} from './courses.controller';
import { LearningService } from './courses.service';
import { LearningProgressService } from './learning-progress.service';

@Module({
  imports: [DatabaseModule, StorageModule, NotificationsModule],
  controllers: [
    LearningController,
    LearningProgressController,
    MyLearningProgressController,
    EnrolmentController,
    PaymentController,
  ],
  providers: [LearningService, LearningProgressService],
  exports: [LearningService, LearningProgressService],
})
export class CoursesModule {}
