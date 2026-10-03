import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';



@Schema({ timestamps: true })
export class Tag {
  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  slug!: string;
  @Prop({ required: true, trim: true }) name!: string;
  @Prop({ required: true, trim: true, maxlength: 240 }) description!: string;
  @Prop({ default: true }) active!: boolean;
}

export const TagSchema = SchemaFactory.createForClass(Tag);
