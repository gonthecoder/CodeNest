import { useQuery } from "@tanstack/react-query";
import { BookOpen, CircleHelp, FileCheck2, ListChecks } from "lucide-react";
import { useState } from "react";
import { request } from "../../api";
import { useAuth } from "../../auth";
import { Page } from "../../components/layout/AppShell";
import { ProtectedRoute } from "../../components/routing/ProtectedRoute";
import { Alert, Loading } from "../../components/ui/Feedback";
import type { BankItem, Course, Quiz, Tag } from "../../types/models";
import { errorText } from "../../utils/format";
import { CourseWorkspace } from "./components/CourseWorkspace";
import { QuestionBankWorkspace } from "./components/QuestionBankWorkspace";
import { QuizBuilder } from "./components/QuizBuilder";

type StudioTab = "courses" | "questions" | "quizzes";

export function TutorStudioPage() {
  const { token } = useAuth();
  const [tab, setTab] = useState<StudioTab>("courses");
  const tagsQuery = useQuery({
    queryKey: ["tags"],
    queryFn: () => request<Tag[]>("/tags"),
  });
  const coursesQuery = useQuery({
    queryKey: ["my-courses"],
    queryFn: () => request<Course[]>("/courses/mine", token),
    enabled: Boolean(token),
  });
  const bankQuery = useQuery({
    queryKey: ["question-bank"],
    queryFn: () => request<BankItem[]>("/question-bank", token),
    enabled: Boolean(token),
  });
  const quizzesQuery = useQuery({
    queryKey: ["quizzes"],
    queryFn: () => request<Quiz[]>("/quizzes"),
  });
  const loadError =
    tagsQuery.error ||
    coursesQuery.error ||
    bankQuery.error ||
    quizzesQuery.error;
  const isLoading =
    tagsQuery.isLoading ||
    coursesQuery.isLoading ||
    bankQuery.isLoading ||
    quizzesQuery.isLoading;
  const courses = coursesQuery.data ?? [];
  const bank = bankQuery.data ?? [];
  const quizzes = quizzesQuery.data ?? [];

  return (
    <ProtectedRoute roles={["tutor", "admin"]}>
      <Page>
        <div className="page-heading">
          <div>
            <p className="eyebrow">Tutor studio</p>
            <h1>Build learning material with control</h1>
            <p>
              Edit the full curriculum, upload lesson media, review AI drafts
              and publish deterministic assessments.
            </p>
          </div>
        </div>
        {loadError && <Alert>{errorText(loadError)}</Alert>}
        {isLoading ? (
          <Loading />
        ) : (
          <>
            <section
              className="workspace-summary"
              aria-label="Tutor workspace summary"
            >
              <div>
                <BookOpen aria-hidden="true" />
                <span>
                  <strong>{courses.length}</strong>
                  <small>Courses</small>
                </span>
              </div>
              <div>
                <CircleHelp aria-hidden="true" />
                <span>
                  <strong>
                    {bank.filter((item) => item.status === "draft").length}
                  </strong>
                  <small>Draft questions</small>
                </span>
              </div>
              <div>
                <FileCheck2 aria-hidden="true" />
                <span>
                  <strong>{quizzes.length}</strong>
                  <small>Published quizzes</small>
                </span>
              </div>
            </section>
            <div
              className="workspace-tabs"
              role="tablist"
              aria-label="Tutor studio sections"
            >
              <Tab
                active={tab === "courses"}
                icon={<BookOpen />}
                onClick={() => setTab("courses")}
              >
                Courses
              </Tab>
              <Tab
                active={tab === "questions"}
                icon={<CircleHelp />}
                onClick={() => setTab("questions")}
              >
                Question bank
              </Tab>
              <Tab
                active={tab === "quizzes"}
                icon={<ListChecks />}
                onClick={() => setTab("quizzes")}
              >
                Quiz builder
              </Tab>
            </div>
            {tab === "courses" && (
              <CourseWorkspace
                courses={courses}
                tags={tagsQuery.data ?? []}
                token={token}
              />
            )}
            {tab === "questions" && (
              <QuestionBankWorkspace
                items={bank}
                tags={tagsQuery.data ?? []}
                token={token}
              />
            )}
            {tab === "quizzes" && (
              <QuizBuilder
                items={bank}
                courses={courses}
                tags={tagsQuery.data ?? []}
                quizzes={quizzes}
                token={token}
              />
            )}
          </>
        )}
      </Page>
    </ProtectedRoute>
  );
}

function Tab({
  active,
  icon,
  children,
  onClick,
}: {
  active: boolean;
  icon: React.ReactNode;
  children: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      className={active ? "workspace-tab active" : "workspace-tab"}
      onClick={onClick}
    >
      {icon}
      {children}
    </button>
  );
}
