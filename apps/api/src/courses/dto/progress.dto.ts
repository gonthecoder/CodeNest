import { IsBoolean, IsInt, IsMongoId, Min } from 'class-validator';

export class ProgressDto {
  @IsInt() @Min(0) watchedSeconds!: number;
}

export class CurrentLessonDto {
  @IsMongoId() lessonId!: string;
}

export class LessonCompletionDto {
  @IsBoolean() completed!: boolean;
}
