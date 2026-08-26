import { Module } from "@nestjs/common";
import { EmailModule } from "../email/email.module";
import { StorageModule } from "../storage/storage.module";
import { HealthController } from "./health.controller";

@Module({
  imports: [StorageModule, EmailModule],
  controllers: [HealthController],
})
export class HealthModule {}
