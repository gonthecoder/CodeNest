import { NotificationEntityType, NotificationType } from './notification.types';



export type CreateNotificationInput = {
  recipientId: string;
  actorId?: string;
  type: NotificationType;
  title: string;
  entityType: NotificationEntityType;
  entityId?: string;
  metadata?: Record<string, string | number | boolean>;
  dedupeKey: string;
  allowSelf?: boolean;
};
