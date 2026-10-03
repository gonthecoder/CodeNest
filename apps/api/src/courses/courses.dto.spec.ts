import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CourseDto } from './dto/course.dto';
import { UploadDto } from './dto/upload.dto';

describe('Course DTO media boundary', () => {
  it('rejects a client-supplied lesson storage path', async () => {
    const dto = plainToInstance(CourseDto, {
      title: 'Secure course',
      summary: 'A sufficiently long course summary.',
      description: 'A sufficiently long course description.',
      tagIds: ['507f1f77bcf86cd799439011'],
      difficulty: 'beginner',
      priceCents: 0,
      modules: [
        {
          title: 'Module one',
          lessons: [
            {
              title: 'Lesson one',
              durationSeconds: 300,
              storagePath: 'courses/another-owner/private.mp4',
            },
          ],
        },
      ],
    });

    const errors = await validate(dto, {
      whitelist: true,
      forbidNonWhitelisted: true,
    });
    expect(JSON.stringify(errors)).toContain('storagePath');
  });

  it('rejects malformed references, duplicate tags, and unsupported difficulty', async () => {
    const dto = plainToInstance(CourseDto, {
      title: 'Secure course',
      summary: 'A sufficiently long course summary.',
      description: 'A sufficiently long course description.',
      tagIds: ['not-an-object-id', 'not-an-object-id'],
      difficulty: 'expert',
      priceCents: 0,
    });

    const errors = await validate(dto);
    expect(errors.map((error) => error.property)).toEqual(
      expect.arrayContaining(['tagIds', 'difficulty']),
    );
  });

  it('accepts only the supported lesson video MIME types', async () => {
    const dto = plainToInstance(UploadDto, {
      fileName: 'lesson.mov',
      contentType: 'video/quicktime',
      sizeBytes: 1024,
    });
    expect(await validate(dto)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ property: 'contentType' }),
      ]),
    );
  });
});
