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
import { AvatarService } from '../avatar.service';
import { AvatarConfirmDto, AvatarUploadDto } from '../dto/avatar.dto';
import { ProfileDto } from '../dto/profile.dto';
import {
  LearningDataService,
  type LearningDataScope,
} from '../services/learning-data.service';
import { ProfileOverviewService } from '../services/profile-overview.service';
import { ProfileService } from '../services/profile.service';

@ApiTags('profile')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class ProfileController {
  constructor(
    private readonly profiles: ProfileService,
    private readonly overviews: ProfileOverviewService,
    private readonly avatars: AvatarService,
    private readonly learningData: LearningDataService,
  ) {}
  @Get('me') me(@CurrentUser() user: AuthUser) {
    return this.profiles.profile(user.id);
  }
  @Patch('me') update(@CurrentUser() user: AuthUser, @Body() dto: ProfileDto) {
    return this.profiles.updateProfile(user.id, dto);
  }
  @Get('me/overview') overview(@CurrentUser() user: AuthUser) {
    return this.overviews.profileOverview(user.id);
  }
  @Post('me/avatar/upload-url') avatarUpload(
    @CurrentUser() user: AuthUser,
    @Body() dto: AvatarUploadDto,
  ) {
    return this.avatars.avatarUploadUrl(user.id, dto);
  }
  @Post('me/avatar/confirm') confirmAvatar(
    @CurrentUser() user: AuthUser,
    @Body() dto: AvatarConfirmDto,
  ) {
    return this.avatars.confirmAvatar(user.id, dto);
  }
  @Delete('me/learning-data') clear(@CurrentUser() user: AuthUser) {
    return this.learningData.clear(user.id);
  }
  @Delete('me/learning-data/:scope') clearCategory(
    @CurrentUser() user: AuthUser,
    @Param('scope') scope: LearningDataScope,
  ) {
    return this.learningData.clear(user.id, scope);
  }
}
