import { NestFactory } from '@nestjs/core';
import { getModelToken } from '@nestjs/mongoose';
import * as argon2 from 'argon2';
import { Model } from 'mongoose';
import { AppModule } from './app.module';
import { QuestionBankItem } from './assessment/schemas/question-bank-item.schema';
import { Quiz } from './assessment/schemas/quiz.schema';
import { User } from './auth/schemas/user.schema';
import { Answer } from './community/schemas/answer.schema';
import { Question } from './community/schemas/question.schema';
import { Course } from './courses/schemas/course.schema';
import { Tag } from './database/schemas/tag.schema';

async function seed() {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error'],
  });
  const users = app.get<Model<User>>(getModelToken(User.name));
  const tags = app.get<Model<Tag>>(getModelToken(Tag.name));
  const courses = app.get<Model<Course>>(getModelToken(Course.name));
  const questions = app.get<Model<Question>>(getModelToken(Question.name));
  const answers = app.get<Model<Answer>>(getModelToken(Answer.name));
  const bank = app.get<Model<QuestionBankItem>>(
    getModelToken(QuestionBankItem.name),
  );
  const quizzes = app.get<Model<Quiz>>(getModelToken(Quiz.name));
  const definitions = [
    ['html-css', 'HTML & CSS', 'Build accessible, responsive page structures.'],
    [
      'javascript',
      'JavaScript',
      'Use modern browser and language fundamentals.',
    ],
    [
      'typescript',
      'TypeScript',
      'Create safe, maintainable JavaScript applications.',
    ],
    ['react', 'React', 'Build component-based user interfaces.'],
    ['nodejs', 'Node.js', 'Develop server-side JavaScript APIs.'],
    ['mongodb', 'MongoDB', 'Model and query document data.'],
    ['rest-api', 'REST API', 'Design predictable HTTP APIs.'],
    ['testing', 'Testing', 'Verify frontend and backend behaviour.'],
  ];
  const tagDocs = await Promise.all(
    definitions.map(async ([slug, name, description]) =>
      tags.findOneAndUpdate(
        { slug },
        { $set: { name, description, active: true } },
        { upsert: true, new: true },
      ),
    ),
  );
  const bySlug = Object.fromEntries(tagDocs.map((tag) => [tag.slug, tag]));
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  if (!adminPassword)
    throw new Error('SEED_ADMIN_PASSWORD is required to seed demo accounts.');
  const [adminPasswordHash, tutorPasswordHash, studentPasswordHash] =
    await Promise.all(
      [
        adminPassword,
        process.env.SEED_TUTOR_PASSWORD || adminPassword,
        process.env.SEED_STUDENT_PASSWORD || adminPassword,
      ].map((password) => argon2.hash(password, { type: argon2.argon2id })),
    );
  const admin = await users.findOneAndUpdate(
    { email: process.env.SEED_ADMIN_EMAIL || 'admin@codenest.local' },
    {
      $set: {
        displayName: 'CodeNest Admin',
        passwordHash: adminPasswordHash,
        emailVerified: true,
        role: 'admin',
        requestedRole: 'student',
        tutorApproval: 'none',
        skillLevel: 'advanced',
      },
    },
    { upsert: true, new: true },
  );
  const tutor = await users.findOneAndUpdate(
    { email: process.env.SEED_TUTOR_EMAIL || 'tutor@codenest.local' },
    {
      $set: {
        displayName: 'Avery Tutor',
        passwordHash: tutorPasswordHash,
        emailVerified: true,
        role: 'tutor',
        requestedRole: 'tutor',
        tutorApproval: 'approved',
        skillLevel: 'advanced',
      },
    },
    { upsert: true, new: true },
  );
  const student = await users.findOneAndUpdate(
    { email: process.env.SEED_STUDENT_EMAIL || 'student@codenest.local' },
    {
      $set: {
        displayName: 'Sam Student',
        passwordHash: studentPasswordHash,
        emailVerified: true,
        role: 'student',
        requestedRole: 'student',
        tutorApproval: 'none',
        skillLevel: 'beginner',
        followedTags: [bySlug.javascript._id, bySlug.react._id],
      },
    },
    { upsert: true, new: true },
  );
  const courseSpecs = [
    [
      'JavaScript Foundations',
      'Build a confident base in modern JavaScript.',
      'Learn variables, functions, arrays, and browser fundamentals.',
      ['javascript'],
      'beginner',
      0,
    ],
    [
      'React Interfaces that Work',
      'Create accessible, stateful React user interfaces.',
      'Use components, hooks, forms, and client-side routing in a practical project.',
      ['react', 'typescript'],
      'intermediate',
      324_750,
    ],
    [
      'Node.js REST APIs',
      'Design secure, maintainable APIs with Node.js.',
      'Build a REST API with validation, authentication boundaries, and MongoDB persistence.',
      ['nodejs', 'rest-api', 'mongodb'],
      'intermediate',
      374_750,
    ],
    [
      'Testing the Full Stack',
      'Protect UI and API behaviour with focused tests.',
      'Use unit, integration, and browser-level testing for full-stack applications.',
      ['testing', 'react', 'nodejs'],
      'intermediate',
      0,
    ],
  ] as const;
  const courseDocs = await Promise.all(
    courseSpecs.map(
      async ([title, summary, description, tagSlugs, difficulty, priceVnd]) =>
        courses.findOneAndUpdate(
          { title },
          {
            $set: {
              tutorId: tutor._id,
              title,
              summary,
              description,
              tagIds: tagSlugs.map((slug) => bySlug[slug]._id),
              difficulty,
              priceVnd,
              currency: 'VND',
              status: 'published',
              modules: [
                {
                  title: 'Getting started',
                  lessons: [
                    {
                      title: 'Welcome and learning goals',
                      description: 'A focused introduction to this course.',
                      transcript:
                        'Transcript placeholder for the learning video.',
                      durationSeconds: 300,
                      storagePath: '',
                    },
                  ],
                },
              ],
            },
          },
          { upsert: true, new: true },
        ),
    ),
  );
  const question = await questions.findOneAndUpdate(
    { title: 'Why does this React effect run twice in development?' },
    {
      $set: {
        authorId: student._id,
        body: 'I see my effect run twice while using Strict Mode. What should I check before assuming production will do the same?',
        tagIds: [bySlug.react._id],
        status: 'visible',
      },
    },
    { upsert: true, new: true },
  );
  await answers.findOneAndUpdate(
    { questionId: question._id, authorId: tutor._id },
    {
      $set: {
        body: 'React Strict Mode intentionally re-runs selected lifecycle logic in development to surface unsafe side effects. Keep effects idempotent and test the production build.',
        status: 'visible',
      },
    },
    { upsert: true, new: true },
  );
  const itemSpecs = [
    [
      'What does `const` prevent?',
      [
        'Changing the binding to a new value',
        'Changing object properties',
        'Calling functions',
        'Using arrays',
      ],
      0,
      'A const binding cannot be reassigned; referenced objects may still be mutated.',
    ],
    [
      'Which hook stores local component state?',
      ['useEffect', 'useState', 'useMemo', 'useRef'],
      1,
      'useState creates state that causes a component to render again when it changes.',
    ],
    [
      'Which HTTP status is appropriate after creating a resource?',
      ['200', '201', '204', '404'],
      1,
      '201 Created communicates that a new resource was created.',
    ],
  ] as const;
  const bankItems = await Promise.all(
    itemSpecs.map(async ([stem, options, answerIndex, explanation], index) =>
      bank.findOneAndUpdate(
        { stem },
        {
          $set: {
            tutorId: tutor._id,
            courseId: courseDocs[index === 0 ? 0 : index === 1 ? 1 : 2]._id,
            tagId:
              index === 0
                ? bySlug.javascript._id
                : index === 1
                  ? bySlug.react._id
                  : bySlug['rest-api']._id,
            learningOutcome: 'Apply web full-stack fundamentals',
            difficulty: index === 0 ? 'beginner' : 'intermediate',
            stem,
            options,
            answerIndex,
            explanation,
            status: 'approved',
            source: 'seed',
          },
        },
        { upsert: true, new: true },
      ),
    ),
  );
  await quizzes.findOneAndUpdate(
    { title: 'Web Full-Stack Foundations Check' },
    {
      $set: {
        tutorId: tutor._id,
        title: 'Web Full-Stack Foundations Check',
        tagIds: [
          bySlug.javascript._id,
          bySlug.react._id,
          bySlug['rest-api']._id,
        ],
        questionIds: bankItems.map((item) => item._id),
        published: true,
      },
    },
    { upsert: true, new: true },
  );
  console.log(
    `Seed complete. Admin: ${admin.email}; Tutor: ${tutor.email}; Student: ${student.email}`,
  );
  await app.close();
}
seed().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
