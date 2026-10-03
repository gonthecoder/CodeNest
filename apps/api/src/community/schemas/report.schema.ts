import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, Types } from 'mongoose';



@Schema({ timestamps: true })
export class Report {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  reporterId!: Types.ObjectId;
  @Prop({ enum: ['question', 'answer', 'comment'], required: true })
  targetType!: string;
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  targetId!: Types.ObjectId;
  @Prop({ required: true, maxlength: 500 }) reason!: string;
  @Prop({ enum: ['open', 'dismissed', 'hidden'], default: 'open' })
  status!: string;
}

export const ReportSchema = SchemaFactory.createForClass(Report);

ReportSchema.index(
  { reporterId: 1, targetType: 1, targetId: 1 },
  { unique: true, partialFilterExpression: { status: 'open' } },
);
