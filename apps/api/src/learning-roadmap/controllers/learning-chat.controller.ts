import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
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
import { LearningMessagesQueryDto } from '../dto/learning-assistant-query.dto';
import {
  AssistantRevisionDto,
  SendLearningMessageDto,
} from '../dto/learning-assistant.dto';
import { LearningAssistantService } from '../services/learning-assistant.service';

@ApiTags('learning-chat')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('me/learning-chat')
export class LearningChatController {
  constructor(private readonly assistant: LearningAssistantService) {}

  @Get() get(@CurrentUser() user: AuthUser) {
    return this.assistant.get(user);
  }
  @Get('messages') history(
    @CurrentUser() user: AuthUser,
    @Query() query: LearningMessagesQueryDto,
  ) {
    return this.assistant.history(user, query);
  }
  @Post('messages')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  send(@CurrentUser() user: AuthUser, @Body() dto: SendLearningMessageDto) {
    return this.assistant.send(user, dto);
  }
  @Delete() clear(
    @CurrentUser() user: AuthUser,
    @Body() dto: AssistantRevisionDto,
  ) {
    return this.assistant.clearChat(user, dto.expectedRevision);
  }
  @Post('goals/:id/confirm')
  @HttpCode(200)
  confirmGoal(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseMongoIdPipe) id: string,
    @Body() dto: AssistantRevisionDto,
  ) {
    return this.assistant.confirmGoal(user, dto.expectedRevision, id);
  }
  @Delete('goals/:id')
  discardGoal(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseMongoIdPipe) id: string,
    @Body() dto: AssistantRevisionDto,
  ) {
    return this.assistant.discard(
      user,
      dto.expectedRevision,
      'pendingGoal',
      id,
    );
  }
}
