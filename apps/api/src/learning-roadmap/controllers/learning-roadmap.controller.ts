import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  AuthUser,
  CurrentUser,
  JwtAuthGuard,
  ParseMongoIdPipe,
} from '../../common';
import { AssistantRevisionDto } from '../dto/learning-assistant.dto';
import { LearningAssistantService } from '../services/learning-assistant.service';

@ApiTags('learning-roadmap')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('me/learning-roadmap')
export class LearningRoadmapController {
  constructor(private readonly assistant: LearningAssistantService) {}
  @Get() get(@CurrentUser() user: AuthUser) {
    return this.assistant.get(user);
  }
  @Post('recommendations')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  recommend(@CurrentUser() user: AuthUser) {
    return this.assistant.recommend(user);
  }
  @Post('proposals')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  propose(@CurrentUser() user: AuthUser, @Body() dto: AssistantRevisionDto) {
    return this.assistant.propose(user, dto.expectedRevision);
  }
  @Post('proposals/:id/accept')
  @HttpCode(200)
  accept(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseMongoIdPipe) id: string,
    @Body() dto: AssistantRevisionDto,
  ) {
    return this.assistant.accept(user, dto.expectedRevision, id);
  }
  @Delete('proposals/:id')
  discard(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseMongoIdPipe) id: string,
    @Body() dto: AssistantRevisionDto,
  ) {
    return this.assistant.discard(user, dto.expectedRevision, 'pending', id);
  }
}
