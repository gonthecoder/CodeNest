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
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User' }) tutorId?: Types.ObjectId;
  @Prop({ min: 5, max: 10 }) platformFeePercent?: number;
  @Prop({ min: 0 }) platformFeeVnd?: number;
  @Prop({ min: 0 }) tutorRevenueVnd?: number;
  @Prop({
    enum: ['pending', 'paid', 'failed', 'cancelled'],
    default: 'pending',
  })
  status!: string;
  @Prop({ unique: true, sparse: true }) eventId?: string;
  @Prop({ unique: true, sparse: true }) checkoutKey?: string;
  @Prop() checkoutUrl?: string;
  @Prop() checkoutInitUntil?: Date;
}

export const PaymentSchema = SchemaFactory.createForClass(Payment);
