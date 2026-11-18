import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, Types } from 'mongoose';
import type {
  GoalProposal,
  StoredRoadmap,
} from '../types/learning-assistant.types';

@Schema({ timestamps: true })
export class LearningRoadmap {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;
  @Prop({ default: 0, min: 0 }) revision!: number;
  @Prop({ default: 0, min: 0 }) activeVersion!: number;
  @Prop({ type: SchemaTypes.ObjectId, default: () => new Types.ObjectId() })
  conversationId!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, default: null })
  operationId!: Types.ObjectId | null;
  @Prop({ type: Date, default: null }) operationExpiresAt!: Date | null;
  @Prop({ type: SchemaTypes.Mixed, default: null })
  pendingGoal!: GoalProposal | null;
  @Prop({ type: SchemaTypes.Mixed, default: null })
  pending!: StoredRoadmap | null;
  @Prop({ type: SchemaTypes.Mixed, default: null })
  active!: StoredRoadmap | null;
}

export const LearningRoadmapSchema =
  SchemaFactory.createForClass(LearningRoadmap);
LearningRoadmapSchema.index({ userId: 1 }, { unique: true });
