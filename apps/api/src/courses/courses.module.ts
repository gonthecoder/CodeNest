import { Module } from '@nestjs/common';
import { CertificatesModule } from '../certificates/certificates.module';
import { DatabaseModule } from '../database/database.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { StorageModule } from '../storage/storage.module';
import { EnrolmentController } from './controllers/enrolment.controller';
import { LearningProgressController } from './controllers/learning-progress.controller';
import { LearningController } from './controllers/learning.controller';
import { MyLearningProgressController } from './controllers/my-learning-progress.controller';
import { PaymentController } from './controllers/payment.controller';
import { StudentReviewsController } from './controllers/student-reviews.controller';
import { TutorAnalyticsController } from './controllers/tutor-analytics.controller';
import { CourseStudentReviewsService } from './services/course-student-reviews.service';
import { CoursePaymentService } from './services/course-payment.service';
import { CourseUploadService } from './services/course-upload.service';
import { LearningService } from './services/learning.service';
import { EnrolmentService } from './services/enrolment.service';
import { LearningProgressService } from './services/learning-progress.service';
import { TutorAnalyticsService } from './services/tutor-analytics.service';

@Module({
  imports: [
    DatabaseModule,
    StorageModule,
    NotificationsModule,
    CertificatesModule,
  ],
  controllers: [
    LearningController,
    LearningProgressController,
    MyLearningProgressController,
    EnrolmentController,
    PaymentController,
    StudentReviewsController,
    TutorAnalyticsController,
  ],
  providers: [
    LearningService,
    LearningProgressService,
    CourseUploadService,
    EnrolmentService,
    CoursePaymentService,
    CourseStudentReviewsService,
    TutorAnalyticsService,
  ],
  exports: [LearningService, LearningProgressService],
})
export class CoursesModule {}
