import { Type } from 'class-transformer';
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
