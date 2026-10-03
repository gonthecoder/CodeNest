import { Types } from 'mongoose';
import { Notification } from '../schemas/notification.schema';

export type StoredNotification = Notification & {
  _id: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
};
