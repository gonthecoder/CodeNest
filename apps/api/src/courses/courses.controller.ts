import { Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { AuthUser, CurrentUser, JwtAuthGuard } from '../common';
import { LearningService } from './courses.service';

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

@ApiTags('payments')
@Controller('payments')
export class PaymentController {
  constructor(private readonly learning: LearningService) {}
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('checkout/:sessionId/status')
  status(@Param('sessionId') sessionId: string, @CurrentUser() user: AuthUser) {
    return this.learning.paymentStatus(sessionId, user);
  }
  @Post('stripe/webhook') webhook(
    @Req() request: Request & { rawBody?: Buffer },
  ) {
    return this.learning.fulfilStripeWebhook(
      request.rawBody,
      request.headers['stripe-signature'] as string | undefined,
    );
  }
}
