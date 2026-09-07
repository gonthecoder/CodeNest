import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import {
  AuthController,
  ProfileController,
  TutorProfileController,
  UserProfileController,
} from './auth.controller';
import { AuthService } from './auth.service';
import { AvatarController } from './avatar.controller';
import { AvatarService } from './avatar.service';
import { StorageModule } from '../storage/storage.module';
import { EmailModule } from '../email/email.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [DatabaseModule, StorageModule, EmailModule, NotificationsModule],
  controllers: [
    AuthController,
    ProfileController,
    AvatarController,
    TutorProfileController,
    UserProfileController,
  ],
  providers: [AuthService, AvatarService],
  exports: [AuthService],
})
export class AuthModule {}
