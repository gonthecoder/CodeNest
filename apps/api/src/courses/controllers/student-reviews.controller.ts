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
} from '../../common';
import { ListStudentReviewsQueryDto } from '../dto/student-review-query.dto';
import {
  CreateStudentReviewDto,
  UpdateStudentReviewDto,
} from '../dto/student-review.dto';
import { CourseStudentReviewsService } from '../services/course-student-reviews.service';

@ApiTags('student-reviews')
@Controller('courses/:courseId/student-reviews')
export class StudentReviewsController {
  constructor(private readonly reviews: CourseStudentReviewsService) {}

  @Get()
  list(
    @Param('courseId', ParseMongoIdPipe) courseId: string,
    @Query() query: ListStudentReviewsQueryDto,
  ) {
    return this.reviews.list(courseId, query);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Get('me')
  mine(
    @Param('courseId', ParseMongoIdPipe) courseId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.reviews.mine(courseId, user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post()
  create(
    @Param('courseId', ParseMongoIdPipe) courseId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateStudentReviewDto,
  ) {
    return this.reviews.create(courseId, user, dto);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Patch('me')
  update(
    @Param('courseId', ParseMongoIdPipe) courseId: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateStudentReviewDto,
  ) {
    return this.reviews.update(courseId, user, dto);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Delete('me')
  remove(
    @Param('courseId', ParseMongoIdPipe) courseId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.reviews.remove(courseId, user);
  }
}
