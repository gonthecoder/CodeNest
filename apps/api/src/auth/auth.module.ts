import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import {
  AuthController,
  ProfileController,
  TutorProfileController,
  UserProfileController,
} from './auth.controller';
import { AuthService } from './auth.service';
import { StorageModule } from '../storage/storage.module';
import { EmailModule } from '../email/email.module';

@Module({
  imports: [DatabaseModule, StorageModule, EmailModule],
  controllers: [
    AuthController,
    ProfileController,
    TutorProfileController,
    UserProfileController,
  ],
  providers: [AuthService],
  exports: [AuthService],
})
export class AuthModule {}
