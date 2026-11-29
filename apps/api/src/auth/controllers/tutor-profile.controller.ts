import { Controller, Get, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ParseMongoIdPipe } from '../../common';
import { ProfileService } from '../services/profile.service';

@ApiTags('tutors')
@Controller('tutors')
export class TutorProfileController {
  constructor(private readonly profiles: ProfileService) {}
  @Get(':id') profile(@Param('id', ParseMongoIdPipe) id: string) {
    return this.profiles.publicTutorProfile(id);
  }
}
