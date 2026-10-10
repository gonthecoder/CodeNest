import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser, JwtAuthGuard } from '../../common';
import { EnrolmentService } from '../services/enrolment.service';

@ApiTags('enrolments')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('enrolments')
export class EnrolmentController {
  constructor(private readonly enrolments: EnrolmentService) {}
  @Get() list(@CurrentUser() user: AuthUser) {
    return this.enrolments.listEnrolments(user);
  }
}
