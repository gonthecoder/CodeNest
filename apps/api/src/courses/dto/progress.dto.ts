import { IsBoolean, IsInt, IsMongoId, IsOptional, Min } from 'class-validator';

export class ProgressDto {
  @IsInt() @Min(0) watchedSeconds!: number;
  @IsOptional() @IsInt() @Min(1) videoDurationSeconds?: number;
}

export class CurrentLessonDto {
  @IsMongoId() lessonId!: string;
}

export class LessonCompletionDto {
  @IsBoolean() completed!: boolean;
}
