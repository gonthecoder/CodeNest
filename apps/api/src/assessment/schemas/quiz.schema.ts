import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, Types } from 'mongoose';

@Schema({ timestamps: true })
export class Quiz {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  tutorId!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Course' })
  courseId?: Types.ObjectId;
  @Prop({ required: true, maxlength: 140 }) title!: string;
  @Prop({ type: [{ type: SchemaTypes.ObjectId, ref: 'Tag' }], required: true })
  tagIds!: Types.ObjectId[];
  @Prop({
    type: [{ type: SchemaTypes.ObjectId, ref: 'QuestionBankItem' }],
    required: true,
  })
  questionIds!: Types.ObjectId[];
  @Prop({ default: true }) published!: boolean;
}

export const QuizSchema = SchemaFactory.createForClass(Quiz);
QuizSchema.index({ tutorId: 1, courseId: 1 });
