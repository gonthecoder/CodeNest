import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Page } from './components/layout/AppShell';
import { ProtectedRoute } from './components/routing/ProtectedRoute';
import { Loading } from './components/ui/Feedback';
import { RouteErrorPage } from './components/errors/RouteErrorPage';

const HomePage = lazy(() =>
  import('./features/home/HomePage').then((module) => ({
    default: module.HomePage,
  })),
);
const QuestionsPage = lazy(() =>
  import('./features/community/CommunityPages').then((module) => ({
    default: module.QuestionsPage,
  })),
);
const AskQuestionPage = lazy(() =>
  import('./features/community/CommunityPages').then((module) => ({
    default: module.AskQuestionPage,
  })),
);
const QuestionDetailPage = lazy(() =>
  import('./features/community/QuestionDetailPage').then((module) => ({
    default: module.QuestionDetailPage,
  })),
);
const CoursesPage = lazy(() =>
  import('./features/courses/CoursePages').then((module) => ({
    default: module.CoursesPage,
  })),
);
const CourseDetailPage = lazy(() =>
  import('./features/courses/CoursePages').then((module) => ({
    default: module.CourseDetailPage,
  })),
);
const LearnCoursePage = lazy(() =>
  import('./features/courses/LearnCoursePage').then((module) => ({
    default: module.LearnCoursePage,
  })),
);
const MyLearningPage = lazy(() =>
  import('./features/courses/MyLearningPage').then((module) => ({
    default: module.MyLearningPage,
  })),
);
const MyCertificatesPage = lazy(() =>
  import('./features/certificates/MyCertificatesPage').then((module) => ({
    default: module.MyCertificatesPage,
  })),
);
const LearningAdvisorPage = lazy(() =>
  import('./features/learning-advisor/LearningAdvisorPage').then((module) => ({
    default: module.LearningAdvisorPage,
  })),
);
const QuizzesPage = lazy(() =>
  import('./features/assessment/AssessmentPages').then((module) => ({
    default: module.QuizzesPage,
  })),
);
const QuizAttemptPage = lazy(() =>
  import('./features/assessment/AssessmentPages').then((module) => ({
    default: module.QuizAttemptPage,
  })),
);
const AssessmentHistoryPage = lazy(() =>
  import('./features/assessment/AssessmentHistoryPage').then((module) => ({
    default: module.AssessmentHistoryPage,
  })),
);
const ComprehensiveAttemptPage = lazy(() =>
  import('./features/assessment/ComprehensiveAttemptPage').then((module) => ({
    default: module.ComprehensiveAttemptPage,
  })),
);
const TutorStudioPage = lazy(() =>
  import('./features/studio/TutorStudioPage').then((module) => ({
    default: module.TutorStudioPage,
  })),
);
const AdminPage = lazy(() =>
  import('./features/admin/AdminPage').then((module) => ({
    default: module.AdminPage,
  })),
);
const ProfilePage = lazy(() =>
  import('./features/profile/ProfilePage').then((module) => ({
    default: module.ProfilePage,
  })),
);
const PublicProfilePage = lazy(() =>
  import('./features/profile/PublicProfilePage').then((module) => ({
    default: module.PublicProfilePage,
  })),
);
const LoginPage = lazy(() =>
  import('./features/auth/pages/LoginPage').then((module) => ({
    default: module.LoginPage,
  })),
);
const RegisterPage = lazy(() =>
  import('./features/auth/pages/RegisterPage').then((module) => ({
    default: module.RegisterPage,
  })),
);
const ForgotPasswordPage = lazy(() =>
  import('./features/auth/pages/ForgotPasswordPage').then((module) => ({
    default: module.ForgotPasswordPage,
  })),
);
const ResetPasswordPage = lazy(() =>
  import('./features/auth/pages/ResetPasswordPage').then((module) => ({
    default: module.ResetPasswordPage,
  })),
);
const VerifyEmailPage = lazy(() =>
  import('./features/auth/pages/VerifyEmailPage').then((module) => ({
    default: module.VerifyEmailPage,
  })),
);
const GoogleCallbackPage = lazy(() =>
  import('./features/auth/pages/GoogleCallbackPage').then((module) => ({
    default: module.GoogleCallbackPage,
  })),
);
const CheckoutSuccessPage = lazy(() =>
  import('./features/courses/CheckoutSuccessPage').then((module) => ({
    default: module.CheckoutSuccessPage,
  })),
);

export default function App() {
  return (
    <Suspense
      fallback={
        <Page>
          <Loading />
        </Page>
      }
    >
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/questions" element={<QuestionsPage />} />
        <Route path="/questions/ask" element={<AskQuestionPage />} />
        <Route path="/questions/:id" element={<QuestionDetailPage />} />
        <Route path="/courses" element={<CoursesPage />} />
        <Route path="/courses/:id" element={<CourseDetailPage />} />
        <Route
          path="/courses/:id/learn"
          element={
            <ProtectedRoute>
              <LearnCoursePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/learning"
          element={
            <ProtectedRoute>
              <MyLearningPage />
            </ProtectedRoute>
          }
        />
        <Route path="/quizzes" element={<QuizzesPage />} />
        <Route
          path="/learning/certificates/:certificateId?"
          element={
            <ProtectedRoute>
              <MyCertificatesPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/learning/advisor"
          element={
            <ProtectedRoute>
              <LearningAdvisorPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/learning/assessments"
          element={
            <ProtectedRoute>
              <AssessmentHistoryPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/learning/comprehensive-assessment/:attemptId"
          element={
            <ProtectedRoute>
              <ComprehensiveAttemptPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/quizzes/:id"
          element={
            <ProtectedRoute>
              <QuizAttemptPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <Navigate to="/learning" replace />
            </ProtectedRoute>
          }
        />
        <Route
          path="/studio"
          element={
            <ProtectedRoute roles={['tutor']}>
              <TutorStudioPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin"
          element={
            <ProtectedRoute roles={['admin']}>
              <AdminPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/profile"
          element={
            <ProtectedRoute>
              <ProfilePage />
            </ProtectedRoute>
          }
        />
        <Route path="/users/:id" element={<PublicProfilePage />} />
        <Route path="/tutors/:id" element={<PublicProfilePage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="/auth/callback" element={<GoogleCallbackPage />} />
        <Route
          path="/checkout/success"
          element={
            <ProtectedRoute>
              <CheckoutSuccessPage />
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<RouteErrorPage status={404} />} />
      </Routes>
    </Suspense>
  );
}
