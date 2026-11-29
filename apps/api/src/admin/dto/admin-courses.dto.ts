import {
  IsBoolean,
  IsIn,
  IsInt,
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
