import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import {
  EnrolmentController,
  LearningController,
  PaymentController,
} from './courses.controller';
import { LearningService } from './courses.service';
import { StorageModule } from '../storage/storage.module';

@Module({
  imports: [DatabaseModule, StorageModule],
  controllers: [LearningController, EnrolmentController, PaymentController],
  providers: [LearningService],
  exports: [LearningService],
})
export class CoursesModule {}
