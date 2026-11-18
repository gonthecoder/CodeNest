import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, Types } from 'mongoose';
import type { AssistantReply } from '../types/learning-assistant.types';

@Schema({ timestamps: true })
export class LearningMessage {
  createdAt!: Date;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  conversationId!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, required: true }) turnId!: Types.ObjectId;
  @Prop({ enum: ['user', 'assistant'], required: true }) role!:
    'user' | 'assistant';
  @Prop({ required: true, maxlength: 4000 }) content!: string;
  @Prop({ type: SchemaTypes.Mixed, default: null })
  reply!: AssistantReply | null;
}

export const LearningMessageSchema =
  SchemaFactory.createForClass(LearningMessage);
LearningMessageSchema.index({ userId: 1, conversationId: 1, _id: -1 });
