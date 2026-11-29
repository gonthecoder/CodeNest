import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, Types } from 'mongoose';



@Schema({ timestamps: true })
export class CourseProgress {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Course', required: true })
  courseId!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId })
  currentLessonId?: Types.ObjectId;
  @Prop({ required: true }) startedAt!: Date;
  @Prop({ required: true }) lastAccessedAt!: Date;
  @Prop() completedAt?: Date;
  // Set by `timestamps: true`; declared for typing only, not as schema paths.
  createdAt!: Date;
  updatedAt!: Date;
}

export const CourseProgressSchema =
  SchemaFactory.createForClass(CourseProgress);

CourseProgressSchema.index({ userId: 1, courseId: 1 }, { unique: true });

CourseProgressSchema.index({ userId: 1, lastAccessedAt: -1 });
