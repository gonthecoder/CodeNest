import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, Types } from 'mongoose';



@Schema({ timestamps: true })
export class Comment {
  @Prop({ enum: ['question', 'answer'], required: true }) parentType!: string;
  @Prop({ type: SchemaTypes.ObjectId, required: true, index: true })
  parentId!: Types.ObjectId;
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  authorId!: Types.ObjectId;
  @Prop({ required: true, maxlength: 1200 }) body!: string;
  @Prop({ enum: ['visible', 'hidden'], default: 'visible' }) status!: string;
}

export const CommentSchema = SchemaFactory.createForClass(Comment);
