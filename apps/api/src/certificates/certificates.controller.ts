import {
  Controller,
  Get,
  Header,
  HttpStatus,
  Param,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  AuthUser,
  CurrentUser,
  JwtAuthGuard,
  ParseMongoIdPipe,
} from '../common';
import { AppException } from '../common/exceptions';
import { renderCertificatePdf } from './certificate-pdf';
import { CertificateService } from './certificate.service';

@ApiTags('certificates')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('me/certificates')
export class CertificatesController {
  constructor(private readonly certificates: CertificateService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser() user: AuthUser) {
    return this.certificates.list(user.id);
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  get(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseMongoIdPipe) id: string,
  ) {
    return this.certificates.get(user.id, id);
  }

  @Get(':id/pdf')
  @Header('Cache-Control', 'private, no-store')
  async download(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseMongoIdPipe) id: string,
  ) {
    const certificate = await this.certificates.get(user.id, id);
    const file = await renderCertificatePdf(certificate).catch(
      (cause: unknown) => {
        throw new AppException({
          code: 'CERTIFICATE_PDF_UNAVAILABLE',
          message:
            'The certificate PDF could not be generated. Please try again.',
          statusCode: HttpStatus.SERVICE_UNAVAILABLE,
          cause,
        });
      },
    );
    return new StreamableFile(file, {
      type: 'application/pdf',
      disposition: `attachment; filename="CodeNest-${certificate.certificateCode}.pdf"`,
    });
  }
}
