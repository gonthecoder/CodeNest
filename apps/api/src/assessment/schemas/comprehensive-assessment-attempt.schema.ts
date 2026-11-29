import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, Types } from 'mongoose';
import type {
  OverallRules,
  SnapshotQuestion,
  gradeOverallAssessment,
} from '../utils/comprehensive-assessment';

type AssessmentStatus = 'in-progress' | 'submitted' | 'expired';
type AssessmentResult = ReturnType<typeof gradeOverallAssessment>;

export const COMPREHENSIVE_ATTEMPTS_COLLECTION =
  'comprehensiveassessmentattempts';

@Schema({ collection: COMPREHENSIVE_ATTEMPTS_COLLECTION })
export class ComprehensiveAssessmentAttempt {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  ownerId!: Types.ObjectId;

  @Prop({ required: true }) trackId!: string;
  @Prop({ required: true }) trackTitle!: string;
  @Prop({ required: true }) blueprintVersion!: string;
  @Prop({ required: true }) policyVersion!: string;
  @Prop({ type: SchemaTypes.Mixed, required: true }) rules!: OverallRules;
  @Prop({ required: true }) startedAt!: Date;
  @Prop({ required: true }) expiresAt!: Date;
  @Prop({ enum: ['in-progress', 'submitted', 'expired'], required: true })
  status!: AssessmentStatus;

  @Prop({ type: [SchemaTypes.Mixed], required: true, select: false })
  questions!: SnapshotQuestion[];

  @Prop({
    type: [{ _id: false, questionId: String, answerIndex: Number }],
    default: undefined,
    select: false,
  })
  answers?: { questionId: string; answerIndex: number }[];

  @Prop() submittedAt?: Date;
  @Prop({ type: SchemaTypes.Mixed }) result?: AssessmentResult;
  @Prop() achievedAt?: Date;
}

export const ComprehensiveAssessmentAttemptSchema =
  SchemaFactory.createForClass(ComprehensiveAssessmentAttempt);
ComprehensiveAssessmentAttemptSchema.index({
  ownerId: 1,
  trackId: 1,
  status: 1,
  submittedAt: -1,
  _id: -1,
});
ComprehensiveAssessmentAttemptSchema.index(
  { ownerId: 1, trackId: 1, policyVersion: 1, status: 1 },
  { unique: true, partialFilterExpression: { status: 'in-progress' } },
);
ComprehensiveAssessmentAttemptSchema.index(
  { ownerId: 1, trackId: 1, policyVersion: 1 },
  { unique: true, partialFilterExpression: { achievedAt: { $type: 'date' } } },
);
