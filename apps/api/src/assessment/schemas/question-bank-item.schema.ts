import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, Types } from 'mongoose';
import { DIFFICULTIES, Level } from '../../common/types/domain.types';

@Schema({ timestamps: true })
export class QuestionBankItem {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  tutorId!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Course' })
  courseId?: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Tag', required: true })
  tagId!: Types.ObjectId;
  @Prop({ required: true, maxlength: 300 }) learningOutcome!: string;
  @Prop({ enum: DIFFICULTIES, required: true }) difficulty!: Level;
  @Prop({ required: true, maxlength: 1200 }) stem!: string;
  @Prop({
    type: [String],
    required: true,
    validate: (options: string[]) => options.length === 4,
  })
  options!: string[];
  @Prop({ min: 0, max: 3, required: true }) answerIndex!: number;
  @Prop({ required: true, maxlength: 1600 }) explanation!: string;
  @Prop({ enum: ['draft', 'approved', 'rejected'], default: 'draft' })
  status!: string;
  @Prop({ enum: ['manual', 'gemini', 'seed'], default: 'manual' })
  source!: 'manual' | 'gemini' | 'seed';
}

export const QuestionBankItemSchema =
  SchemaFactory.createForClass(QuestionBankItem);
