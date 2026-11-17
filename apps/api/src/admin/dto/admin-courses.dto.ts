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
import {
  MODERATION_ACTIONS,
  type ModerationAction,
} from '../../courses/domain/course-lifecycle';
import {
  COURSE_STATUSES,
  type CourseStatus,
} from '../../courses/types/course-status';

export class ListAdminCoursesQueryDto {
  @IsOptional()
  @IsIn(COURSE_STATUSES)
  status?: CourseStatus;
  @IsOptional() @IsString() @Length(1, 160) q?: string;
  @IsOptional() @IsMongoId() courseId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit?: number;
}

export class CourseModerationDto {
  @IsIn(MODERATION_ACTIONS)
  action!: ModerationAction;
  @IsOptional() @IsString() @Length(3, 500) note?: string;
  // Only meaningful with 'hide': also ends access for already enrolled learners.
  @IsOptional() @IsBoolean() revokeAccess?: boolean;
}

export class UpdateCoursePlatformFeeDto {
  @IsInt() @Min(5) @Max(10) platformFeePercent!: number;
}
