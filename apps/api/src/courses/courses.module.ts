import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { StorageModule } from '../storage/storage.module';
import { EnrolmentController } from './controllers/enrolment.controller';
import { LearningProgressController } from './controllers/learning-progress.controller';
import { LearningController } from './controllers/learning.controller';
import { MyLearningProgressController } from './controllers/my-learning-progress.controller';
import { PaymentController } from './controllers/payment.controller';
import { LearningService } from './courses.service';
import { LearningProgressService } from './learning-progress.service';
import { CoursePaymentService } from './services/course-payment.service';
import { CourseUploadService } from './services/course-upload.service';
import { EnrolmentService } from './services/enrolment.service';

@Module({
  imports: [DatabaseModule, StorageModule, NotificationsModule],
  controllers: [
    LearningController,
    LearningProgressController,
    MyLearningProgressController,
    EnrolmentController,
    PaymentController,
  ],
  providers: [
    LearningService,
    LearningProgressService,
    CourseUploadService,
    EnrolmentService,
    CoursePaymentService,
  ],
  exports: [LearningService, LearningProgressService],
})
export class CoursesModule {}
