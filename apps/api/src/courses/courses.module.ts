import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { EnrolmentController, LearningController, PaymentController } from './courses.controller';
import { LearningService } from './courses.service';

@Module({
  imports: [DatabaseModule],
  controllers: [LearningController, EnrolmentController, PaymentController],
  providers: [LearningService],
  exports: [LearningService],
})
export class CoursesModule {}
