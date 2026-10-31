import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  AuthUser,
  CurrentUser,
  JwtAuthGuard,
  Roles,
  RolesGuard,
} from '../../common';
import { TutorAnalyticsService } from '../services/tutor-analytics.service';

@ApiTags('tutor-analytics')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('tutor')
@Controller('tutor/analytics')
export class TutorAnalyticsController {
  constructor(private readonly analytics: TutorAnalyticsService) {}

  @Get()
  overview(@CurrentUser() user: AuthUser) {
    return this.analytics.overview(user);
  }
}
