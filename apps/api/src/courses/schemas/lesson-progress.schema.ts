import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, Types } from 'mongoose';

@Schema({ timestamps: true })
export class LessonProgress {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Course', required: true })
  courseId!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  lessonId!: Types.ObjectId;
  @Prop({ min: 0, default: 0 }) watchedSeconds!: number;
  @Prop({ default: false }) completed!: boolean;
  @Prop() completedAt?: Date;
  // Set by `timestamps: true`; declared for typing only, not as schema paths.
  createdAt!: Date;
  updatedAt!: Date;
}

export const LessonProgressSchema =
  SchemaFactory.createForClass(LessonProgress);

LessonProgressSchema.index(
  { userId: 1, courseId: 1, lessonId: 1 },
  { unique: true },
);
LessonProgressSchema.index({ courseId: 1, completed: 1, userId: 1 });
