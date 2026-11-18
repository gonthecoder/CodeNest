import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser, JwtAuthGuard } from '../../common';
import { LearningSourcesDto } from '../dto/learning-sources.dto';
import { LearningSourcesService } from '../services/learning-sources.service';

@ApiTags('learning-roadmap')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('me/learning-sources')
export class LearningSourcesController {
  constructor(private readonly sources: LearningSourcesService) {}

  @Post()
  @HttpCode(200)
  retrieve(@CurrentUser() user: AuthUser, @Body() dto: LearningSourcesDto) {
    return this.sources.forUser(user, dto.query);
  }
}
