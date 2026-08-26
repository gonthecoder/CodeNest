export type Tag = {
  _id: string;
  name: string;
  slug: string;
  description: string;
  active?: boolean;
};
export type Author = {
  _id: string;
  displayName: string;
  role: string;
  email?: string;
};

export type Question = {
  _id: string;
  title: string;
  body: string;
  tagIds: Tag[];
  voteScore: number;
  answerCount: number;
  authorId: Author;
  acceptedAnswerId?: string;
  createdAt: string;
};

export type Answer = {
  _id: string;
  questionId: string;
  body: string;
  voteScore: number;
  authorId: Author;
  createdAt: string;
};

export type Comment = {
  _id: string;
  parentType: "question" | "answer";
  parentId: string;
  body: string;
  authorId: Author;
  createdAt: string;
};

export type QuestionDetail = {
  question: Question;
  answers: Answer[];
  comments: Comment[];
};

export type Course = {
  _id: string;
  title: string;
  summary: string;
  description: string;
  difficulty: string;
  priceCents: number;
  currency: string;
  tagIds: Tag[];
  tutorId: Author;
  status?: "draft" | "published";
  modules?: {
    _id: string;
    title: string;
    lessons: {
      _id: string;
      title: string;
      description: string;
      transcript: string;
      durationSeconds: number;
      storagePath?: string;
    }[];
  }[];
};

export type Enrolment = {
  id: string;
  source: "free" | "paid";
  course: Course;
  completedLessons: number;
  lessonCount: number;
  progressPercent: number;
};

export type Quiz = { _id: string; title: string; tagIds: Tag[] };

export type BankItem = {
  _id: string;
  stem: string;
  options: string[];
  answerIndex: number;
  explanation: string;
  learningOutcome: string;
  status: "draft" | "approved" | "rejected";
  difficulty: "beginner" | "intermediate" | "advanced";
  tagId: Tag;
  courseId?: string;
  source: "gemini" | "seed";
};

export type Recommendation = {
  course: {
    id: string;
    title: string;
    summary: string;
    difficulty: string;
    priceCents: number;
    currency: string;
    tags: Tag[];
  };
  breakdown: {
    assessmentGap: number;
    tagMatch: number;
    difficultyFit: number;
    engagement: number;
    total: number;
  };
  evidence: string[];
  explanation: string;
  disclaimer: string;
};
