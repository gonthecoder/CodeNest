import { Controller, Get, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ParseMongoIdPipe } from '../../common';
import { AuthService } from '../auth.service';



@ApiTags('tutors')
@Controller('tutors')
export class TutorProfileController {
  constructor(private readonly auth: AuthService) {}
  @Get(':id') profile(@Param('id', ParseMongoIdPipe) id: string) {
    return this.auth.publicTutorProfile(id);
  }
}
