import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { StorageModule } from '../storage/storage.module';
import { NotificationsController } from './notifications.controller';
import { NotificationsGateway } from './notifications.gateway';
import { NotificationsService } from './notifications.service';
import { NotificationPresenterService } from './services/notification-presenter.service';

@Module({
  imports: [DatabaseModule, StorageModule],
  controllers: [NotificationsController],
  providers: [
    NotificationsGateway,
    NotificationsService,
    NotificationPresenterService,
  ],
  exports: [NotificationsService, NotificationsGateway],
})
export class NotificationsModule {}
