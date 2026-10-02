import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, Types } from 'mongoose';



@Schema({ timestamps: true })
export class MediaUpload {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  ownerId!: Types.ObjectId;
  @Prop({ enum: ['avatar', 'video'], required: true }) kind!:
    'avatar' | 'video';
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Course' })
  courseId?: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId }) lessonId?: Types.ObjectId;
  @Prop({ required: true, maxlength: 700 }) objectPath!: string;
  @Prop({ unique: true, sparse: true }) providerUploadId?: string;
  @Prop({ required: true }) contentType!: string;
  @Prop({ required: true, min: 1 }) expectedSize!: number;
  @Prop({
    enum: ['initiated', 'completed', 'aborted', 'expired'],
    default: 'initiated',
  })
  status!: string;
  @Prop({ required: true }) expiresAt!: Date;
}

export const MediaUploadSchema = SchemaFactory.createForClass(MediaUpload);

MediaUploadSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
