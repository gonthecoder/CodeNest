import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AuthUser, assertOwner } from '../../common';
import {
  CourseNotFoundException,
  LessonNotFoundException,
} from '../../common/exceptions';
import { ObjectStorageService } from '../../storage/object-storage.service';
import {
  CompleteUploadDto,
  PartNumbersDto,
  UploadDto,
} from '../dto/upload.dto';
import { Course } from '../schemas/course.schema';
import { EnrolmentService } from './enrolment.service';

@Injectable()
export class CourseUploadService {
  private readonly logger = new Logger('LearningService');
  constructor(
    @InjectModel(Course.name) private readonly courses: Model<Course>,
    private readonly storage: ObjectStorageService,
    private readonly courseEnrolments: EnrolmentService,
  ) {}

  private async ownedLesson(
    courseId: string,
    lessonId: string,
    user: AuthUser,
  ) {
    const course = await this.courses.findById(courseId);
    if (!course) throw new CourseNotFoundException(courseId);
    assertOwner(course.tutorId, user);
    const lesson = course.modules
      .flatMap((module) => module.lessons)
      .find((item) => item._id?.toString() === lessonId);
    if (!lesson) throw new LessonNotFoundException(lessonId);
    return { course, lesson };
  }

  async createUpload(
    courseId: string,
    lessonId: string,
    user: AuthUser,
    dto: UploadDto,
  ) {
    await this.ownedLesson(courseId, lessonId, user);
    const extension = dto.contentType === 'video/mp4' ? 'mp4' : 'webm';
    const objectPath = `courses/${courseId}/lessons/${lessonId}/${Date.now()}-${randomSafeName(dto.fileName)}.${extension}`;
    return this.storage.createVideoUpload({
      ownerId: user.id,
      courseId,
      lessonId,
      objectPath,
      contentType: dto.contentType,
      sizeBytes: dto.sizeBytes,
    });
  }

  async uploadPartUrls(
    courseId: string,
    lessonId: string,
    uploadId: string,
    user: AuthUser,
    dto: PartNumbersDto,
  ) {
    await this.ownedLesson(courseId, lessonId, user);
    if (
      !dto.partNumbers.length ||
      new Set(dto.partNumbers).size !== dto.partNumbers.length
    )
      throw new BadRequestException(
        'Choose one or more distinct upload parts.',
      );
    return this.storage.signedPartUrls(
      uploadId,
      user.id,
      courseId,
      lessonId,
      dto.partNumbers,
    );
  }

  async completeUpload(
    courseId: string,
    lessonId: string,
    uploadId: string,
    user: AuthUser,
    dto: CompleteUploadDto,
  ) {
    const { course, lesson } = await this.ownedLesson(courseId, lessonId, user);
    if (
      !dto.parts.length ||
      new Set(dto.parts.map((part) => part.partNumber)).size !==
        dto.parts.length
    )
      throw new BadRequestException('Every uploaded part must be listed once.');
    const completed = await this.storage.completeVideoUpload(
      uploadId,
      user.id,
      courseId,
      lessonId,
      dto.parts,
    );
    const previousPath = lesson.storagePath;
    lesson.storagePath = completed.objectPath;
    try {
      await course.save();
    } catch (error) {
      lesson.storagePath = previousPath;
      await this.storage
        .delete(completed.objectPath)
        .catch(() =>
          this.logger.warn(
            `media.cleanup.incomplete courseId=${courseId} objectPath=${completed.objectPath}`,
          ),
        );
      throw error;
    }
    if (previousPath && previousPath !== completed.objectPath)
      this.storage
        .delete(previousPath)
        .catch(() =>
          this.logger.warn(
            `media.cleanup.incomplete courseId=${courseId} objectPath=${previousPath}`,
          ),
        );
    return {
      message: 'Video upload completed.',
      objectPath: completed.objectPath,
    };
  }

  async abortUpload(
    courseId: string,
    lessonId: string,
    uploadId: string,
    user: AuthUser,
  ) {
    await this.ownedLesson(courseId, lessonId, user);
    return this.storage.abortVideoUpload(uploadId, user.id, courseId, lessonId);
  }

  async removeVideo(courseId: string, lessonId: string, user: AuthUser) {
    const { lesson } = await this.ownedLesson(courseId, lessonId, user);
    const previousPath = lesson.storagePath;
    if (!previousPath) return { message: 'Lesson video removed.' };

    // Detach the video before deleting its object, as with avatar removal.
    // Match the stored path so a concurrent replacement is not detached.
    const detached = await this.courses.updateOne(
      {
        _id: courseId,
        modules: {
          $elemMatch: {
            lessons: {
              $elemMatch: { _id: lesson._id, storagePath: previousPath },
            },
          },
        },
      },
      { $set: { 'modules.$[].lessons.$[lesson].storagePath': '' } },
      {
        arrayFilters: [
          { 'lesson._id': lesson._id, 'lesson.storagePath': previousPath },
        ],
      },
    );
    if (!detached.modifiedCount)
      throw new ConflictException(
        'The lesson video changed. Refresh the course and try again.',
      );
    try {
      await this.storage.delete(previousPath);
    } catch (error) {
      // Keep the object reachable for a retry instead of orphaning it in R2.
      // The conditional update must not overwrite a concurrent replacement.
      await this.courses
        .updateOne(
          { _id: courseId },
          {
            $set: { 'modules.$[].lessons.$[lesson].storagePath': previousPath },
          },
          {
            arrayFilters: [
              { 'lesson._id': lesson._id, 'lesson.storagePath': '' },
            ],
          },
        )
        .catch(() =>
          this.logger.warn(
            `media.cleanup.rollback_failed kind=video courseId=${courseId} lessonId=${lessonId}`,
          ),
        );
      throw error;
    }
    return { message: 'Lesson video removed.' };
  }

  async videoUrl(courseId: string, lessonId: string, user: AuthUser) {
    const course = await this.courses.findById(courseId);
    if (!course || !(await this.courseEnrolments.hasCourseAccess(course, user)))
      throw new LessonNotFoundException(lessonId);
    const lesson = course.modules
      .flatMap((module) => module.lessons)
      .find((item) => item._id?.toString() === lessonId);
    if (!lesson?.storagePath)
      throw new NotFoundException('This lesson has no uploaded video yet.');
    const signed = await this.storage.signedGet(lesson.storagePath);
    return { videoUrl: signed.url, expiresAt: signed.expiresAt };
  }
}

const randomSafeName = (fileName: string) =>
  fileName.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 48) || 'lesson';
