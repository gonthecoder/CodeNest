import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsString,
  Length,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class UploadDto {
  @IsString() @Length(1, 120) fileName!: string;
  @IsIn(['video/mp4', 'video/webm']) contentType!: 'video/mp4' | 'video/webm';
  @IsInt() @Min(1) @Max(200 * 1024 * 1024) sizeBytes!: number;
}

export class PartNumbersDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(10_000, { each: true })
  partNumbers!: number[];
}

export class CompletedPartDto {
  @IsInt() @Min(1) @Max(10_000) partNumber!: number;
  @IsString() @Length(1, 200) etag!: string;
}

export class CompleteUploadDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CompletedPartDto)
  parts!: CompletedPartDto[];
}
