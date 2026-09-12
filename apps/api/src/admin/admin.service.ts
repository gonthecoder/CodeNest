import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';
import { FilterQuery, Model, Types } from 'mongoose';
import {
  Answer,
  Comment,
  Course,
  CourseStatus,
  NotificationType,
  Question,
  RefreshSession,
  Report,
  Tag,
  User,
} from '../schemas';
import { NotificationsService } from '../notifications/notifications.service';

export class TutorDecisionDto {
  @IsIn(['approved', 'rejected']) decision!: 'approved' | 'rejected';
}
export class TagDto {
  @IsString() @Length(2, 64) slug!: string;
  @IsString() @Length(2, 80) name!: string;
  @IsString() @Length(4, 240) description!: string;
}
export class UpdateTagDto {
  @IsOptional() @IsString() @Length(2, 64) slug?: string;
  @IsOptional() @IsString() @Length(2, 80) name?: string;
  @IsOptional() @IsString() @Length(4, 240) description?: string;
  @IsOptional() @IsBoolean() active?: boolean;
}
export class ModerationDto {
  @IsIn(['dismissed', 'hidden']) action!: 'dismissed' | 'hidden';
}
export class ListUsersQueryDto {
  @IsIn(['student', 'tutor']) group!: 'student' | 'tutor';
  @IsOptional() @IsIn(['active', 'deactivated']) status?:
    'active' | 'deactivated';
  @IsOptional() @IsIn(['pending', 'approved', 'rejected']) approval?:
    'pending' | 'approved' | 'rejected';
  @IsOptional() @IsString() @Length(1, 80) q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit?: number;
}
export class UpdateUserStatusDto {
  @IsIn(['deactivate', 'reactivate']) action!: 'deactivate' | 'reactivate';
}
export class ListAdminCoursesQueryDto {
  @IsOptional()
  @IsIn(['draft', 'pending_review', 'published', 'rejected', 'hidden'])
  status?: CourseStatus;
  @IsOptional() @IsString() @Length(1, 160) q?: string;
  @IsOptional() @IsMongoId() courseId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit?: number;
}
export class CourseModerationDto {
  @IsIn(['approve', 'reject', 'hide'])
  action!: 'approve' | 'reject' | 'hide';
  @IsOptional() @IsString() @Length(3, 500) note?: string;
}

const managedUserFields =
  'displayName email emailVerified role requestedRole tutorApproval skillLevel deactivated createdAt updatedAt';

@Injectable()
export class AdminService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(RefreshSession.name)
    private readonly refreshSessions: Model<RefreshSession>,
    @InjectModel(Tag.name) private readonly tags: Model<Tag>,
    @InjectModel(Report.name) private readonly reports: Model<Report>,
    @InjectModel(Question.name) private readonly questions: Model<Question>,
    @InjectModel(Answer.name) private readonly answers: Model<Answer>,
    @InjectModel(Comment.name) private readonly comments: Model<Comment>,
    @InjectModel(Course.name) private readonly courses: Model<Course>,
    private readonly notifications: NotificationsService,
  ) {}

  tutors() {
    return this.users
      .find({
        requestedRole: 'tutor',
        tutorApproval: 'pending',
        deactivated: { $ne: true },
      })
      .select('displayName email requestedRole tutorApproval createdAt');
  }
  async decideTutor(id: string, decision: 'approved' | 'rejected') {
    const user = await this.users.findOne({ _id: id, requestedRole: 'tutor' });
    if (!user) throw new NotFoundException('Tutor request not found.');
    if (user.deactivated)
      throw new BadRequestException(
        'Reactivate this account before reviewing its tutor request.',
      );
    user.tutorApproval = decision;
    user.role = decision === 'approved' ? 'tutor' : 'student';
    await user.save();
    return this.users.findById(user._id).select(managedUserFields);
  }
  async usersList(dto: ListUsersQueryDto) {
    const page = dto.page ?? 1;
    const limit = dto.limit ?? 10;
    const clauses: FilterQuery<User>[] = [
      { role: { $ne: 'admin' } },
      dto.group === 'tutor'
        ? { $or: [{ role: 'tutor' }, { requestedRole: 'tutor' }] }
        : { role: 'student', requestedRole: 'student' },
    ];

    if (dto.q?.trim()) {
      const search = new RegExp(this.escapeRegex(dto.q.trim()), 'i');
      clauses.push({ $or: [{ displayName: search }, { email: search }] });
    }

    const filter: FilterQuery<User> = { $and: clauses };
    if (dto.status) filter.deactivated = dto.status === 'deactivated';
    if (dto.group === 'tutor' && dto.approval)
      filter.tutorApproval = dto.approval;

    const [items, total] = await Promise.all([
      this.users
        .find(filter)
        .select(managedUserFields)
        .sort({ createdAt: -1, _id: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      this.users.countDocuments(filter),
    ]);

    return {
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }
  async updateUserStatus(id: string, action: 'deactivate' | 'reactivate') {
    if (!Types.ObjectId.isValid(id))
      throw new NotFoundException('Managed user not found.');
    const user = await this.users.findOne({ _id: id, role: { $ne: 'admin' } });
    if (!user) throw new NotFoundException('Managed user not found.');

    user.deactivated = action === 'deactivate';
    await user.save();

    if (user.deactivated) {
      await this.refreshSessions.updateMany(
        { userId: user._id, revokedAt: { $exists: false } },
        { $set: { revokedAt: new Date() } },
      );
    }

    return this.users.findById(user._id).select(managedUserFields);
  }
  async coursesList(dto: ListAdminCoursesQueryDto) {
    const page = dto.page ?? 1;
    const limit = dto.limit ?? 8;
    const filter: FilterQuery<Course> = {};
    if (dto.courseId) filter._id = dto.courseId;
    if (dto.status) filter.status = dto.status;
    if (dto.q?.trim()) {
      const search = new RegExp(this.escapeRegex(dto.q.trim()), 'i');
      const tutors = await this.users
        .find({
          role: 'tutor',
          $or: [{ displayName: search }, { email: search }],
        })
        .select('_id')
        .lean<{ _id: Types.ObjectId }[]>();
      filter.$or = [
        { title: search },
        { summary: search },
        { tutorId: { $in: tutors.map((tutor) => tutor._id) } },
      ];
    }
    const [items, total] = await Promise.all([
      this.courses
        .find(filter)
        .populate('tutorId', 'displayName email')
        .populate('tagIds', 'name slug')
        .sort({ submittedAt: -1, updatedAt: -1, _id: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      this.courses.countDocuments(filter),
    ]);
    return {
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }
  async moderateCourse(
    id: string,
    action: 'approve' | 'reject' | 'hide',
    note: string | undefined,
    adminId: string,
  ) {
    const course = await this.courses.findById(id);
    if (!course) throw new NotFoundException('Course not found.');
    if (action === 'hide' && course.status !== 'published')
      throw new BadRequestException('Only a published course can be hidden.');
    if (
      (action === 'approve' || action === 'reject') &&
      course.status !== 'pending_review'
    )
      throw new BadRequestException(
        'Only a course pending review can be approved or rejected.',
      );
    const reviewNote = note?.trim() || '';
    if ((action === 'reject' || action === 'hide') && !reviewNote)
      throw new BadRequestException(
        'Explain why the course is being rejected or hidden.',
      );

    const previouslyPublished = Boolean(course.publishedAt);
    course.status =
      action === 'approve'
        ? 'published'
        : action === 'reject'
          ? 'rejected'
          : 'hidden';
    course.reviewNote = reviewNote;
    course.reviewedAt = new Date();
    course.reviewedBy = new Types.ObjectId(adminId);
    if (action === 'approve' && !course.publishedAt)
      course.publishedAt = new Date();
    const saved = await course.save();

    if (action === 'approve') {
      const tutorId = course.tutorId.toString();
      if (previouslyPublished) {
        const recipients = await this.notifications.courseEnrolleeIds(
          id,
          tutorId,
        );
        const version = String(saved.get('__v'));
        await this.notifications.createManyNotifications(
          recipients.map((recipientId) => ({
            recipientId,
            actorId: tutorId,
            type: NotificationType.COURSE_UPDATED,
            title: 'An enrolled course was updated',
            entityType: 'course' as const,
            entityId: id,
            dedupeKey: `course-updated:${id}:${version}`,
          })),
        );
      } else {
        const tagIds = course.tagIds.map((tagId) => tagId.toString());
        const recipients = await this.notifications.recipientsFollowingTags(
          tagIds,
          tutorId,
        );
        await this.notifications.createManyNotifications(
          recipients.map((recipientId) => ({
            recipientId,
            actorId: tutorId,
            type: NotificationType.COURSE_PUBLISHED,
            title: 'A new course matches your interests',
            entityType: 'course' as const,
            entityId: id,
            dedupeKey: `course-published:${id}`,
          })),
        );
      }
    }
    return saved;
  }
  tagsList() {
    return this.tags.find().sort({ name: 1 });
  }
  createTag(dto: TagDto) {
    return this.saveTag(() =>
      this.tags.create({ ...dto, slug: dto.slug.toLowerCase() }),
    );
  }
  async updateTag(id: string, dto: UpdateTagDto) {
    const tag = await this.tags.findById(id);
    if (!tag) throw new NotFoundException('Tag not found.');
    Object.assign(tag, dto, dto.slug ? { slug: dto.slug.toLowerCase() } : {});
    return this.saveTag(() => tag.save());
  }
  async reportsList() {
    const reports = await this.reports
      .find({ status: 'open' })
      .populate('reporterId', 'displayName email')
      .sort({ createdAt: 1 });
    return Promise.all(
      reports.map(async (report) => {
        let summary = 'Content is no longer available.';
        let href: string | undefined;
        if (report.targetType === 'question') {
          const question = await this.questions.findById(report.targetId);
          if (question) {
            summary = `${question.title} — ${question.body.slice(0, 180)}`;
            href = `/questions/${question._id.toString()}`;
          }
        } else if (report.targetType === 'answer') {
          const answer = await this.answers.findById(report.targetId);
          if (answer) {
            summary = answer.body.slice(0, 220);
            href = `/questions/${answer.questionId.toString()}`;
          }
        } else {
          const comment = await this.comments.findById(report.targetId);
          if (comment) {
            summary = comment.body.slice(0, 220);
            if (comment.parentType === 'question')
              href = `/questions/${comment.parentId.toString()}`;
            else {
              const answer = await this.answers.findById(comment.parentId);
              if (answer) href = `/questions/${answer.questionId.toString()}`;
            }
          }
        }
        return { ...report.toObject(), context: { summary, href } };
      }),
    );
  }
  async resolveReport(id: string, action: 'dismissed' | 'hidden') {
    const report = await this.reports.findById(id);
    if (!report || report.status !== 'open')
      throw new NotFoundException('Open report not found.');
    if (action === 'hidden') {
      if (report.targetType === 'question')
        await this.questions.findByIdAndUpdate(report.targetId, {
          status: 'hidden',
        });
      else if (report.targetType === 'answer') {
        const answer = await this.answers.findOneAndUpdate(
          { _id: report.targetId, status: 'visible' },
          { $set: { status: 'hidden' } },
        );
        if (answer) {
          const question = await this.questions.findById(answer.questionId);
          if (question) {
            question.answerCount = Math.max(0, question.answerCount - 1);
            if (question.acceptedAnswerId?.toString() === answer._id.toString())
              question.acceptedAnswerId = undefined;
            await question.save();
          }
        }
      } else
        await this.comments.findByIdAndUpdate(report.targetId, {
          status: 'hidden',
        });
      await this.reports.updateMany(
        {
          targetType: report.targetType,
          targetId: report.targetId,
          status: 'open',
        },
        { $set: { status: 'hidden' } },
      );
    }
    report.status = action;
    return report.save();
  }

  private escapeRegex(value: string) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  private async saveTag<T>(work: () => Promise<T>) {
    try {
      return await work();
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code?: number }).code === 11000
      )
        throw new BadRequestException('A tag with this slug already exists.');
      throw error;
    }
  }
}
