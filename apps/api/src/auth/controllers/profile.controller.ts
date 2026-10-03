import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser, JwtAuthGuard } from '../../common';
import { AuthService } from '../auth.service';
import { AvatarConfirmDto, AvatarUploadDto } from '../dto/avatar.dto';
import { ProfileDto } from '../dto/profile.dto';



@ApiTags('profile')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class ProfileController {
  constructor(private readonly auth: AuthService) {}
  @Get('me') me(@CurrentUser() user: AuthUser) {
    return this.auth.profile(user.id);
  }
  @Patch('me') update(@CurrentUser() user: AuthUser, @Body() dto: ProfileDto) {
    return this.auth.updateProfile(user.id, dto);
  }
  @Get('me/overview') overview(@CurrentUser() user: AuthUser) {
    return this.auth.profileOverview(user.id);
  }
  @Post('me/avatar/upload-url') avatarUpload(
    @CurrentUser() user: AuthUser,
    @Body() dto: AvatarUploadDto,
  ) {
    return this.auth.avatarUploadUrl(user.id, dto);
  }
  @Post('me/avatar/confirm') confirmAvatar(
    @CurrentUser() user: AuthUser,
    @Body() dto: AvatarConfirmDto,
  ) {
    return this.auth.confirmAvatar(user.id, dto);
  }
  @Delete('me/learning-data') clear(@CurrentUser() user: AuthUser) {
    return this.auth.clearLearningData(user.id);
  }
  @Delete('me/learning-data/:scope') clearCategory(
    @CurrentUser() user: AuthUser,
    @Param('scope') scope: 'progress' | 'assessments' | 'subjects' | 'all',
  ) {
    return this.auth.clearLearningData(user.id, scope);
  }
}
