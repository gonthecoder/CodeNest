import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { loginRequest, signIn } from './auth';

const webOrigin = 'http://127.0.0.1:5497';
const apiOrigin = 'http://127.0.0.1:3497';
const student = {
  email: 'phase6-student@example.test',
  password: process.env.E2E_PHASE6_PASSWORD,
};
const courseTitle = 'JavaScript Foundations';
const quizTitle = 'Web Full-Stack Foundations Check';

test.beforeEach(async ({ isMobile }) => {
  test.skip(
    isMobile ||
      process.env.E2E_BASE_URL !== webOrigin ||
      process.env.VITE_API_URL !== apiOrigin ||
      !student.password,
    'Requires the seeded Phase 6 replica-set fixture and loopback web/API origins.',
  );
  test.setTimeout(120_000);
});

test('isolated learner journey from search to course certificate PDF', async ({
  page,
}, testInfo) => {
  const loggingIn = page.waitForResponse(
    (response) => response.url() === `${apiOrigin}/auth/login` && response.ok(),
  );
  await signIn(page, student);
  const { accessToken } = await (await loggingIn).json();
  const auth = { Authorization: `Bearer ${accessToken}` };
  await page.getByRole('link', { name: 'My Certificates' }).click();
  await expect(
    page.getByText(/haven't earned any certificates/i),
  ).toBeVisible();

  await page.getByRole('link', { name: 'Course catalogue' }).click();
  await page.getByLabel('Filter courses by price').selectOption('free');
  await page
    .getByRole('searchbox', { name: 'Search courses' })
    .fill(courseTitle);
  await expect(page).toHaveURL(
    (url) =>
      url.searchParams.get('q') === courseTitle &&
      url.searchParams.get('price') === 'free',
  );
  await expect(
    page.getByRole('heading', { name: 'React Interfaces that Work' }),
  ).toHaveCount(0);
  const result = page.getByRole('heading', { name: courseTitle, exact: true });
  await expect(result).toBeVisible();
  await result.click();
  await expect(
    page.getByRole('heading', { level: 1, name: courseTitle }),
  ).toBeVisible();
  const courseId = new URL(page.url()).pathname.split('/').at(-1);
  const catalogue = await page.request.get(`${apiOrigin}/courses`);
  const detail = await page.request.get(`${apiOrigin}/courses/${courseId}`);
  expect(catalogue.ok() && detail.ok()).toBe(true);
  const publishedCourse = await detail.json();
  const tutorId = publishedCourse.tutorId._id ?? publishedCourse.tutorId;
  const tutor = await page.request.get(`${apiOrigin}/tutors/${tutorId}`);
  expect(tutor.ok()).toBe(true);
  for (const publicCourse of [
    publishedCourse,
    (await catalogue.json()).find(
      (course: { _id: string }) => course._id === courseId,
    ),
    (await tutor.json()).courses.find(
      (course: { _id: string }) => course._id === courseId,
    ),
  ]) {
    const publicLesson = publicCourse.modules[0].lessons[0];
    expect(publicLesson.title).toBe('Welcome and learning goals');
    expect(publicLesson).not.toHaveProperty('transcript');
    expect(publicLesson).not.toHaveProperty('storagePath');
  }
  await page.getByRole('button', { name: 'Enrol free' }).click();
  const start = page.getByRole('link', { name: 'Start learning' });
  await expect(start).toBeVisible();
  const lessonUrl = await start.getAttribute('href');
  expect(lessonUrl).toMatch(/^\/courses\/[a-f\d]{24}\/learn$/i);
  await start.click();
  await expect(
    page.getByText('Transcript placeholder for the learning video.'),
  ).toBeVisible();
  await expect(
    page.getByRole('checkbox', { name: 'Lesson completed' }),
  ).not.toBeChecked();

  await page.getByRole('link', { name: 'Assessments', exact: true }).click();
  await page.getByRole('link', { name: new RegExp(quizTitle) }).click();
  for (const choice of ['Using arrays', 'useState', '201']) {
    await page.getByRole('radio', { name: choice, exact: true }).check();
  }
  const scored = page.waitForResponse(
    (response) =>
      /\/quizzes\/[a-f\d]{24}\/attempts$/i.test(response.url()) &&
      response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Submit assessment' }).click();
  const scoring = await scored;
  expect(scoring.ok()).toBe(true);
  expect((await scoring.json()).attempt.score).toBe(67);
  await expect(
    page.getByRole('heading', { name: 'Here is your next-study evidence' }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'View your quiz history' }).click();
  await expect(page.getByText(quizTitle, { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'My learning', exact: true }).click();
  const skills = page.getByRole('region', { name: 'Your Skills' });
  const jsSkill = skills.getByRole('article', {
    name: 'JavaScript',
    exact: true,
  });
  await expect(jsSkill.getByText('Not enough data')).toBeVisible();
  await expect(
    page
      .getByRole('region', { name: 'Recommended courses' })
      .getByRole('link', { name: 'View course' })
      .first(),
  ).toBeVisible();

  if (!lessonUrl)
    throw new Error('The enrolled course did not expose its learning URL.');
  await page.goto(lessonUrl);
  const completed = page.waitForResponse(
    (response) =>
      /\/lessons\/[a-f\d]{24}\/progress$/i.test(response.url()) &&
      response.request().method() === 'PATCH',
  );
  const completion = page.getByRole('checkbox', { name: 'Lesson completed' });
  await completion.click();
  const progress = await completed;
  expect(progress.ok()).toBe(true);
  expect((await progress.json()).status).toBe('COMPLETED');
  await expect(completion).toBeChecked();

  await page.getByRole('link', { name: 'My learning', exact: true }).click();
  await page.getByRole('link', { name: 'My Certificates' }).click();
  await page
    .getByRole('link', { name: `View details for ${courseTitle}` })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Certificate details' }),
  ).toBeVisible();
  await expect(page.getByText('Sam Student', { exact: true })).toBeVisible();

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF', exact: true }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/CN-[a-f\d]{32}\.pdf$/i);
  const pdfPath = testInfo.outputPath('course-certificate.pdf');
  await download.saveAs(pdfPath);
  expect((await readFile(pdfPath)).subarray(0, 5).toString()).toBe('%PDF-');
  await testInfo.attach('course certificate', {
    path: pdfPath,
    contentType: 'application/pdf',
  });

  const certificates = `${apiOrigin}/me/certificates`;
  const repeated = await Promise.all(
    Array.from({ length: 4 }, () =>
      page.request.patch(progress.url(), {
        headers: auth,
        data: { completed: true },
      }),
    ),
  );
  expect(repeated.every((response) => response.ok())).toBe(true);
  const issued = await page.request.get(certificates, { headers: auth });
  expect(issued.ok()).toBe(true);
  const { items } = await issued.json();
  expect(items).toHaveLength(1);
  expect(new URL(page.url()).pathname).toContain(items[0].id);
  const privatePdf = `${certificates}/${items[0].id}/pdf`;
  const other = await loginRequest(page.request, apiOrigin, {
    email: 'phase6-tutor@example.test',
    password: student.password,
  });
  const otherSession = await other.json();
  expect(
    (
      await page.request.get(privatePdf, {
        headers: { Authorization: `Bearer ${otherSession.accessToken}` },
      })
    ).status(),
  ).toBe(404);
  const cleared = await page.request.delete(
    `${apiOrigin}/me/learning-data/all`,
    { headers: auth },
  );
  expect(cleared.ok()).toBe(true);
  expect((await page.request.get(privatePdf, { headers: auth })).status()).toBe(
    404,
  );
});

test('isolated tutor submits a course and admin publishes it', async ({
  page,
  request,
}) => {
  const credentials = (role: 'tutor' | 'admin') => ({
    email: `phase6-${role}@example.test`,
    password: student.password,
  });
  const headers = async (role: 'tutor' | 'admin') => {
    const login = await loginRequest(request, apiOrigin, credentials(role));
    const { accessToken } = await login.json();
    return { Authorization: `Bearer ${accessToken}` };
  };
  const tutor = await headers('tutor');
  const admin = await headers('admin');
  const tagResponse = await request.get(`${apiOrigin}/tags`);
  expect(tagResponse.ok()).toBe(true);
  const tag = (await tagResponse.json()).find(
    (item: { slug: string }) => item.slug === 'javascript',
  );
  expect(tag).toBeDefined();
  const draft = {
    title: `Phase 6 moderation course ${randomUUID().slice(0, 8)}`,
    summary: 'Disposable course through tutor and admin review.',
    description: 'A local course fixture created through the normal API.',
    tagIds: [tag._id],
    difficulty: 'beginner',
    priceVnd: 0,
    modules: [{ title: 'One module', lessons: [{ title: 'One lesson' }] }],
  };
  const forbiddenCreate = await request.post(`${apiOrigin}/courses`, {
    headers: admin,
    data: draft,
  });
  expect(forbiddenCreate.status()).toBe(403);
  const created = await request.post(`${apiOrigin}/courses`, {
    headers: tutor,
    data: draft,
  });
  expect(created.status()).toBe(201);
  const { _id: id, status } = await created.json();
  expect(status).toBe('draft');
  const course = `${apiOrigin}/courses/${id}`;
  const moderation = `${apiOrigin}/admin/courses/${id}`;
  expect((await request.get(course)).status()).toBe(404);
  const edited = await request.patch(course, {
    headers: tutor,
    data: { ...draft, summary: `${draft.summary} Edited.` },
  });
  expect(edited.ok()).toBe(true);
  const submitted = await request.post(`${course}/publish`, { headers: tutor });
  expect(submitted.ok()).toBe(true);
  expect((await submitted.json()).status).toBe('pending_review');
  const notice = await request.get(`${apiOrigin}/notifications`, {
    headers: admin,
  });
  expect(notice.ok()).toBe(true);
  expect((await notice.json()).items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ type: 'COURSE_REVIEW_PENDING', entityId: id }),
    ]),
  );
  const forbiddenApproval = await request.patch(moderation, {
    headers: tutor,
    data: { action: 'approve' },
  });
  expect(forbiddenApproval.status()).toBe(403);
  const approved = await request.patch(moderation, {
    headers: admin,
    data: { action: 'approve' },
  });
  expect(approved.ok()).toBe(true);
  const published = await request.get(course);
  expect(published.ok()).toBe(true);
  expect(await published.json()).toMatchObject({
    title: draft.title,
    status: 'published',
  });

  await signIn(page, credentials('admin'));
  await page.getByRole('link', { name: 'Admin', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Keep CodeNest supportive and safe' }),
  ).toBeVisible();
  await page.getByLabel('Review status').selectOption('published');
  await expect(page.getByText(draft.title, { exact: true })).toBeVisible();
});
