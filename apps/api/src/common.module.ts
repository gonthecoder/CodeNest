import { Global, Module } from '@nestjs/common';
import { JwtAuthGuard, RolesGuard } from './common';

@Global()
@Module({
  providers: [JwtAuthGuard, RolesGuard],
  exports: [JwtAuthGuard, RolesGuard],
})
export class CommonModule {}
