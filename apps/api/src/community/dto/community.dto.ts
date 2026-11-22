import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsMongoId,
  IsString,
  Length,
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
