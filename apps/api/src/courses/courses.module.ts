import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import {
  EnrolmentController,
  LearningController,
  PaymentController,
} from './courses.controller';
import { LearningService } from './courses.service';
import { StorageModule } from '../storage/storage.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [DatabaseModule, StorageModule, NotificationsModule],
  controllers: [LearningController, EnrolmentController, PaymentController],
  providers: [LearningService],
  exports: [LearningService],
})
export class CoursesModule {}
