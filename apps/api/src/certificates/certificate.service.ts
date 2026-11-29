import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
import { randomBytes } from 'node:crypto';
import { User } from '../auth/schemas/user.schema';
import { CourseProgress } from '../courses/schemas/course-progress.schema';
import { Course } from '../courses/schemas/course.schema';
import { Enrolment } from '../courses/schemas/enrolment.schema';
import { LessonProgress } from '../courses/schemas/lesson-progress.schema';
import {
  courseLessonIds,
  summarizeLessonProgress,
} from '../courses/utils/learning-progress';
import { Certificate } from './certificate.schema';

type CertificateRecord = Certificate & { _id: Types.ObjectId };

function certificateDto({
  _id,
  courseId,
  certificateType,
  certificateCode,
  learnerNameSnapshot,
  courseTitleSnapshot,
  issuerSnapshot,
  completionBasis,
  completedAt,
  issuedAt,
  status,
}: CertificateRecord) {
  return {
    id: _id.toString(),
    courseId: courseId.toString(),
    certificateType,
    certificateCode,
    learnerNameSnapshot,
    courseTitleSnapshot,
    issuerSnapshot,
    completionBasis,
    completedAt,
    issuedAt,
    status,
  };
}

@Injectable()
export class CertificateService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(Certificate.name)
    private readonly certificates: Model<Certificate>,
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Course.name) private readonly courses: Model<Course>,
    @InjectModel(Enrolment.name) private readonly enrolments: Model<Enrolment>,
    @InjectModel(LessonProgress.name)
    private readonly lessonProgress: Model<LessonProgress>,
    @InjectModel(CourseProgress.name)
    private readonly courseProgress: Model<CourseProgress>,
  ) {}

  async issueIfEligible(userId: string, courseId: string): Promise<void> {
    const ownerAndCourse = { userId, courseId };
    const key = { ...ownerAndCourse, certificateType: 'COURSE_COMPLETION' };
    if (await this.certificates.exists(key)) return;

    await this.certificates.init();
    await this.connection.transaction(async (session) => {
      if (await this.certificates.exists(key).session(session)) return;
      const course = await this.courses
        .findOne({ _id: courseId, accessRevoked: { $ne: true } })
        .select('title tutorId modules.lessons._id')
        .session(session)
        .lean();
      if (
        !course ||
        !(await this.enrolments.exists(ownerAndCourse).session(session))
      )
        return;

      const lessonIds = courseLessonIds(course);
      if (!lessonIds.length) return;
      const completedEntries = await this.lessonProgress
        .find({ ...ownerAndCourse, completed: true })
        .select('lessonId completed completedAt updatedAt')
        .session(session)
        .lean<(LessonProgress & { updatedAt?: Date })[]>();
      const progress = await this.courseProgress
        .findOne(ownerAndCourse)
        .select('completedAt')
        .session(session)
        .lean();
      const summary = summarizeLessonProgress(
        lessonIds,
        completedEntries,
        progress,
      );
      if (summary.status !== 'COMPLETED') return;

      // Sharing the owner write with learning-data reset makes stale issuance retry against fresh progress.
      const learner = await this.users
        .findOneAndUpdate(
          { _id: userId, deactivated: false, emailVerified: true },
          { $inc: { certificateRevision: 1 } },
          { session, new: true, timestamps: false },
        )
        .select('displayName')
        .lean();
      if (!learner) return;

      const tutor = await this.users
        .findById(course.tutorId)
        .select('displayName')
        .session(session)
        .lean();
      const issuedAt = new Date();
      await this.certificates.create(
        [
          {
            ...key,
            certificateCode: `CN-${randomBytes(16).toString('hex').toUpperCase()}`,
            learnerNameSnapshot: learner.displayName,
            courseTitleSnapshot: course.title,
            issuerSnapshot: { name: 'CodeNest', tutorName: tutor?.displayName },
            completionBasis: {
              version: 1,
              totalLessons: summary.lessonCount,
              completedLessons: summary.completedLessons,
            },
            completedAt: summary.completedAt ?? issuedAt,
            issuedAt,
            status: 'issued',
          },
        ],
        { session },
      );
    });
  }

  async list(userId: string) {
    const issued = await this.findIssued(userId);
    const issuedCourses = new Set(
      issued.map(({ courseId }) => String(courseId)),
    );
    const coursesWithProgress = await this.lessonProgress.distinct('courseId', {
      userId,
      completed: true,
    });
    const candidates = coursesWithProgress
      .map(String)
      .filter((id) => !issuedCourses.has(id));
    for (const id of candidates) await this.issueIfEligible(userId, id);
    return {
      items: (candidates.length ? await this.findIssued(userId) : issued).map(
        certificateDto,
      ),
    };
  }

  async get(userId: string, id: string) {
    const certificate = await this.certificates
      .findOne({ _id: id, userId, status: 'issued' })
      .lean();
    if (!certificate) throw new NotFoundException('Certificate not found.');
    return certificateDto(certificate);
  }

  private findIssued(userId: string) {
    return this.certificates
      .find({ userId, status: 'issued' })
      .sort({ issuedAt: -1, _id: -1 })
      .lean();
  }
}
