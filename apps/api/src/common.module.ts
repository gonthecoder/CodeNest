import { Global, Module } from '@nestjs/common';
import { JwtAuthGuard, ParseMongoIdPipe, RolesGuard } from './common';
import { DatabaseModule } from './database/database.module';

@Global()
@Module({
  imports: [DatabaseModule],
  providers: [JwtAuthGuard, RolesGuard, ParseMongoIdPipe],
  exports: [JwtAuthGuard, RolesGuard, ParseMongoIdPipe],
})
export class CommonModule {}
