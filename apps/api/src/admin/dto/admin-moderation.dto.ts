import { IsIn } from 'class-validator';

export class ModerationDto {
  @IsIn(['dismissed', 'hidden']) action!: 'dismissed' | 'hidden';
}
