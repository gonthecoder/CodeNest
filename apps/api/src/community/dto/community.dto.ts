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
  MaxLength,
  Min,
} from 'class-validator';

export class QuestionDto {
  @IsString() @Length(8, 180) title!: string;
  @IsString() @Length(12, 12000) body!: string;
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsMongoId({ each: true })
  tagIds!: string[];
}

export class AnswerDto {
  @IsString() @Length(2, 12000) body!: string;
}

export class CommentDto {
  @IsString() @Length(1, 1200) body!: string;
}

export class VoteDto {
  @IsInt() @IsIn([-1, 1]) value!: -1 | 1;
}

export class ReportDto {
  @IsString() @Length(4, 500) reason!: string;
}

export class ListQuery {
  @IsOptional() @IsString() @MaxLength(160) q?: string;
  @IsOptional() @IsMongoId() tag?: string;
  @IsOptional() @IsIn(['newest', 'votes', 'unanswered']) sort?:
    'newest' | 'votes' | 'unanswered';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1000) page?: number;
}

export class QuestionFeedQuery extends ListQuery {
  @IsOptional() @IsString() @Length(1, 256) cursor?: string;
  @IsOptional() @IsString() @Length(1, 256) since?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit?: number;
}
