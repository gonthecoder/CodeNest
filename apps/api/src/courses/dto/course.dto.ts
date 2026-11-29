import { Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { DIFFICULTIES, Level } from '../../common/types/domain.types';

export class LessonDto {
  @IsOptional() @IsMongoId() _id?: string;
  @IsString() @Length(1, 160) title!: string;
  @IsOptional() @IsString() @Length(0, 2000) description?: string;
  @IsOptional() @IsString() @Length(0, 30_000) transcript?: string;
  @IsOptional() @IsInt() @Min(0) @Max(24 * 60 * 60) durationSeconds?: number;
}

export class CourseModuleDto {
  @IsOptional() @IsMongoId() _id?: string;
  @IsString() @Length(1, 160) title!: string;
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LessonDto)
  lessons!: LessonDto[];
}

export class CourseDto {
  @IsString() @Length(3, 160) title!: string;
  @IsString() @Length(10, 500) summary!: string;
  @IsString() @Length(20, 10000) description!: string;
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsMongoId({ each: true })
  tagIds!: string[];
  @IsIn(DIFFICULTIES) difficulty!: Level;
  @IsInt() @Min(0) @Max(250_000_000) priceVnd!: number;
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CourseModuleDto)
  modules?: CourseModuleDto[];
}
