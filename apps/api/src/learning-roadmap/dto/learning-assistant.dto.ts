import { Transform } from 'class-transformer';
import {
  IsInt,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class AssistantRevisionDto {
  @ApiProperty({
    minimum: 0,
    description: 'The revision returned by the latest chat/roadmap response.',
  })
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  expectedRevision!: number;
}

export class SendLearningMessageDto extends AssistantRevisionDto {
  @ApiProperty({
    maxLength: 2000,
    example: 'Which skills should I focus on based on my assessment?',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  content!: string;
}
