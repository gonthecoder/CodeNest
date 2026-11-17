import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, Types } from 'mongoose';



@Schema({ timestamps: true })
export class Answer {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'Question',
    required: true,
    index: true,
  })
  questionId!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  authorId!: Types.ObjectId;
  @Prop({ required: true, maxlength: 12000 }) body!: string;
  @Prop({ default: 0 }) voteScore!: number;
  @Prop({ enum: ['visible', 'hidden'], default: 'visible' }) status!: string;
  // Set by `timestamps: true`; declared for typing only, not as schema paths.
  createdAt!: Date;
  updatedAt!: Date;
}

export const AnswerSchema = SchemaFactory.createForClass(Answer);
