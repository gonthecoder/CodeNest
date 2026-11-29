import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, HydratedDocument, Model, Types } from 'mongoose';
import { User } from '../auth/schemas/user.schema';
import { CourseNotFoundException } from '../common/exceptions';
import { Course } from '../courses/schemas/course.schema';
import { Payment } from '../courses/schemas/payment.schema';
import {
  applyModeration,
  type ModerationAction,
} from '../courses/domain/course-lifecycle';
import { confirmedSandboxPayment } from '../courses/utils/sandbox-payment-revenue';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationType } from '../notifications/types/notification.types';
import { escapeRegex } from '../common/utils/escape-regex';
import { ListAdminCoursesQueryDto } from './dto/admin-courses-query.dto';

type CourseDocument = HydratedDocument<Course>;

@Injectable()
export class AdminCoursesService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Course.name) private readonly courses: Model<Course>,
    private readonly notifications: NotificationsService,
    @InjectModel(Payment.name) private readonly payments: Model<Payment>,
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

    const [fees] = await this.payments.aggregate<{
      total: { amount: number }[];
      courses: { _id: Types.ObjectId; amount: number }[];
    }>([
      { $match: confirmedSandboxPayment },
      {
        $facet: {
          total: [
            { $group: { _id: null, amount: { $sum: '$platformFeeVnd' } } },
          ],
          courses: [
            {
              $match: { courseId: { $in: items.map((course) => course._id) } },
            },
            {
              $group: { _id: '$courseId', amount: { $sum: '$platformFeeVnd' } },
            },
          ],
        },
      },
    ]);
    const courseFees = new Map(
      fees?.courses.map(({ _id, amount }) => [_id.toString(), amount]),
    );
    return {
      totalPlatformFeeVnd: fees?.total[0]?.amount ?? 0,
      items: items.map((course) => ({
        ...course,
        platformFeePercent: course.platformFeePercent ?? 10,
        platformFeeVnd: courseFees.get(course._id.toString()) ?? 0,
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async updatePlatformFee(id: string, platformFeePercent: number) {
    const { matchedCount } = await this.courses.updateOne(
      { _id: id },
      { $set: { platformFeePercent } },
      { runValidators: true },
    );
    if (!matchedCount) throw new CourseNotFoundException(id);
    return { platformFeePercent };
  }

  async moderate(
    id: string,
    action: ModerationAction,
    note: string | undefined,
    adminId: string,
    revokeAccess = false,
  ) {
    const course = await this.courses.findById(id);
    if (!course) throw new CourseNotFoundException(id);
    const previouslyPublished = Boolean(course.publishedAt);
    applyModeration(course, action, { adminId, note, revokeAccess });
    const saved = await course.save();

    await Promise.all([
      this.notifyTutorOfDecision(id, saved, action, adminId),
      action === 'approve' &&
        this.notifyApproval(id, saved, previouslyPublished),
    ]);

    return saved;
  }

  private notifyTutorOfDecision(
    id: string,
    course: CourseDocument,
    action: ModerationAction,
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
    previouslyPublished: boolean,
  ) {
    const tutorId = course.tutorId.toString();
    if (previouslyPublished) {
      const recipients = await this.notifications.courseEnrolleeIds(
        id,
        tutorId,
      );
      const version = String(course.get('__v'));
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
