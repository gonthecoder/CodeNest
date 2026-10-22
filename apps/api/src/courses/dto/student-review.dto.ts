import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

export class CreateStudentReviewDto {
  @IsInt() @Min(1) @Max(5) rating!: number;

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(2000)
  @Matches(/^(?:$|[\s\S]{10,})$/u, {
    message: 'Comment must be empty or at least 10 characters.',
  })
  comment?: string;
}

export class UpdateStudentReviewDto {
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(5)
  rating?: number;

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(2000)
  @Matches(/^(?:$|[\s\S]{10,})$/u, {
    message: 'Comment must be empty or at least 10 characters.',
  })
  comment?: string;
}

export class ListStudentReviewsQueryDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(1_000_000) page = 1;
  @Type(() => Number) @IsInt() @Min(1) @Max(50) limit = 10;
  @IsIn(['newest', 'highest', 'lowest']) sort: 'newest' | 'highest' | 'lowest' =
    'newest';
}
