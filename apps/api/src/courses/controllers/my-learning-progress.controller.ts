import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  AuthUser,
  CurrentUser,
  JwtAuthGuard,
  Roles,
  RolesGuard,
} from '../../common';
import { LearningProgressService } from '../services/learning-progress.service';



@ApiTags('learning-progress')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('student', 'tutor', 'admin')
@Controller('me/learning-progress')
export class MyLearningProgressController {
  constructor(private readonly progress: LearningProgressService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.progress.listMyLearningProgress(user);
  }
}
