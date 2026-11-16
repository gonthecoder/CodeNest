import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { DIFFICULTIES, Level, Role } from '../../common/types/domain.types';

@Schema({ timestamps: true })
export class User {
  @Prop({ required: true, trim: true, maxlength: 80 }) displayName!: string;
  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  email!: string;
  @Prop() passwordHash?: string;
  @Prop({ default: false }) emailVerified!: boolean;
  @Prop({ enum: ['student', 'tutor', 'admin'], default: 'student' })
  role!: Role;
  @Prop({ enum: ['student', 'tutor'], default: 'student' }) requestedRole!:
    'student' | 'tutor';
  @Prop({ enum: ['none', 'pending', 'approved', 'rejected'], default: 'none' })
  tutorApproval!: string;
  @Prop({ type: [{ type: SchemaTypes.ObjectId, ref: 'Tag' }], default: [] })
  followedTags!: Types.ObjectId[];
  @Prop({ enum: DIFFICULTIES, default: 'beginner' }) skillLevel!: Level;
  @Prop({ default: '', trim: true, maxlength: 500 }) learningGoal!: string;
  @Prop({ default: 0, select: false }) learningAssistantRevision!: number;
  @Prop({ default: 0, select: false }) certificateRevision!: number;
  @Prop({ default: '', trim: true, maxlength: 600 }) shortBio!: string;
  @Prop({ default: '', trim: true, maxlength: 160 }) institution!: string;
  @Prop({ default: '', trim: true, maxlength: 160 }) fieldOfStudy!: string;
  @Prop({ type: [String], default: [] }) areasOfExpertise!: string[];
  @Prop({ default: '', maxlength: 500 }) avatarPath!: string;
  @Prop() googleId?: string;
  @Prop({ default: false }) deactivated!: boolean;
}

export type UserDocument = HydratedDocument<User>;

export const UserSchema = SchemaFactory.createForClass(User);
