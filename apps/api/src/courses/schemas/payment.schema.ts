import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, Types } from 'mongoose';



@Schema({ timestamps: true })
export class Payment {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Course', required: true })
  courseId!: Types.ObjectId;
  @Prop({ required: true, unique: true }) sessionId!: string;
  @Prop({ required: true }) expectedAmount!: number;
  @Prop({ required: true }) currency!: string;
  @Prop({ enum: ['pending', 'paid', 'failed'], default: 'pending' })
  status!: string;
  @Prop({ unique: true, sparse: true }) eventId?: string;
}

export const PaymentSchema = SchemaFactory.createForClass(Payment);
