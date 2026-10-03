import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, Types } from 'mongoose';
import {
  NotificationEntityType,
  NotificationType,
} from '../types/notification.types';



@Schema({ timestamps: true })
export class Notification {
  createdAt!: Date;
  updatedAt!: Date;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  recipientId!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User' })
  actorId?: Types.ObjectId;
  @Prop({ enum: NotificationType, required: true })
  type!: NotificationType;
  @Prop({ required: true, trim: true, maxlength: 180 })
  title!: string;
  @Prop({
    enum: ['question', 'course', 'quiz', 'payment', 'recommendation', 'system'],
    required: true,
  })
  entityType!: NotificationEntityType;
  @Prop({ type: SchemaTypes.ObjectId })
  entityId?: Types.ObjectId;
  @Prop({ type: SchemaTypes.Mixed, default: {} })
  metadata!: Record<string, string | number | boolean>;
  @Prop({ default: false })
  isRead!: boolean;
  @Prop()
  readAt?: Date;
  @Prop({ required: true })
  dedupeKey!: string;
}

export const NotificationSchema = SchemaFactory.createForClass(Notification);

NotificationSchema.index({ recipientId: 1, createdAt: -1 });

NotificationSchema.index({ recipientId: 1, isRead: 1, createdAt: -1 });

NotificationSchema.index({ dedupeKey: 1 }, { unique: true });
