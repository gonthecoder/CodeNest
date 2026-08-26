import {
  Controller,
  Get,
  ServiceUnavailableException,
} from "@nestjs/common";
import { InjectConnection } from "@nestjs/mongoose";
import { SkipThrottle } from "@nestjs/throttler";
import { Connection } from "mongoose";
import { googleAuthConfigured } from "../config";
import { EmailService } from "../email/email.service";
import { ObjectStorageService } from "../storage/object-storage.service";

@SkipThrottle()
@Controller()
export class HealthController {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    private readonly storage: ObjectStorageService,
    private readonly email: EmailService,
  ) {}

  @Get("health")
  health() {
    return { status: "ok" };
  }

  @Get("ready")
  ready() {
    if (this.connection.readyState !== 1)
      throw new ServiceUnavailableException("MongoDB is not ready.");
    return {
      status: "ready",
      database: true,
      integrations: {
        smtp: this.email.configured,
        google: googleAuthConfigured(),
        stripe: Boolean(
          process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET,
        ),
        r2: this.storage.configured,
        gemini: Boolean(process.env.GEMINI_API_KEY),
      },
    };
  }
}
