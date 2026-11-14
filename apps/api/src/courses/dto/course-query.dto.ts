import { Type } from 'class-transformer';
import {
  IsIn,
  IsMongoId,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { DIFFICULTIES, Level } from '../../common/types/domain.types';
import { PROGRAMMING_LANGUAGE_SLUGS } from '../../database/programming-languages';

export class ListCoursesQueryDto {
  @IsOptional() @IsMongoId() tag?: string;
  @IsOptional() @IsString() @MaxLength(160) q?: string;
  @IsOptional() @IsIn(['free', 'paid']) price?: 'free' | 'paid';
  @IsOptional() @IsIn(DIFFICULTIES) difficulty?: Level;
  @IsOptional() @IsIn(PROGRAMMING_LANGUAGE_SLUGS) language?: string;
  @IsOptional() @Type(() => Number) @IsIn([1, 2, 3, 4]) minRating?: number;
}
