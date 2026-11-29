import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Schema as MongooseSchema, SchemaTypes, Types } from 'mongoose';

const issuerSnapshotSchema = new MongooseSchema(
  {
    name: { type: String, enum: ['CodeNest'], required: true },
    tutorName: String,
  },
  { _id: false },
);

const completionBasisSchema = new MongooseSchema(
  {
    version: { type: Number, enum: [1], required: true },
    totalLessons: { type: Number, min: 1, required: true },
    completedLessons: { type: Number, min: 1, required: true },
  },
  { _id: false },
);

@Schema()
export class Certificate {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Course', required: true })
  courseId!: Types.ObjectId;

  @Prop({ type: String, enum: ['COURSE_COMPLETION'], required: true })
  certificateType!: 'COURSE_COMPLETION';

  @Prop({ required: true, match: /^CN-[0-9A-F]{32}$/ })
  certificateCode!: string;

  @Prop({ required: true }) learnerNameSnapshot!: string;
  @Prop({ required: true }) courseTitleSnapshot!: string;

  @Prop({ type: issuerSnapshotSchema, required: true })
  issuerSnapshot!: { name: 'CodeNest'; tutorName?: string };

  @Prop({ type: completionBasisSchema, required: true })
  completionBasis!: {
    version: 1;
    totalLessons: number;
    completedLessons: number;
  };

  @Prop({ required: true }) completedAt!: Date;
  @Prop({ required: true }) issuedAt!: Date;

  @Prop({ type: String, enum: ['issued'], required: true })
  status!: 'issued';
}

export const CertificateSchema = SchemaFactory.createForClass(Certificate);

CertificateSchema.index(
  { userId: 1, courseId: 1, certificateType: 1 },
  { unique: true },
);
CertificateSchema.index({ certificateCode: 1 }, { unique: true });
CertificateSchema.index({ userId: 1, issuedAt: -1, _id: -1 });
