import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Tag } from '../../database/schemas/tag.schema';
import { TagDto, UpdateTagDto } from '../dto/admin.dto';

@Injectable()
export class AdminTagsService {
  constructor(
    @InjectModel(Tag.name) private readonly tags: Model<Tag>,
  ) {}

  tagsList() {
    return this.tags.find().sort({ name: 1 });
  }

  createTag(dto: TagDto) {
    return this.saveTag(() =>
      this.tags.create({ ...dto, slug: dto.slug.toLowerCase() }),
    );
  }

  async updateTag(id: string, dto: UpdateTagDto) {
    const tag = await this.tags.findById(id);
    if (!tag) throw new NotFoundException('Tag not found.');
    const fields = Object.fromEntries(
      Object.entries(dto).filter(([, value]) => value !== undefined),
    );
    Object.assign(tag, fields, dto.slug ? { slug: dto.slug.toLowerCase() } : {});
    return this.saveTag(() => tag.save());
  }

  private async saveTag<T>(work: () => Promise<T>) {
    try {
      return await work();
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code?: number }).code === 11000
      )
        throw new BadRequestException('A tag with this slug already exists.');
      throw error;
    }
  }
}
