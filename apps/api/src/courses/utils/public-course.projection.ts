export const PUBLIC_COURSE_PROJECTION = [
  '_id title summary description tutorId tagIds difficulty priceVnd currency status',
  'createdAt updatedAt publishedAt',
  'modules._id modules.title modules.lessons._id modules.lessons.title modules.lessons.durationSeconds',
].join(' ');
