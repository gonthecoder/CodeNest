import {
  BadRequestException,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import { createConnection } from 'mongoose';
import { Tag, TagSchema } from '../database/schemas/tag.schema';
import { UpdateTagDto } from './dto/admin-tags.dto';
import { AdminTagsService } from './services/admin-tags.service';

const dto = {
  slug: 'JavaScript',
  name: 'JavaScript',
  description: 'Programming language topic',
};
function fixture() {
  const tags = { find: jest.fn(), create: jest.fn(), findById: jest.fn() };
  const service = new AdminTagsService(
    tags as never,
  );
  return { tags, service };
}

describe('Admin tag persistence contracts', () => {
  it('lists tags in name order without an active-only filter', async () => {
    const f = fixture(),
      values = [{ slug: 'old', active: false }];
    const sort = jest.fn().mockResolvedValue(values);
    f.tags.find.mockReturnValue({ sort });
    await expect(f.service.tagsList()).resolves.toBe(values);
    expect(f.tags.find).toHaveBeenCalledWith();
    expect(sort).toHaveBeenCalledWith({ name: 1 });
  });
  it('lowercases only the slug and returns the stored create result', async () => {
    const f = fixture(),
      result = { ...dto, slug: 'javascript', active: true };
    f.tags.create.mockResolvedValue(result);
    await expect(f.service.createTag(dto)).resolves.toBe(result);
    expect(f.tags.create).toHaveBeenCalledWith({ ...dto, slug: 'javascript' });
  });
  it.each([true, false])(
    'updates partial fields while retaining other fields (slug present: %s)',
    async (includeSlug) => {
      const f = fixture(),
        tag = { ...dto, slug: 'old-slug', active: true, save: jest.fn() };
      const saved = { id: 'tag', active: false };
      tag.save.mockResolvedValue(saved);
      f.tags.findById.mockResolvedValue(tag);
      const update = {
        active: false,
        ...(includeSlug ? { slug: 'TypeScript' } : {}),
      };
      await expect(f.service.updateTag('tag-id', update)).resolves.toBe(saved);
      expect(f.tags.findById).toHaveBeenCalledWith('tag-id');
      expect(tag).toEqual(
        expect.objectContaining({
          name: dto.name,
          description: dto.description,
          slug: includeSlug ? 'typescript' : 'old-slug',
          active: false,
        }),
      );
      expect(tag.save).toHaveBeenCalledTimes(1);
    },
  );
  it('keeps the missing tag error', async () => {
    const f = fixture();
    f.tags.findById.mockResolvedValue(null);
    await expect(
      f.service.updateTag('missing', { active: false }),
    ).rejects.toEqual(new NotFoundException('Tag not found.'));
  });
  it.each(['create', 'update'])(
    'maps numeric duplicate code on %s to the existing public error',
    async (operation) => {
      const f = fixture(),
        failure = Object.assign(new Error('duplicate'), { code: 11000 });
      f.tags.create.mockRejectedValue(failure);
      f.tags.findById.mockResolvedValue({
        save: jest.fn().mockRejectedValue(failure),
      });
      const work =
        operation === 'create'
          ? f.service.createTag(dto)
          : f.service.updateTag('tag', { slug: 'JavaScript' });
      await expect(work).rejects.toEqual(
        new BadRequestException('A tag with this slug already exists.'),
      );
    },
  );
  it.each([new Error('database failed'), { code: '11000' }, null])(
    'propagates an unrelated create failure %#',
    async (failure) => {
      const f = fixture();
      f.tags.create.mockRejectedValue(failure);
      await expect(f.service.createTag(dto)).rejects.toBe(failure);
    },
  );
  it('propagates lookup failure before mutating/saving', async () => {
    const f = fixture(),
      failure = new Error('lookup failed');
    f.tags.findById.mockRejectedValue(failure);
    await expect(f.service.updateTag('tag', { active: false })).rejects.toBe(
      failure,
    );
    expect(f.tags.create).not.toHaveBeenCalled();
  });
  it('propagates nonduplicate save failure after applying the existing partial update', async () => {
    const f = fixture(),
      failure = new Error('save failed');
    const tag = { active: true, save: jest.fn().mockRejectedValue(failure) };
    f.tags.findById.mockResolvedValue(tag);
    await expect(f.service.updateTag('tag', { active: false })).rejects.toBe(
      failure,
    );
    expect(tag.active).toBe(false);
  });
});

describe('Admin tag updates through DTO transformation and schema validation', () => {
  const connection = createConnection();
  const tags = connection.model(Tag.name, TagSchema);
  const pipe = new ValidationPipe({
    whitelist: true,
    transform: true,
    forbidNonWhitelisted: true,
  });

  afterAll(async () => {
    await connection.close();
  });

  it.each([
    { label: 'disable', patch: { active: false }, initialActive: true },
    { label: 'activate', patch: { active: true }, initialActive: false },
    { label: 'rename', patch: { name: 'Updated topic' }, initialActive: false },
    {
      label: 'description only',
      patch: { description: 'An updated topic description.' },
      initialActive: false,
    },
    { label: 'slug only', patch: { slug: 'TypeScript' }, initialActive: false },
    {
      label: 'edit all text fields',
      patch: {
        name: 'Updated topic',
        slug: 'TypeScript',
        description: 'An updated topic description.',
      },
      initialActive: false,
    },
    { label: 'empty patch', patch: {}, initialActive: false },
  ])('preserves omitted fields for $label', async ({ patch, initialActive }) => {
    const f = fixture();
    const original = {
      slug: 'existing-topic',
      name: dto.name,
      description: dto.description,
      active: initialActive,
    };
    const tag = new tags(original);
    const save = jest.spyOn(tag, 'save').mockImplementation(async () => {
      await tag.validate();
      return tag;
    });
    f.tags.findById.mockResolvedValue(tag);
    const update: UpdateTagDto = await pipe.transform(patch, {
      type: 'body',
      metatype: UpdateTagDto,
    });

    await expect(
      f.service.updateTag(tag._id.toString(), update),
    ).resolves.toBe(tag);
    expect(tag.toObject()).toEqual(
      expect.objectContaining({
        ...original,
        ...patch,
        ...('slug' in patch ? { slug: patch.slug?.toLowerCase() } : {}),
      }),
    );
    expect(save).toHaveBeenCalledTimes(1);
  });
});
