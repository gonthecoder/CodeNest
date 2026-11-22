import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
} from 'class-validator';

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
