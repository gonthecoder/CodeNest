import { Types } from 'mongoose';
import { mergeCurriculum } from './curriculum';

const id = () => new Types.ObjectId();
const moduleId = id();
const keptId = id();
const droppedId = id();
const stored = [
  {
    _id: moduleId,
    title: 'Module',
    lessons: [
      {
        _id: keptId,
        title: 'Kept',
        description: '',
        transcript: '',
        durationSeconds: 60,
        storagePath: 'videos/kept.mp4',
      },
      {
        _id: droppedId,
        title: 'Dropped',
        description: '',
        transcript: '',
        durationSeconds: 60,
        storagePath: 'videos/dropped.mp4',
      },
    ],
  },
];

describe('mergeCurriculum', () => {
  it('keeps stored ids and video keys, and reports removed lessons', () => {
    const result = mergeCurriculum(stored, [
      {
        _id: moduleId.toString(),
        title: 'Module renamed',
        lessons: [{ _id: keptId.toString(), title: 'Kept renamed' }],
      },
    ]);
    expect(result.modules).toEqual([
      {
        _id: moduleId.toString(),
        title: 'Module renamed',
        lessons: [
          {
            _id: keptId.toString(),
            title: 'Kept renamed',
            storagePath: 'videos/kept.mp4',
          },
        ],
      },
    ]);
    expect(result.removed).toEqual([
      { id: droppedId.toString(), storagePath: 'videos/dropped.mp4' },
    ]);
    expect(result.lessonsChanged).toBe(true);
  });

  it('never takes a video key from the client', () => {
    const forged = {
      _id: keptId.toString(),
      title: 'Kept',
      storagePath: 'videos/someone-else.mp4',
    };
    const fresh = { title: 'New', storagePath: 'videos/someone-else.mp4' };
    const result = mergeCurriculum(stored, [
      {
        _id: moduleId.toString(),
        title: 'Module',
        lessons: [forged, fresh] as never,
      },
    ]);
    expect(result.modules[0].lessons.map((l) => l.storagePath)).toEqual([
      'videos/kept.mp4',
      '',
    ]);
  });

  it('treats ids that do not belong to this course as new items', () => {
    const foreign = id().toString();
    const result = mergeCurriculum(stored, [
      { _id: foreign, title: 'Other', lessons: [{ _id: foreign, title: 'X' }] },
    ]);
    expect(result.modules).toEqual([
      { title: 'Other', lessons: [{ title: 'X', storagePath: '' }] },
    ]);
    expect(result.removed.map((l) => l.id)).toEqual([
      keptId.toString(),
      droppedId.toString(),
    ]);
  });

  it('reports no lesson change when only titles change', () => {
    const result = mergeCurriculum(stored, [
      {
        _id: moduleId.toString(),
        title: 'Module',
        lessons: [
          { _id: keptId.toString(), title: 'A' },
          { _id: droppedId.toString(), title: 'B' },
        ],
      },
    ]);
    expect(result.removed).toEqual([]);
    expect(result.lessonsChanged).toBe(false);
  });

  it('reports a change when a lesson is only added', () => {
    const result = mergeCurriculum(stored, [
      {
        _id: moduleId.toString(),
        title: 'Module',
        lessons: [
          { _id: keptId.toString(), title: 'A' },
          { _id: droppedId.toString(), title: 'B' },
          { title: 'New' },
        ],
      },
    ]);
    expect(result.removed).toEqual([]);
    expect(result.lessonsChanged).toBe(true);
  });
});
