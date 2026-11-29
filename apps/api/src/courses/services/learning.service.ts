import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model } from 'mongoose';
import { User } from '../../auth/schemas/user.schema';
import { AuthUser, assertOwner } from '../../common';
import {
  CourseAccessDeniedException,
  CourseNotFoundException,
} from '../../common/exceptions';
import { escapeRegex } from '../../common/utils/escape-regex';
import { Tag } from '../../database/schemas/tag.schema';
import { NotificationsService } from '../../notifications/notifications.service';
import { NotificationType } from '../../notifications/types/notification.types';
import { ObjectStorageService } from '../../storage/object-storage.service';
import { CourseDto } from '../dto/course.dto';
import { ListCoursesQueryDto } from '../dto/course-query.dto';
import { submitForReview } from '../domain/course-lifecycle';
import { mergeCurriculum, type RemovedLesson } from '../domain/curriculum';
import { Course } from '../schemas/course.schema';
import { courseLessonIds } from '../utils/learning-progress';
import { PUBLIC_COURSE_PROJECTION } from '../utils/public-course.projection';
import { CourseStudentReviewsService } from './course-student-reviews.service';
import { EnrolmentService } from './enrolment.service';
import { LearningProgressService } from './learning-progress.service';

@Injectable()
export class LearningService {
  private readonly logger = new Logger(LearningService.name);
  constructor(
    @InjectModel(Course.name) private readonly courses: Model<Course>,
    @InjectModel(Tag.name) private readonly tags: Model<Tag>,
    private readonly storage: ObjectStorageService,
    private readonly notifications: NotificationsService,
    private readonly progressTracking: LearningProgressService,
    private readonly courseEnrolments: EnrolmentService,
    private readonly studentReviews: CourseStudentReviewsService,
    @InjectModel(User.name) private readonly users: Model<User>,
  ) {}

  private async validTags(tagIds: string[]) {
    const count = await this.tags.countDocuments({
      _id: { $in: tagIds },
      active: true,
    });
    if (!tagIds.length || count !== tagIds.length)
      throw new BadRequestException('Choose one or more active tags.');
  }

  async list(query: ListCoursesQueryDto) {
    let filter: FilterQuery<Course> = { status: 'published' };
    if (query.tag) filter.tagIds = query.tag;
    if (query.price) filter.priceVnd = query.price === 'free' ? 0 : { $gt: 0 };
    if (query.difficulty) filter.difficulty = query.difficulty;
    const keyword = query.q?.trim();
    const search = keyword ? new RegExp(escapeRegex(keyword), 'i') : undefined;
    const [languageIds, matchingTagIds, matchingTutorIds] = await Promise.all([
      query.language
        ? this.tags.distinct('_id', { slug: query.language, active: true })
        : [],
      search
        ? this.tags.distinct('_id', {
            $or: [{ name: search }, { slug: search }],
          })
        : [],
      search
        ? this.users.distinct('_id', { role: 'tutor', displayName: search })
        : [],
    ]);
    if (query.language) {
      if (!languageIds.length) return [];
      filter.tagIds = {
        $all: [...languageIds, ...(query.tag ? [query.tag] : [])],
      };
    }
    if (search) {
      // shortcut: substring scans the catalogue, use a substring index if search slows down.
      filter.$or = [
        { title: search },
        { tagIds: { $in: matchingTagIds } },
        { tutorId: { $in: matchingTutorIds } },
      ];
    }
    const { minRating } = query;
    let summaries:
      Awaited<ReturnType<CourseStudentReviewsService['summaries']>> | undefined;
    if (minRating !== undefined) {
      const candidateIds = await this.courses.distinct('_id', filter);
      const candidateSummaries = await this.studentReviews.summaries(
        candidateIds.map(String),
      );
      const ratedIds = candidateIds.filter((id) => {
        const rating = candidateSummaries.get(String(id))?.averageRating;
        return rating != null && rating >= minRating;
      });
      if (!ratedIds.length) return [];
      filter = { ...filter, _id: { $in: ratedIds } };
      summaries = candidateSummaries;
    }
    const courses = await this.courses
      .find(filter)
      .select(PUBLIC_COURSE_PROJECTION)
      .populate('tutorId', 'displayName')
      .populate('tagIds', 'name slug')
      .sort({ createdAt: -1 });
    if (search) {
      const startsWith = new RegExp(`^${search.source}`, 'i');
      const rank = (title: string) =>
        startsWith.test(title) ? 0 : search.test(title) ? 1 : 2;
      courses.sort((a, b) => rank(a.title) - rank(b.title));
    }
    summaries ??= await this.studentReviews.summaries(
      courses.map((course) => course._id.toString()),
    );
    return courses.map((course) => ({
      ...course.toObject(),
      ...summaries.get(course._id.toString()),
    }));
  }

  async detail(id: string) {
    const course = await this.courses
      .findOne({ _id: id, status: 'published' })
      .select(PUBLIC_COURSE_PROJECTION)
      .populate('tutorId', 'displayName')
      .populate('tagIds', 'name slug description');
    if (!course) throw new CourseNotFoundException(id);
    const summaries = await this.studentReviews.summaries([
      course._id.toString(),
    ]);
    return { ...course.toObject(), ...summaries.get(course._id.toString()) };
  }

  async mine(user: AuthUser) {
    return this.courses
      .find({ tutorId: user.id })
      .populate('tagIds', 'name slug')
      .sort({ updatedAt: -1 });
  }

  async create(user: AuthUser, dto: CourseDto) {
    await this.validTags(dto.tagIds);
    const modules = (dto.modules || []).map((module) => ({
      title: module.title,
      lessons: module.lessons.map((lesson) => ({
        title: lesson.title,
        description: lesson.description,
        transcript: lesson.transcript,
        durationSeconds: lesson.durationSeconds,
      })),
    }));
    return this.courses.create({
      ...dto,
      tutorId: user.id,
      currency: 'VND',
      modules,
    });
  }

  async update(id: string, user: AuthUser, dto: CourseDto) {
    const course = await this.ownedCourse(id, user);
    await this.validTags(dto.tagIds);
    const { modules, removed, lessonsChanged } = mergeCurriculum(
      course.modules,
      dto.modules || [],
    );
    const previousStatus = course.status;
    Object.assign(course, dto, { modules, currency: 'VND' });
    const changed = course.isModified();
    // Editing a live course sends it back for review before learners see the change.
    if (previousStatus === 'published' && changed) submitForReview(course);
    const saved = await course.save();
    // Only after a successful save: a failed save must not lose videos or progress.
    if (lessonsChanged)
      await this.progressTracking.handleCurriculumChange(
        saved._id.toString(),
        courseLessonIds(saved),
        removed.map((lesson) => lesson.id),
      );
    await this.deleteLessonVideos(saved._id.toString(), removed);
    const reviewTitle =
      previousStatus === 'published' && changed
        ? 'Course changes are waiting for review'
        : previousStatus === 'pending_review'
          ? 'A course is waiting for review'
          : null;
    if (reviewTitle)
      await this.notifyAdminsOfCourseReview(
        id,
        user.id,
        saved.submittedAt,
        reviewTitle,
      );
    return saved;
  }

  async publish(id: string, user: AuthUser) {
    const course = await this.ownedCourse(id, user);
    if (!course.modules.some((module) => module.lessons.length))
      throw new BadRequestException(
        'Add at least one lesson before publishing.',
      );
    if (course.status === 'published') return course;
    if (course.status === 'pending_review') {
      await this.notifyAdminsOfCourseReview(
        id,
        user.id,
        course.submittedAt,
        'A course is waiting for review',
      );
      return course;
    }
    submitForReview(course);
    const saved = await course.save();
    await this.notifyAdminsOfCourseReview(
      id,
      user.id,
      saved.submittedAt,
      'A course is waiting for review',
    );
    return saved;
  }

  private async ownedCourse(id: string, user: AuthUser) {
    const course = await this.courses.findById(id);
    if (!course) throw new CourseNotFoundException(id);
    assertOwner(course.tutorId, user);
    return course;
  }

  /** Best effort: the curriculum is already saved, so a storage failure is only logged. */
  private async deleteLessonVideos(courseId: string, removed: RemovedLesson[]) {
    const paths = removed.flatMap((lesson) =>
      lesson.storagePath ? [lesson.storagePath] : [],
    );
    if (!paths.length) return;
    const cleanup = await Promise.allSettled(
      paths.map((path) => this.storage.delete(path)),
    );
    if (cleanup.some((result) => result.status === 'rejected'))
      this.logger.warn(`media.cleanup.incomplete courseId=${courseId}`);
  }

  private async notifyAdminsOfCourseReview(
    courseId: string,
    tutorId: string,
    submittedAt: Date | undefined,
    title: string,
  ) {
    const adminIds = await this.notifications.activeAdminIds();
    const submission = submittedAt?.toISOString() || 'pending';
    await this.notifications.createManyNotifications(
      adminIds.map((recipientId) => ({
        recipientId,
        actorId: tutorId,
        type: NotificationType.COURSE_REVIEW_PENDING,
        title,
        entityType: 'course' as const,
        entityId: courseId,
        dedupeKey: `course-review-pending:${courseId}:${submission}`,
      })),
    );
  }

  async learningCourse(id: string, user: AuthUser) {
    const course = await this.courses
      .findById(id)
      .populate('tagIds', 'name slug');
    if (!course) throw new CourseNotFoundException(id);
    // Enrolled learners keep access while a course is hidden or in re-review; only accessRevoked ends it.
    if (!(await this.courseEnrolments.hasCourseAccess(course, user)))
      throw course.status === 'published'
        ? new CourseAccessDeniedException(id)
        : new CourseNotFoundException(id);
    const preview =
      user.role === 'tutor' && course.tutorId.toString() === user.id;
    // The storage key stays on the server; clients ask /video-url for a signed link.
    const data = course.toObject();
    return {
      course: {
        ...data,
        modules: data.modules.map((module) => ({
          ...module,
          lessons: module.lessons.map(({ storagePath, ...lesson }) => ({
            ...lesson,
            hasVideo: Boolean(storagePath),
          })),
        })),
      },
      preview,
    };
  }
}
