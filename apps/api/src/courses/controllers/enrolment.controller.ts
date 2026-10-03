import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser, JwtAuthGuard } from '../../common';
import { LearningService } from '../services/courses.service';



@ApiTags('enrolments')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('enrolments')
export class EnrolmentController {
  constructor(private readonly learning: LearningService) {}
  @Get() list(@CurrentUser() user: AuthUser) {
    return this.learning.listEnrolments(user);
  }
}
