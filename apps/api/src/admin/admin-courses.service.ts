import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';
import { FilterQuery, HydratedDocument, Model, Types } from 'mongoose';
import { NotificationsService } from '../notifications/notifications.service';
import { Course, type CourseStatus, NotificationType, User } from '../schemas';
import { escapeRegex } from './admin.utils';
import { CourseNotFoundException } from '../common/exceptions';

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

type CourseDocument = HydratedDocument<Course>;

@Injectable()
export class AdminCoursesService {
  private readonly logger = new Logger(AdminCoursesService.name);

  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Course.name) private readonly courses: Model<Course>,
    private readonly notifications: NotificationsService,
  ) {}

  async list(dto: ListAdminCoursesQueryDto) {
    const page = dto.page ?? 1;
    const limit = dto.limit ?? 8;
    const filter: FilterQuery<Course> = {};
    if (dto.courseId) filter._id = dto.courseId;
    if (dto.status) filter.status = dto.status;
    if (dto.q?.trim()) {
      const search = new RegExp(escapeRegex(dto.q.trim()), 'i');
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

  async moderate(
    id: string,
    action: 'approve' | 'reject' | 'hide',
    note: string | undefined,
    adminId: string,
  ) {
    const course = await this.courses.findById(id);
    if (!course) throw new CourseNotFoundException(id);
    this.assertTransition(course.status, action);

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

    const deliveries: Promise<unknown>[] = [
      this.notifyTutorOfDecision(id, saved, action, adminId).catch(() =>
        this.logger.warn(
          `notification.course-review-decision.failed courseId=${id} action=${action}`,
        ),
      ),
    ];
    if (action === 'approve')
      deliveries.push(
        this.notifyApproval(id, course, saved, previouslyPublished).catch(() =>
          this.logger.warn(
            `notification.course-approval.failed courseId=${id}`,
          ),
        ),
      );
    await Promise.all(deliveries);

    return saved;
  }

  private assertTransition(
    status: CourseStatus,
    action: 'approve' | 'reject' | 'hide',
  ) {
    if (action === 'hide' && status !== 'published')
      throw new BadRequestException('Only a published course can be hidden.');
    if (
      (action === 'approve' || action === 'reject') &&
      status !== 'pending_review'
    )
      throw new BadRequestException(
        'Only a course pending review can be approved or rejected.',
      );
  }

  private notifyTutorOfDecision(
    id: string,
    course: CourseDocument,
    action: 'approve' | 'reject' | 'hide',
    adminId: string,
  ) {
    const decisions = {
      approve: {
        type: NotificationType.COURSE_APPROVED,
        title: 'Your course was approved',
      },
      reject: {
        type: NotificationType.COURSE_REJECTED,
        title: 'Your course needs changes',
      },
      hide: {
        type: NotificationType.COURSE_HIDDEN,
        title: 'Your course was hidden',
      },
    } as const;
    const decision = decisions[action];
    const reviewedAt = course.reviewedAt?.toISOString() || 'reviewed';

    return this.notifications.createNotification({
      recipientId: course.tutorId.toString(),
      actorId: adminId,
      type: decision.type,
      title: decision.title,
      entityType: 'course',
      entityId: id,
      metadata: {
        decision: action,
        reviewNote: course.reviewNote,
      },
      dedupeKey: `course-review-decision:${id}:${reviewedAt}:${action}`,
    });
  }

  private async notifyApproval(
    id: string,
    course: CourseDocument,
    saved: CourseDocument,
    previouslyPublished: boolean,
  ) {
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
      return;
    }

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
