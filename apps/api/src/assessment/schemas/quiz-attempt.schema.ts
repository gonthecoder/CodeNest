import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, Types } from 'mongoose';

@Schema({ timestamps: true })
export class QuizAttempt {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  studentId!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Quiz', required: true })
  quizId!: Types.ObjectId;
  @Prop({
    type: [
      {
        _id: false,
        questionId: { type: SchemaTypes.ObjectId, required: true },
        answerIndex: { type: Number, min: 0, max: 3, required: true },
      },
    ],
    required: true,
  })
  answers!: { questionId: Types.ObjectId; answerIndex: number }[];
  @Prop({ min: 0, max: 100, required: true }) score!: number;
  @Prop({ type: Map, of: Number, default: {} }) tagScores!: Map<string, number>;
}

export const QuizAttemptSchema = SchemaFactory.createForClass(QuizAttempt);
QuizAttemptSchema.index({ studentId: 1, createdAt: -1, _id: -1 });
QuizAttemptSchema.index({ quizId: 1, studentId: 1, createdAt: -1, _id: -1 });
