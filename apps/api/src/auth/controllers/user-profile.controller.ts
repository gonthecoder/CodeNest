import { Controller, Get, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ParseMongoIdPipe } from '../../common';
import { AuthService } from '../auth.service';



@ApiTags('users')
@Controller('users')
export class UserProfileController {
  constructor(private readonly auth: AuthService) {}
  @Get(':id') profile(@Param('id', ParseMongoIdPipe) id: string) {
    return this.auth.publicUserProfile(id);
  }
}
