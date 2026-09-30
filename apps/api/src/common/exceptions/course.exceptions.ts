import { HttpStatus } from '@nestjs/common';
import { AppException } from './app.exception';

export class CourseNotFoundException extends AppException {
  constructor(courseId?: string) {
    super({
      code: 'COURSE_NOT_FOUND',
      message: 'Course not found.',
      statusCode: HttpStatus.NOT_FOUND,
      ...(courseId ? { details: { courseId } } : {}),
    });
  }
}

export class CourseAccessDeniedException extends AppException {
  constructor(courseId?: string) {
    super({
      code: 'COURSE_ACCESS_DENIED',
      message: 'Enrol in this course to access its lessons.',
      statusCode: HttpStatus.FORBIDDEN,
      ...(courseId ? { details: { courseId } } : {}),
    });
  }
}

export class LessonNotFoundException extends AppException {
  constructor(lessonId?: string) {
    super({
      code: 'LESSON_NOT_FOUND',
      message: 'Lesson not found.',
      statusCode: HttpStatus.NOT_FOUND,
      ...(lessonId ? { details: { lessonId } } : {}),
    });
  }
}
