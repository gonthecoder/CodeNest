import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, PipelineStage, Types } from 'mongoose';
import { AuthUser } from '../../common';
import {
  CourseAccessDeniedException,
  CourseNotFoundException,
} from '../../common/exceptions';
import { ObjectStorageService } from '../../storage/object-storage.service';
import {
  CreateStudentReviewDto,
  ListStudentReviewsQueryDto,
  UpdateStudentReviewDto,
} from '../dto/student-review.dto';
import { CourseStudentReview } from '../schemas/course-student-review.schema';
import { Course } from '../schemas/course.schema';
import { LearningProgressService } from './learning-progress.service';

type ReviewRecord = CourseStudentReview & { _id: Types.ObjectId };
type RatingSummary = { averageRating: number | null; reviewCount: number };
type ReviewWithAuthor = ReviewRecord & {
  author: {
    _id: Types.ObjectId;
    displayName: string;
    avatarPath?: string;
    deactivated?: boolean;
  };
};

// Missing users contribute neither public reviews nor aggregate ratings.
const existingAuthors: PipelineStage[] = [
  {
    $lookup: {
      from: 'users',
      localField: 'userId',
      foreignField: '_id',
      as: 'author',
      pipeline: [
        { $project: { displayName: 1, avatarPath: 1, deactivated: 1 } },
      ],
    },
  },
  { $unwind: '$author' },
];

@Injectable()
export class CourseStudentReviewsService {
  constructor(
    @InjectModel(CourseStudentReview.name)
    private readonly reviews: Model<CourseStudentReview>,
    @InjectModel(Course.name) private readonly courses: Model<Course>,
    private readonly progress: LearningProgressService,
    private readonly storage: ObjectStorageService,
  ) {}

  private async publishedCourse(courseId: string) {
    const course = await this.courses
      .findOne({ _id: courseId, status: 'published' })
      .select('tutorId');
    if (!course) throw new CourseNotFoundException(courseId);
    return course;
  }

  private async creationRestriction(
    course: Course & { _id: Types.ObjectId },
    user: AuthUser,
  ) {
    if (course.tutorId.toString() === user.id)
      return 'You cannot review your own course.';
    try {
      const progress = await this.progress.getCourseProgress(
        course._id.toString(),
        user,
      );
      return progress.status === 'NOT_STARTED'
        ? 'Start learning this course before sharing a review.'
        : null;
    } catch (error) {
      if (error instanceof CourseAccessDeniedException)
        return 'Enrol and start learning this course before sharing a review.';
      throw error;
    }
  }

  private ownReview(review: ReviewRecord) {
    return {
      id: review._id.toString(),
      rating: review.rating,
      comment: review.comment,
      createdAt: review.createdAt,
      updatedAt: review.updatedAt,
    };
  }

  private summary(value?: RatingSummary): RatingSummary {
    return {
      averageRating:
        value?.averageRating == null
          ? null
          : Math.round(value.averageRating * 10) / 10,
      reviewCount: value?.reviewCount || 0,
    };
  }

  async summaries(courseIds: string[]) {
    const summaries = new Map(courseIds.map((id) => [id, this.summary()]));
    if (!courseIds.length) return summaries;
    const groups = await this.reviews.aggregate<
      RatingSummary & { _id: Types.ObjectId }
    >([
      {
        $match: {
          courseId: { $in: courseIds.map((id) => new Types.ObjectId(id)) },
        },
      },
      ...existingAuthors,
      {
        $group: {
          _id: '$courseId',
          averageRating: { $avg: '$rating' },
          reviewCount: { $sum: 1 },
        },
      },
    ]);
    for (const group of groups)
      summaries.set(group._id.toString(), this.summary(group));
    return summaries;
  }

  async list(courseId: string, query: ListStudentReviewsQueryDto) {
    await this.publishedCourse(courseId);
    const { page, limit, sort } = query;
    const order: Record<string, 1 | -1> = {
      ...(sort === 'highest'
        ? { rating: -1 as const }
        : sort === 'lowest'
          ? { rating: 1 as const }
          : {}),
      createdAt: -1,
      _id: -1,
    };
    const [result] = await this.reviews.aggregate<{
      items: ReviewWithAuthor[];
      summary: RatingSummary[];
    }>([
      { $match: { courseId: new Types.ObjectId(courseId) } },
      { $sort: order },
      ...existingAuthors,
      {
        $facet: {
          items: [{ $skip: (page - 1) * limit }, { $limit: limit }],
          summary: [
            {
              $group: {
                _id: null,
                averageRating: { $avg: '$rating' },
                reviewCount: { $sum: 1 },
              },
            },
          ],
        },
      },
    ]);
    const summary = this.summary(result?.summary[0]);
    const items = await Promise.all(
      (result?.items || []).map(async (review) => {
        const author = review.author;
        let avatarUrl: string | undefined;
        if (!author.deactivated && author.avatarPath)
          avatarUrl = await this.storage
            .signedGet(author.avatarPath, 60 * 60)
            .then((signed) => signed.url)
            .catch(() => undefined);
        return {
          ...this.ownReview(review),
          author: author.deactivated
            ? { displayName: 'CodeNest learner' }
            : {
                id: author._id.toString(),
                displayName: author.displayName,
                ...(avatarUrl ? { avatarUrl } : {}),
              },
        };
      }),
    );
    return {
      items,
      ...summary,
      page,
      limit,
      total: summary.reviewCount,
      pageCount: Math.max(1, Math.ceil(summary.reviewCount / limit)),
    };
  }

  async mine(courseId: string, user: AuthUser) {
    const course = await this.publishedCourse(courseId);
    const review = await this.reviews.findOne({ courseId, userId: user.id });
    const reason = review ? null : await this.creationRestriction(course, user);
    return {
      review: review ? this.ownReview(review) : null,
      eligible: reason === null,
      reason,
    };
  }

  async create(courseId: string, user: AuthUser, dto: CreateStudentReviewDto) {
    const course = await this.publishedCourse(courseId);
    const reason = await this.creationRestriction(course, user);
    if (reason) throw new ForbiddenException(reason);
    try {
      const review = await this.reviews.create({
        courseId,
        userId: user.id,
        rating: dto.rating,
        comment: dto.comment || '',
      });
      return this.ownReview(review);
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 11000
      )
        throw new ConflictException(
          'You already reviewed this course. Edit your existing review instead.',
        );
      throw error;
    }
  }

  async update(courseId: string, user: AuthUser, dto: UpdateStudentReviewDto) {
    await this.publishedCourse(courseId);
    if (dto.rating === undefined && dto.comment === undefined)
      throw new BadRequestException('Provide a rating or comment to update.');
    const review = await this.reviews.findOneAndUpdate(
      { courseId, userId: user.id },
      {
        $set: {
          ...(dto.rating !== undefined ? { rating: dto.rating } : {}),
          ...(dto.comment !== undefined ? { comment: dto.comment } : {}),
        },
      },
      { new: true, runValidators: true },
    );
    if (!review) throw new NotFoundException('Your review was not found.');
    return this.ownReview(review);
  }

  async remove(courseId: string, user: AuthUser) {
    const result = await this.reviews.deleteOne({ courseId, userId: user.id });
    if (!result.deletedCount)
      throw new NotFoundException('Your review was not found.');
    return { message: 'Your review was deleted.' };
  }
}
