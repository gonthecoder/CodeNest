import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { AuthController, ProfileController } from './auth.controller';
import { AuthService } from './auth.service';

@Module({
  imports: [DatabaseModule],
  controllers: [AuthController, ProfileController],
  providers: [AuthService],
  exports: [AuthService],
})
export class AuthModule {}
