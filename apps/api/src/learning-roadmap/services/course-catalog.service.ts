import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Course } from '../../courses/schemas/course.schema';
import { Tag } from '../../database/schemas/tag.schema';
import { auditCourse, sourceText } from '../utils/catalog';
import * as approval from '../catalog-approval.json';

@Injectable()
export class CourseCatalogService {
  constructor(
    @InjectModel(Course.name) private readonly courses: Model<Course>,
    @InjectModel(Tag.name) private readonly tags: Model<Tag>,
  ) {}

  async approvedSources() {
    const [courses, tags] = await Promise.all([
      this.courses
        .find({
          _id: { $in: approval.courses.map((c) => c.courseId) },
          status: 'published',
        })
        .select(
          'title summary description difficulty status tagIds modules.title modules.lessons.title',
        )
        .lean(),
      this.tags.find({ active: true }).select('name slug active').lean(),
    ]);
    return courses
      .map((course) => auditCourse(course, tags, approval.courses))
      .filter((source) => source.status === 'APPROVED_METADATA_ONLY')
      .map((source) => ({ ...source, text: sourceText(source) }))
      .sort((a, b) => a.metadata.courseId.localeCompare(b.metadata.courseId));
  }
}
