import {
  Body,
  Controller,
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
import {
  AdminService,
  ListUsersQueryDto,
  ModerationDto,
  TagDto,
  TutorDecisionDto,
  UpdateUserStatusDto,
  UpdateTagDto,
} from './admin.service';
import {
  AdminCoursesService,
  CourseModerationDto,
  ListAdminCoursesQueryDto,
} from './admin-courses.service';
@ApiTags('admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
@Controller('admin')
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly adminCourses: AdminCoursesService,
  ) {}
  @Get('tutor-requests') tutors() {
    return this.admin.tutors();
  }
  @Patch('tutor-requests/:id') tutorDecision(
    @Param('id', ParseMongoIdPipe) id: string,
    @Body() dto: TutorDecisionDto,
  ) {
    return this.admin.decideTutor(id, dto.decision);
  }
  @Get('users') users(@Query() query: ListUsersQueryDto) {
    return this.admin.usersList(query);
  }
  @Patch('users/:id/status') userStatus(
    @Param('id', ParseMongoIdPipe) id: string,
    @Body() dto: UpdateUserStatusDto,
  ) {
    return this.admin.updateUserStatus(id, dto.action);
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
    return this.adminCourses.moderate(id, dto.action, dto.note, user.id);
  }
  @Get('tags') tags() {
    return this.admin.tagsList();
  }
  @Post('tags') createTag(@Body() dto: TagDto) {
    return this.admin.createTag(dto);
  }
  @Patch('tags/:id') updateTag(
    @Param('id', ParseMongoIdPipe) id: string,
    @Body() dto: UpdateTagDto,
  ) {
    return this.admin.updateTag(id, dto);
  }
  @Get('reports') reports() {
    return this.admin.reportsList();
  }
  @Patch('reports/:id') resolve(
    @Param('id', ParseMongoIdPipe) id: string,
    @Body() dto: ModerationDto,
  ) {
    return this.admin.resolveReport(id, dto.action);
  }
}
