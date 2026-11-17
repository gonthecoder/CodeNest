export type Tag = {
  _id: string;
  name: string;
  slug: string;
  description: string;
  active?: boolean;
  isProgrammingLanguage?: boolean;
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
  parentType: 'question' | 'answer';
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

export type CourseStatus =
  'draft' | 'pending_review' | 'published' | 'rejected' | 'hidden';

export type TutorAnalyticsResponse = {
  summary: {
    totalCourses: number;
    uniqueStudents: number;
    totalEnrollments: number;
    eligibleEnrollments: number;
    completedEnrollments: number;
    completionRate: number | null;
    averageQuizScore: number | null;
    quizAttemptCount: number;
    averageRating: number | null;
    reviewCount: number;
    tutorRevenueVnd: number;
  };
  courses: {
    courseId: string;
    title: string;
    status: CourseStatus;
    enrollments: number;
    eligibleEnrollments: number;
    completedEnrollments: number;
    completionRate: number | null;
    averageQuizScore: number | null;
    quizAttemptCount: number;
    averageRating: number | null;
    reviewCount: number;
    tutorRevenueVnd: number;
  }[];
  topics: {
    topicId: string;
    name: string;
    averageScore: number;
    attemptCount: number;
  }[];
  recentReviews: {
    id: string;
    courseId: string;
    rating: number;
    comment: string;
    createdAt: string;
  }[];
};

export type Course = {
  _id: string;
  title: string;
  summary: string;
  description: string;
  difficulty: string;
  priceVnd: number;
  currency: string;
  tagIds: Tag[];
  tutorId: Author;
  status?: CourseStatus;
  reviewNote?: string;
  submittedAt?: string;
  publishedAt?: string;
  reviewedAt?: string;
  averageRating?: number | null;
  reviewCount?: number;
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
      hasVideo?: boolean;
    }[];
  }[];
};

export type CourseStudentReview = {
  id: string;
  rating: number;
  comment: string;
  createdAt: string;
  updatedAt: string;
};

export type MyStudentReview = {
  review: CourseStudentReview | null;
  eligible: boolean;
  reason: string | null;
};

export type StudentReviewPage = {
  items: (CourseStudentReview & {
    author: { id?: string; displayName: string; avatarUrl?: string };
  })[];
  averageRating: number | null;
  reviewCount: number;
  page: number;
  limit: number;
  total: number;
  pageCount: number;
};

export type Enrolment = {
  id: string;
  source: 'free' | 'paid';
  course: Course;
  completedLessons: number;
  lessonCount: number;
  progressPercent: number;
};

export type LearningProgressStatus =
  'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';

export type CourseProgress = {
  courseId: string;
  status: LearningProgressStatus;
  progressPercentage: number;
  completedLessons: { lessonId: string; completedAt?: string }[];
  currentLessonId: string | null;
  totalLessons: number;
  completedLessonsCount: number;
  lastAccessedAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
};

export type MyLearningProgress = CourseProgress & {
  title: string;
  currentLessonTitle: string | null;
  summary: string;
  thumbnail: string | null;
  difficulty: string;
  source: 'free' | 'paid';
  enrolledAt: string | null;
};

export type Quiz = { _id: string; title: string; tagIds: Tag[] };

export type AssessmentTag = Pick<Tag, '_id' | 'name' | 'slug'>;

type ProvisionalLevel = 'beginner' | 'intermediate';

type ProvisionalProgressGuidance = {
  targetLevel: ProvisionalLevel | null;
  requirements: {
    minimumDistinctQuestions: number;
    minimumOverallAccuracyPercent: number;
    targetDifficulty: ProvisionalLevel;
    minimumTargetDifficultyQuestions: number;
    minimumTargetDifficultyAccuracyPercent: number;
  } | null;
  bestCaseNewCorrectQuestionsNeeded: number | null;
  bestCaseNewTargetDifficultyQuestionsNeeded: number | null;
  availableUnseenEligibleQuestions: number | null;
  availableUnseenTargetDifficultyQuestions: number | null;
  canMeetTargetWithCurrentBank: boolean;
  reasonCodes: string[];
  suggestedPracticeQuizId: string | null;
};

export type SkillEstimates = {
  selfReportedLevel: 'beginner' | 'intermediate' | 'advanced' | null;
  policyVersion: string;
  topics: {
    topicId: string;
    topicName: string;
    provisionalLevel: ProvisionalLevel | null;
    confidence: 'low' | null;
    status: 'PROVISIONAL' | 'INSUFFICIENT_DATA';
    sampleSize: number;
    correct: number;
    total: number;
    byDifficulty: Partial<
      Record<
        'beginner' | 'intermediate' | 'advanced',
        { correct: number; total: number }
      >
    >;
    reasonCodes: string[];
    lastEvidenceAt: string | null;
    practiceQuizId: string | null;
    progressGuidance?: ProvisionalProgressGuidance;
  }[];
};
export type TutorQuiz = {
  _id: string;
  title: string;
  tagIds: AssessmentTag[];
  courseId?: string;
  questionIds: string[];
  published: boolean;
};
export type QuizHistoryAttempt = {
  id: string;
  quiz: { id: string | null; title: string };
  course: { id: string; title: string } | null;
  score: number | null;
  tagScores: { tag: AssessmentTag; score: number }[];
  createdAt?: string;
};
export type QuizHistory = {
  items: QuizHistoryAttempt[];
  page: number;
  total: number;
  pageCount: number;
};
export type TopicPerformance = {
  tag: AssessmentTag;
  averageScore: number;
  latestScore: number;
  bestScore: number;
  attemptCount: number;
  trend: 'IMPROVING' | 'STABLE' | 'DECLINING' | 'INSUFFICIENT_DATA';
};
export type AssessmentPerformance = {
  assessmentSummary: {
    attemptCount: number;
    averageScore: number | null;
    topicPerformance: TopicPerformance[];
    strengths: TopicPerformance[];
    developmentAreas: TopicPerformance[];
  };
};

export type BankItem = {
  _id: string;
  stem: string;
  options: string[];
  answerIndex: number;
  explanation: string;
  learningOutcome: string;
  status: 'draft' | 'approved' | 'rejected';
  difficulty: 'beginner' | 'intermediate' | 'advanced';
  tagId: Tag;
  courseId?: string;
  source: 'manual' | 'gemini' | 'seed';
};

export type Recommendation = {
  course: {
    id: string;
    title: string;
    summary: string;
    difficulty: string;
    priceVnd: number;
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

export type NotificationType =
  | 'QUESTION_ANSWERED'
  | 'ANSWER_REPLIED'
  | 'TUTOR_APPLICATION_PENDING'
  | 'COURSE_REVIEW_PENDING'
  | 'COURSE_APPROVED'
  | 'COURSE_REJECTED'
  | 'COURSE_HIDDEN'
  | 'COURSE_ENROLLED'
  | 'COURSE_PUBLISHED'
  | 'COURSE_UPDATED'
  | 'QUIZ_AVAILABLE'
  | 'QUIZ_RESULT'
  | 'SKILL_ESTIMATE_IMPROVED'
  | 'PAYMENT_SUCCESS'
  | 'PAYMENT_FAILED'
  | 'AI_RECOMMENDATION'
  | 'SYSTEM';

export type Notification = {
  id: string;
  recipientId: string;
  actor: {
    id: string;
    displayName: string;
    avatarUrl?: string;
  } | null;
  type: NotificationType;
  title: string;
  entityType:
    'question' | 'course' | 'quiz' | 'payment' | 'recommendation' | 'system';
  entityId?: string;
  entityLabel?: string;
  metadata: Record<string, string | number | boolean>;
  isRead: boolean;
  readAt?: string;
  createdAt: string;
  isAvailable: boolean;
};
