import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, Types } from 'mongoose';

@Schema({ timestamps: true })
export class Question {
  createdAt!: Date;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  authorId!: Types.ObjectId;
  @Prop({ required: true, trim: true, maxlength: 180 }) title!: string;
  @Prop({ required: true, maxlength: 12000 }) body!: string;
  @Prop({ type: [{ type: SchemaTypes.ObjectId, ref: 'Tag' }], required: true })
  tagIds!: Types.ObjectId[];
  @Prop({ default: 0 }) voteScore!: number;
  @Prop({ default: 0 }) answerCount!: number;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Answer' })
  acceptedAnswerId?: Types.ObjectId;
  @Prop({ enum: ['visible', 'hidden'], default: 'visible' }) status!: string;
  updatedAt!: Date;
}

export const QuestionSchema = SchemaFactory.createForClass(Question);

QuestionSchema.index({ title: 'text', body: 'text' });
QuestionSchema.index({ status: 1, createdAt: -1, _id: -1 });
QuestionSchema.index({ status: 1, voteScore: -1, createdAt: -1, _id: -1 });
