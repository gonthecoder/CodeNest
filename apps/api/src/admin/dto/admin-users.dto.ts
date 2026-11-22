import { IsIn } from 'class-validator';

export class TutorDecisionDto {
  @IsIn(['approved', 'rejected']) decision!: 'approved' | 'rejected';
}

export class UpdateUserStatusDto {
  @IsIn(['deactivate', 'reactivate']) action!: 'deactivate' | 'reactivate';
}
