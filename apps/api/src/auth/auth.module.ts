import { Module } from '@nestjs/common';
import { AssessmentModule } from '../assessment/assessment.module';
import { DatabaseModule } from '../database/database.module';
import { EmailModule } from '../email/email.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { StorageModule } from '../storage/storage.module';
import { AuthService } from './auth.service';
import { AvatarController } from './avatar.controller';
import { AvatarService } from './avatar.service';
import { AuthController } from './controllers/auth.controller';
import { ProfileController } from './controllers/profile.controller';
import { TutorProfileController } from './controllers/tutor-profile.controller';
import { UserProfileController } from './controllers/user-profile.controller';
import { GoogleAuthService } from './services/google-auth.service';
import { LearningDataService } from './services/learning-data.service';
import { ProfileOverviewService } from './services/profile-overview.service';
import { ProfileService } from './services/profile.service';

@Module({
  imports: [
    DatabaseModule,
    StorageModule,
    EmailModule,
    NotificationsModule,
    AssessmentModule,
  ],
  controllers: [
    AuthController,
    ProfileController,
    AvatarController,
    TutorProfileController,
    UserProfileController,
  ],
  providers: [
    AuthService,
    GoogleAuthService,
    ProfileService,
    AvatarService,
    LearningDataService,
    ProfileOverviewService,
  ],
  exports: [AuthService],
})
export class AuthModule {}
