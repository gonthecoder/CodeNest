import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, Types } from 'mongoose';
import { DIFFICULTIES, Level } from '../../common/types/domain.types';
import { CourseStatus } from '../types/course-status';

@Schema({ _id: true })
export class Lesson {
  _id?: Types.ObjectId;
  @Prop({ required: true, trim: true }) title!: string;
  @Prop({ default: '' }) description!: string;
  @Prop({ default: '' }) storagePath!: string;
  @Prop({ default: '' }) transcript!: string;
  @Prop({ min: 0, default: 0 }) durationSeconds!: number;
}

export const LessonSchema = SchemaFactory.createForClass(Lesson);

@Schema({ _id: true })
export class CourseModule {
  _id?: Types.ObjectId;
  @Prop({ required: true, trim: true }) title!: string;
  @Prop({ type: [LessonSchema], default: [] }) lessons!: Lesson[];
}

export const CourseModuleSchema = SchemaFactory.createForClass(CourseModule);

@Schema({ timestamps: true })
export class Course {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  tutorId!: Types.ObjectId;
  @Prop({ required: true, trim: true, maxlength: 160 }) title!: string;
  @Prop({ required: true, maxlength: 500 }) summary!: string;
  @Prop({ required: true, maxlength: 10000 }) description!: string;
  @Prop({ type: [{ type: SchemaTypes.ObjectId, ref: 'Tag' }], required: true })
  tagIds!: Types.ObjectId[];
  @Prop({ enum: DIFFICULTIES, required: true }) difficulty!: Level;
  @Prop({ required: true, min: 0, max: 250_000_000, validate: Number.isInteger })
  priceVnd!: number;
  @Prop({ select: false }) priceCents?: number;
  @Prop({ default: 'VND', enum: ['VND'] }) currency!: string;
  @Prop({ min: 5, max: 10, default: 10, validate: Number.isInteger })
  platformFeePercent?: number;
  @Prop({
    enum: ['draft', 'pending_review', 'published', 'rejected', 'hidden'],
    default: 'draft',
    index: true,
  })
  status!: CourseStatus;
  @Prop({ default: '', trim: true, maxlength: 500 }) reviewNote!: string;
  // Set when an admin removes a course for abuse or security; enrolled learners lose access.
  @Prop({ default: false }) accessRevoked?: boolean;
  @Prop() submittedAt?: Date;
  @Prop() publishedAt?: Date;
  @Prop() reviewedAt?: Date;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User' })
  reviewedBy?: Types.ObjectId;
  @Prop({ type: [CourseModuleSchema], default: [] }) modules!: CourseModule[];
  // Set by `timestamps: true`; declared for typing only, not as schema paths.
  createdAt!: Date;
  updatedAt!: Date;
}

export const CourseSchema = SchemaFactory.createForClass(Course);

/** A stored course: hydrated document or lean object, both carry `_id`. */
export type CourseRecord = Course & { _id: Types.ObjectId };

CourseSchema.index({ title: 'text', summary: 'text', description: 'text' });

CourseSchema.index({ status: 1, submittedAt: -1, updatedAt: -1 });
