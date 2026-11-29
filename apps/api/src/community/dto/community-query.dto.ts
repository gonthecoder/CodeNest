import { Type } from 'class-transformer';
import {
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
