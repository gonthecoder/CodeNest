import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, Types } from 'mongoose';

@Schema({ timestamps: true })
export class CourseStudentReview {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Course', required: true })
  courseId!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;
  @Prop({ required: true, min: 1, max: 5, validate: Number.isInteger })
  rating!: number;
  @Prop({
    default: '',
    trim: true,
    validate: (value: string) => /^(?:$|[\s\S]{10,2000})$/u.test(value),
  })
  comment!: string;
  createdAt!: Date;
  updatedAt!: Date;
}

export const CourseStudentReviewSchema =
  SchemaFactory.createForClass(CourseStudentReview);

CourseStudentReviewSchema.index({ userId: 1, courseId: 1 }, { unique: true });
CourseStudentReviewSchema.index({ courseId: 1, createdAt: -1, _id: -1 });
CourseStudentReviewSchema.index({
  courseId: 1,
  rating: -1,
  createdAt: -1,
  _id: -1,
});
CourseStudentReviewSchema.index({
  courseId: 1,
  rating: 1,
  createdAt: -1,
  _id: -1,
});
