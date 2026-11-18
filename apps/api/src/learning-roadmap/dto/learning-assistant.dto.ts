import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsMongoId,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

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

export class LearningMessagesQueryDto {
  @ApiPropertyOptional({ description: 'Opaque message ID from nextCursor.' })
  @ValidateIf((_object, value) => value !== undefined)
  @IsMongoId()
  before?: string;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 50 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit = 20;
}
