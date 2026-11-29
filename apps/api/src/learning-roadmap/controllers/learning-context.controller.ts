import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser, JwtAuthGuard } from '../../common';
import { LearningContextService } from '../services/learning-context.service';

@ApiTags('learning-roadmap')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('me/learning-context')
export class LearningContextController {
  constructor(private readonly context: LearningContextService) {}

  @Get()
  get(@CurrentUser() user: AuthUser) {
    return this.context.forUser(user);
  }
}
