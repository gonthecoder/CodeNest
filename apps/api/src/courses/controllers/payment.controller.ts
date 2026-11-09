import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  Redirect,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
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
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post('checkout/:sessionId/cancel')
  @HttpCode(200)
  cancel(@Param('sessionId') sessionId: string, @CurrentUser() user: AuthUser) {
    return this.payments.cancelCheckout(sessionId, user);
  }
  @Post('sepay/ipn')
  @HttpCode(200)
  ipn(
    @Body() body: unknown,
    @Headers('x-secret-key') secret: string | undefined,
  ) {
    return this.payments.fulfilSePayIpn(body, secret);
  }
  @Get('sepay/return')
  @Redirect()
  checkoutReturn(
    @Query('session_id') sessionId: unknown,
    @Query('outcome') outcome: unknown,
  ) {
    return { url: this.payments.checkoutReturnUrl(sessionId, outcome) };
  }
}
