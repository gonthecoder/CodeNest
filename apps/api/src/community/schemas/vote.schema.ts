import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, Types } from 'mongoose';



@Schema({ timestamps: true })
export class Vote {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;
  @Prop({ enum: ['question', 'answer'], required: true }) targetType!: string;
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  targetId!: Types.ObjectId;
  @Prop({ enum: [-1, 1], required: true }) value!: number;
}

export const VoteSchema = SchemaFactory.createForClass(Vote);

VoteSchema.index({ userId: 1, targetType: 1, targetId: 1 }, { unique: true });
