import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  AuthUser,
  CurrentUser,
  JwtAuthGuard,
  ParseMongoIdPipe,
  Roles,
  RolesGuard,
} from '../common';
import { AdminCoursesService } from './admin-courses.service';
import { ListAdminCoursesQueryDto } from './dto/admin-courses-query.dto';
import {
  CourseModerationDto,
  UpdateCoursePlatformFeeDto,
} from './dto/admin-courses.dto';
import { ModerationDto } from './dto/admin-moderation.dto';
import { TagDto, UpdateTagDto } from './dto/admin-tags.dto';
import { ListUsersQueryDto } from './dto/admin-users-query.dto';
import { TutorDecisionDto, UpdateUserStatusDto } from './dto/admin-users.dto';
import { AdminModerationService } from './services/admin-moderation.service';
import { AdminTagsService } from './services/admin-tags.service';
import { AdminUserDeletionService } from './services/admin-user-deletion.service';
import { AdminUsersService } from './services/admin-users.service';
@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
@Controller('admin')
export class AdminController {
  constructor(
    private readonly adminCourses: AdminCoursesService,
    private readonly adminUsers: AdminUsersService,
    private readonly userDeletion: AdminUserDeletionService,
    private readonly adminTags: AdminTagsService,
    private readonly adminModeration: AdminModerationService,
  ) {}
  @Get('tutor-requests') tutors() {
    return this.adminUsers.tutors();
  }
  @Patch('tutor-requests/:id') tutorDecision(
    @Param('id', ParseMongoIdPipe) id: string,
    @Body() dto: TutorDecisionDto,
  ) {
    return this.adminUsers.decideTutor(id, dto.decision);
  }
  @Get('users') users(@Query() query: ListUsersQueryDto) {
    return this.adminUsers.usersList(query);
  }
  @Patch('users/:id/status') userStatus(
    @Param('id', ParseMongoIdPipe) id: string,
    @Body() dto: UpdateUserStatusDto,
  ) {
    return this.adminUsers.updateUserStatus(id, dto.action);
  }
  @Delete('users/:id') deleteUser(@Param('id', ParseMongoIdPipe) id: string) {
    return this.userDeletion.deleteUser(id);
  }
  @Get('courses')
  courses(@Query() query: ListAdminCoursesQueryDto) {
    return this.adminCourses.list(query);
  }
  @Patch('courses/:id')
  moderateCourse(
    @Param('id', ParseMongoIdPipe) id: string,
    @Body() dto: CourseModerationDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.adminCourses.moderate(
      id,
      dto.action,
      dto.note,
      user.id,
      dto.revokeAccess,
    );
  }
  @Patch('courses/:id/platform-fee')
  updateCoursePlatformFee(
    @Param('id', ParseMongoIdPipe) id: string,
    @Body() dto: UpdateCoursePlatformFeeDto,
  ) {
    return this.adminCourses.updatePlatformFee(id, dto.platformFeePercent);
  }
  @Get('tags') tags() {
    return this.adminTags.tagsList();
  }
  @Post('tags') createTag(@Body() dto: TagDto) {
    return this.adminTags.createTag(dto);
  }
  @Patch('tags/:id') updateTag(
    @Param('id', ParseMongoIdPipe) id: string,
    @Body() dto: UpdateTagDto,
  ) {
    return this.adminTags.updateTag(id, dto);
  }
  @Get('reports') reports() {
    return this.adminModeration.reportsList();
  }
  @Patch('reports/:id') resolve(
    @Param('id', ParseMongoIdPipe) id: string,
    @Body() dto: ModerationDto,
  ) {
    return this.adminModeration.resolveReport(id, dto.action);
  }
}
