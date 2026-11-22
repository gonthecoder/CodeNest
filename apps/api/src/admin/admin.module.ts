import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { AdminCoursesService } from './admin-courses.service';
import { AdminController } from './admin.controller';
import { StorageModule } from '../storage/storage.module';
import { AdminModerationService } from './services/admin-moderation.service';
import { AdminUserDeletionService } from './services/admin-user-deletion.service';
import { AdminTagsService } from './services/admin-tags.service';
import { AdminUsersService } from './services/admin-users.service';

@Module({
  imports: [DatabaseModule, NotificationsModule, StorageModule],
  controllers: [AdminController],
  providers: [
    AdminCoursesService,
    AdminUsersService,
    AdminUserDeletionService,
    AdminTagsService,
    AdminModerationService,
  ],
})
export class AdminModule {}
