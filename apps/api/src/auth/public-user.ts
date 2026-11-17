import { Types } from 'mongoose';
import { User } from './schemas/user.schema';

/** The account fields the API returns to the account owner. */
export function toPublicUser(user: User & { _id: Types.ObjectId }) {
  return {
    id: user._id.toString(),
    displayName: user.displayName,
    email: user.email,
    emailVerified: user.emailVerified,
    role: user.role,
    requestedRole: user.requestedRole,
    tutorApproval: user.tutorApproval,
    followedTags: user.followedTags?.map(String) || [],
    skillLevel: user.skillLevel,
    learningGoal: user.learningGoal || '',
    shortBio: user.shortBio || '',
    institution: user.institution || '',
    fieldOfStudy: user.fieldOfStudy || '',
    areasOfExpertise: user.areasOfExpertise || [],
    hasAvatar: Boolean(user.avatarPath),
  };
}
