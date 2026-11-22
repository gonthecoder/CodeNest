import { Type } from 'class-transformer';
import { IsInt, IsMongoId, Max, Min, ValidateIf } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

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
