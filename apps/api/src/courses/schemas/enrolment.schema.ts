import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, Types } from 'mongoose';

@Schema({ timestamps: true })
export class Enrolment {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Course', required: true })
  courseId!: Types.ObjectId;
  @Prop({ enum: ['free', 'paid'], required: true }) source!: string;
}

export const EnrolmentSchema = SchemaFactory.createForClass(Enrolment);

EnrolmentSchema.index({ userId: 1, courseId: 1 }, { unique: true });
EnrolmentSchema.index({ courseId: 1, userId: 1 });
