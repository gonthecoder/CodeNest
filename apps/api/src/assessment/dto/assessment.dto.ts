import { Transform, TransformFnParams, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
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
  MinLength,
  ValidateNested,
} from 'class-validator';
import { DIFFICULTIES, Level } from '../../common/types/domain.types';

const trimText = ({ value }: TransformFnParams): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class QuestionEditDto {
  @Transform(trimText) @IsString() @Length(4, 300) learningOutcome!: string;
  @IsIn(DIFFICULTIES) difficulty!: Level;
  @Transform(trimText) @IsString() @Length(8, 1200) stem!: string;
  @IsArray()
  @ArrayMinSize(4)
  @ArrayMaxSize(4)
  @ArrayUnique()
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(300, { each: true })
  options!: string[];
  @IsInt() @Min(0) @Max(3) answerIndex!: number;
  @Transform(trimText) @IsString() @Length(4, 1600) explanation!: string;
}

export class QuestionCreateDto extends QuestionEditDto {
  @IsMongoId() tagId!: string;
}

export class QuizDto {
  @IsString() @Length(3, 140) title!: string;
  @IsOptional() @IsMongoId() courseId?: string;
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsMongoId({ each: true })
  tagIds!: string[];
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsMongoId({ each: true })
  questionIds!: string[];
}

export class AttemptAnswerDto {
  @IsMongoId() questionId!: string;
  @IsInt() @Min(0) @Max(3) answerIndex!: number;
}

export class AttemptDto {
  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => AttemptAnswerDto)
  answers!: AttemptAnswerDto[];
}
