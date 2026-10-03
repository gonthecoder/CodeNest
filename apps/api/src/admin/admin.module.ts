import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { AdminCoursesService } from './admin-courses.service';
import { AdminController } from './admin.controller';
import { AdminModerationService } from './services/admin-moderation.service';
import { AdminTagsService } from './services/admin-tags.service';
import { AdminUsersService } from './services/admin-users.service';

@Module({
  imports: [DatabaseModule, NotificationsModule],
  controllers: [AdminController],
  providers: [AdminCoursesService, AdminUsersService, AdminTagsService, AdminModerationService],
})
export class AdminModule {}
