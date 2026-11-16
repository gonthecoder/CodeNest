import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { CertificateService } from './certificate.service';
import { CertificatesController } from './certificates.controller';

@Module({
  imports: [DatabaseModule],
  controllers: [CertificatesController],
  providers: [CertificateService],
  exports: [CertificateService],
})
export class CertificatesModule {}
