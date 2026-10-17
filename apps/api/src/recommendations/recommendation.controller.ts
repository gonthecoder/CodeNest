import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser, JwtAuthGuard } from '../common';
import { RecommendationService } from './recommendation.service';
@ApiTags('recommendations')
@Controller('recommendations')
export class RecommendationController {
  constructor(private readonly recommendations: RecommendationService) {}
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Get() list(
    @CurrentUser() user: AuthUser,
  ) {
    return this.recommendations.forUser(user, false);
  }
}
