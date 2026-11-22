import { Type } from 'class-transformer';
import { IsIn, IsInt, Max, Min } from 'class-validator';

export class ListStudentReviewsQueryDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(1_000_000) page = 1;
  @Type(() => Number) @IsInt() @Min(1) @Max(50) limit = 10;
  @IsIn(['newest', 'highest', 'lowest']) sort: 'newest' | 'highest' | 'lowest' =
    'newest';
}
