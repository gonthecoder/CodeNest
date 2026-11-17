import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  AccountUnavailableException,
  MemberProfileNotFoundException,
  TutorProfileNotFoundException,
} from '../../common/exceptions';
import { Course } from '../../courses/schemas/course.schema';
import { PUBLIC_COURSE_PROJECTION } from '../../courses/utils/public-course.projection';
import { Tag } from '../../database/schemas/tag.schema';
import { ObjectStorageService } from '../../storage/object-storage.service';
import { ProfileDto } from '../dto/profile.dto';
import { toPublicUser } from '../public-user';
import { User } from '../schemas/user.schema';
import { ProfileOverviewService } from './profile-overview.service';

@Injectable()
export class ProfileService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Tag.name) private readonly tags: Model<Tag>,
    @InjectModel(Course.name) private readonly courses: Model<Course>,
    private readonly storage: ObjectStorageService,
    private readonly profileOverviewData: ProfileOverviewService,
  ) {}

  async profile(userId: string) {
    const user = await this.users.findById(userId);
    if (!user) throw new AccountUnavailableException();
    return {
      ...toPublicUser(user),
      avatarUrl: await this.signedAvatarUrl(user.avatarPath),
    };
  }

  async updateProfile(userId: string, dto: ProfileDto) {
    if (dto.followedTagIds) {
      const validTagCount = await this.tags.countDocuments({
        _id: { $in: dto.followedTagIds },
        active: true,
      });
      if (validTagCount !== dto.followedTagIds.length)
        throw new BadRequestException(
          'One or more selected tags are unavailable.',
        );
    }
    const { followedTagIds, areasOfExpertise, ...fields } = dto;
    const update: Record<string, unknown> = { ...fields };
    if (followedTagIds) update.followedTags = followedTagIds;
    if (areasOfExpertise)
      update.areasOfExpertise = [
        ...new Set(
          areasOfExpertise
            .map((item) => item.trim())
            .filter((item) => item.length >= 2),
        ),
      ];
    const user = await this.users.findByIdAndUpdate(userId, update, {
      new: true,
    });
    if (!user) throw new AccountUnavailableException();
    return this.profile(userId);
  }

  async publicUserProfile(userId: string) {
    if (!Types.ObjectId.isValid(userId))
      throw new MemberProfileNotFoundException(userId);
    const user = await this.users.findOne({
      _id: userId,
      deactivated: false,
    });
    if (!user || (user.role === 'tutor' && user.tutorApproval !== 'approved'))
      throw new MemberProfileNotFoundException(userId);

    const [courses, contributions] = await Promise.all([
      user.role === 'tutor'
        ? this.courses
            .find({ tutorId: userId, status: 'published' })
            .select(PUBLIC_COURSE_PROJECTION)
            .populate('tagIds', 'name slug description')
            .sort({ createdAt: -1 })
        : Promise.resolve([]),
      this.profileOverviewData.communityContributions(userId),
    ]);
    return {
      id: user._id.toString(),
      displayName: user.displayName,
      role: user.role,
      tutorApproval: user.role === 'tutor' ? user.tutorApproval : undefined,
      shortBio: user.shortBio || '',
      institution: user.institution || '',
      fieldOfStudy: user.fieldOfStudy || '',
      areasOfExpertise: user.areasOfExpertise || [],
      avatarUrl: await this.signedAvatarUrl(user.avatarPath),
      courses,
      contributions,
    };
  }

  async publicTutorProfile(tutorId: string) {
    const profile = await this.publicUserProfile(tutorId);
    if (profile.role !== 'tutor')
      throw new TutorProfileNotFoundException(tutorId);
    return profile;
  }

  private async signedAvatarUrl(path?: string) {
    if (!path) return undefined;
    try {
      return (await this.storage.signedGet(path, 60 * 60)).url;
    } catch {
      return undefined;
    }
  }
}
