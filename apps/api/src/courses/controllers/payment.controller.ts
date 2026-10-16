import { Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { AuthUser, CurrentUser, JwtAuthGuard } from '../../common';
import { CoursePaymentService } from '../services/course-payment.service';

@ApiTags('payments')
@Controller('payments')
export class PaymentController {
  constructor(private readonly payments: CoursePaymentService) {}
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('checkout/:sessionId/status')
  status(@Param('sessionId') sessionId: string, @CurrentUser() user: AuthUser) {
    return this.payments.paymentStatus(sessionId, user);
  }
  @Post('stripe/webhook') webhook(
    @Req() request: Request & { rawBody?: Buffer },
  ) {
    return this.payments.fulfilStripeWebhook(
      request.rawBody,
      request.headers['stripe-signature'] as string | undefined,
    );
  }
}
