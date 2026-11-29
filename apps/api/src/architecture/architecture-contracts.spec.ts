import { getMetadataStorage } from 'class-validator';
import { Schema } from 'mongoose';
import 'reflect-metadata';
import { AdminController } from '../admin/admin.controller';
import { ListAdminCoursesQueryDto } from '../admin/dto/admin-courses-query.dto';
import { CourseModerationDto } from '../admin/dto/admin-courses.dto';
import { ModerationDto } from '../admin/dto/admin-moderation.dto';
import { TagDto, UpdateTagDto } from '../admin/dto/admin-tags.dto';
import { ListUsersQueryDto } from '../admin/dto/admin-users-query.dto';
import {
  TutorDecisionDto,
  UpdateUserStatusDto,
} from '../admin/dto/admin-users.dto';
import { AssessmentController } from '../assessment/controllers/assessment.controller';
import { AttemptAnswerDto, AttemptDto } from '../assessment/dto/attempt.dto';
import {
  QuestionCreateDto,
  QuestionEditDto,
} from '../assessment/dto/question.dto';
import { QuizDto } from '../assessment/dto/quiz.dto';
import { QuestionBankItemSchema } from '../assessment/schemas/question-bank-item.schema';
import { QuizAttemptSchema } from '../assessment/schemas/quiz-attempt.schema';
import { QuizSchema } from '../assessment/schemas/quiz.schema';
import { AvatarController } from '../auth/avatar.controller';
import { AuthController } from '../auth/controllers/auth.controller';
import { ProfileController } from '../auth/controllers/profile.controller';
import { TutorProfileController } from '../auth/controllers/tutor-profile.controller';
import { UserProfileController } from '../auth/controllers/user-profile.controller';
import {
  EmailDto,
  GoogleStartDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
  VerifyEmailDto,
} from '../auth/dto/authentication.dto';
import { AvatarConfirmDto, AvatarUploadDto } from '../auth/dto/avatar.dto';
import { ProfileDto } from '../auth/dto/profile.dto';
import { RefreshSessionSchema } from '../auth/schemas/refresh-session.schema';
import { UserSchema } from '../auth/schemas/user.schema';
import { CommunityController } from '../community/controllers/community.controller';
import { ListQuery } from '../community/dto/community-query.dto';
import {
  AnswerDto,
  CommentDto,
  QuestionDto,
  ReportDto,
  VoteDto,
} from '../community/dto/community.dto';
import { AnswerSchema } from '../community/schemas/answer.schema';
import { CommentSchema } from '../community/schemas/comment.schema';
import { QuestionSchema } from '../community/schemas/question.schema';
import { ReportSchema } from '../community/schemas/report.schema';
import { VoteSchema } from '../community/schemas/vote.schema';
import { EnrolmentController } from '../courses/controllers/enrolment.controller';
import { LearningProgressController } from '../courses/controllers/learning-progress.controller';
import { LearningController } from '../courses/controllers/learning.controller';
import { MyLearningProgressController } from '../courses/controllers/my-learning-progress.controller';
import { PaymentController } from '../courses/controllers/payment.controller';
import { StudentReviewsController } from '../courses/controllers/student-reviews.controller';
import { TutorAnalyticsController } from '../courses/controllers/tutor-analytics.controller';
import {
  ListStudentReviewsQueryDto,
} from '../courses/dto/student-review-query.dto';
import {
  CreateStudentReviewDto,
  UpdateStudentReviewDto,
} from '../courses/dto/student-review.dto';
import { CourseStudentReviewSchema } from '../courses/schemas/course-student-review.schema';
import { ListCoursesQueryDto } from '../courses/dto/course-query.dto';
import {
  CourseDto,
  CourseModuleDto,
  LessonDto,
} from '../courses/dto/course.dto';
import {
  CurrentLessonDto,
  LessonCompletionDto,
  ProgressDto,
} from '../courses/dto/progress.dto';
import {
  CompleteUploadDto,
  CompletedPartDto,
  PartNumbersDto,
  UploadDto,
} from '../courses/dto/upload.dto';
import { CourseProgressSchema } from '../courses/schemas/course-progress.schema';
import {
  CourseModuleSchema,
  CourseSchema,
  LessonSchema,
} from '../courses/schemas/course.schema';
import { EnrolmentSchema } from '../courses/schemas/enrolment.schema';
import { LessonProgressSchema } from '../courses/schemas/lesson-progress.schema';
import { PaymentSchema } from '../courses/schemas/payment.schema';
import { TagSchema } from '../database/schemas/tag.schema';
import { HealthController } from '../health/health.controller';
import { NotificationQueryDto } from '../notifications/dto/notification-query.dto';
import { NotificationsController } from '../notifications/notifications.controller';
import { NotificationSchema } from '../notifications/schemas/notification.schema';
import { RecommendationController } from '../recommendations/recommendation.controller';
import { LearningChatController } from '../learning-roadmap/controllers/learning-chat.controller';
import { LearningRoadmapController } from '../learning-roadmap/controllers/learning-roadmap.controller';
import { LearningRoadmapSchema } from '../learning-roadmap/schemas/learning-roadmap.schema';
import { LearningMessageSchema } from '../learning-roadmap/schemas/learning-message.schema';
import {
  LearningMessagesQueryDto,
} from '../learning-roadmap/dto/learning-assistant-query.dto';
import {
  AssistantRevisionDto,
  SendLearningMessageDto,
} from '../learning-roadmap/dto/learning-assistant.dto';
import { CourseKnowledgeSchema } from '../learning-roadmap/schemas/course-knowledge.schema';
import { LearningSourcesController } from '../learning-roadmap/controllers/learning-sources.controller';
import { LearningSourcesDto } from '../learning-roadmap/dto/learning-sources.dto';
import { LearningContextController } from '../learning-roadmap/controllers/learning-context.controller';
import { MediaUploadSchema } from '../storage/schemas/media-upload.schema';

function contractValue(value: unknown): unknown {
  if (typeof value === 'function')
    return `[Function ${value.name || value.toString().replace(/\s+/g, ' ')}]`;
  if (value instanceof RegExp) return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(contractValue);
  if (value instanceof Schema) return schemaContract(value);
  if (value && typeof value === 'object') {
    if (Object.getPrototypeOf(value) !== Object.prototype)
      return `[${value.constructor.name}]`;
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [
          key.replace(
            /^[a-f\d]+(__customRouteArgs__:\d+)$/i,
            '[custom-param]$1',
          ),
          contractValue(item),
        ]),
    );
  }
  return value;
}

function schemaContract(schema: Schema): unknown {
  return {
    options: contractValue(schema.options),
    indexes: contractValue(schema.indexes()),
    paths: Object.fromEntries(
      Object.entries(schema.paths).map(([name, item]) => [
        name,
        {
          instance: item.instance,
          options: contractValue({ ...item.options }),
          nested:
            'schema' in item && item.schema instanceof Schema
              ? schemaContract(item.schema)
              : undefined,
          validators: item.validators.map((validator) => ({
            type: validator.type,
            message: contractValue(validator.message),
            value:
              'enumValues' in validator
                ? contractValue(validator.enumValues)
                : undefined,
          })),
        },
      ]),
    ),
  };
}

function metadata(target: object, key?: string) {
  const keys: (string | symbol)[] =
    key === undefined
      ? Reflect.getMetadataKeys(target)
      : Reflect.getMetadataKeys(target, key);
  return Object.fromEntries(
    keys
      .filter((item) => key !== undefined || item !== 'design:paramtypes')
      .map((item) => [
        String(item),
        contractValue(
          key === undefined
            ? Reflect.getMetadata(item, target)
            : Reflect.getMetadata(item, target, key),
        ),
      ])
      .sort(([a], [b]) => String(a).localeCompare(String(b))),
  );
}

describe('Architecture contracts captured before file movement', () => {
  it.each([
    AdminController,
    AssessmentController,
    AuthController,
    ProfileController,
    TutorProfileController,
    UserProfileController,
    AvatarController,
    CommunityController,
    LearningController,
    LearningProgressController,
    MyLearningProgressController,
    EnrolmentController,
    PaymentController,
    StudentReviewsController,
    TutorAnalyticsController,
    HealthController,
    NotificationsController,
    RecommendationController,
    LearningContextController,
    LearningSourcesController,
    LearningChatController,
    LearningRoadmapController,
  ])(
    'preserves %p route, validation, authorization and Swagger metadata',
    (controller) => {
      const handlers = Object.getOwnPropertyNames(controller.prototype).filter(
        (name) => name !== 'constructor',
      );
      expect({
        name: controller.name,
        controller: metadata(controller),
        handlers: handlers.map((name) => ({
          name,
          handler: metadata(Reflect.get(controller.prototype, name) as object),
          parameters: metadata(controller, name),
        })),
      }).toMatchSnapshot(controller.name);
    },
  );

  it('preserves all schema paths, nested ids, options, validators and declared indexes', () => {
    const contracts = Object.fromEntries(
      Object.entries({
        UserSchema,
        RefreshSessionSchema,
        TagSchema,
        QuestionSchema,
        AnswerSchema,
        CommentSchema,
        VoteSchema,
        ReportSchema,
        LessonSchema,
        CourseModuleSchema,
        CourseSchema,
        CourseStudentReviewSchema,
        EnrolmentSchema,
        PaymentSchema,
        MediaUploadSchema,
        LessonProgressSchema,
        CourseProgressSchema,
        QuestionBankItemSchema,
        QuizSchema,
        QuizAttemptSchema,
        NotificationSchema,
        CourseKnowledgeSchema,
        LearningRoadmapSchema,
        LearningMessageSchema,
      })
        .filter(([, value]) => value instanceof Schema)
        .map(([name, value]) => [name, schemaContract(value as Schema)]),
    );
    expect(Object.keys(contracts)).toHaveLength(24);
    expect(contracts).toMatchSnapshot();
  });

  it('preserves every DTO validation constraint and default', () => {
    const contracts = [
      LessonDto,
      CourseModuleDto,
      CourseDto,
      CreateStudentReviewDto,
      UpdateStudentReviewDto,
      ListStudentReviewsQueryDto,
      ProgressDto,
      ListCoursesQueryDto,
      UploadDto,
      PartNumbersDto,
      CompletedPartDto,
      CompleteUploadDto,
      CurrentLessonDto,
      LessonCompletionDto,
      RegisterDto,
      LoginDto,
      EmailDto,
      VerifyEmailDto,
      ResetPasswordDto,
      GoogleStartDto,
      ProfileDto,
      LearningSourcesDto,
      AssistantRevisionDto,
      SendLearningMessageDto,
      LearningMessagesQueryDto,
      AvatarUploadDto,
      AvatarConfirmDto,
      QuestionDto,
      AnswerDto,
      CommentDto,
      VoteDto,
      ReportDto,
      ListQuery,
      QuestionCreateDto,
      QuestionEditDto,
      QuizDto,
      AttemptAnswerDto,
      AttemptDto,
      TutorDecisionDto,
      TagDto,
      UpdateTagDto,
      ModerationDto,
      ListUsersQueryDto,
      UpdateUserStatusDto,
      ListAdminCoursesQueryDto,
      CourseModerationDto,
      NotificationQueryDto,
    ]
      .filter((value) => typeof value === 'function')
      .flatMap((target) => {
        const validations = getMetadataStorage().getTargetValidationMetadatas(
          target,
          '',
          false,
          false,
        );
        if (!validations.length) return [];
        return [
          {
            name: target.name,
            defaults: contractValue({ ...new (target as new () => object)() }),
            validations: validations.map((item) => ({
              name: item.name,
              type: item.type,
              property: item.propertyName,
              each: item.each,
              constraints: contractValue(item.constraints),
            })),
          },
        ];
      });
    contracts.sort((a, b) => a.name.localeCompare(b.name));
    expect(contracts).toHaveLength(47);
    expect(contracts).toMatchSnapshot();
  });
});
