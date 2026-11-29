import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, Types } from 'mongoose';

@Schema({ timestamps: true })
export class CourseKnowledge {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Course', required: true })
  courseId!: Types.ObjectId;
  @Prop({ required: true, match: /^[a-f\d]{64}$/ }) metadataHash!: string;
  @Prop({ required: true, maxlength: 2400 }) text!: string;
  @Prop({ type: [Number], required: true, select: false }) embedding!: number[];
  @Prop({ required: true }) spaceKey!: string;
  @Prop({ required: true, min: 1, max: 8192 }) dimensions!: number;
}

export const CourseKnowledgeSchema =
  SchemaFactory.createForClass(CourseKnowledge);
CourseKnowledgeSchema.index({ courseId: 1 }, { unique: true });
