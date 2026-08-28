import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type { BankItem } from "../../../types/models";
import { QuizBuilder } from "./QuizBuilder";

describe("QuizBuilder", () => {
  afterEach(cleanup);

  const tag = {
    _id: "react",
    name: "React",
    slug: "react",
    description: "Components, state and accessible interfaces.",
  };

  const renderBuilder = (items: BankItem[] = []) => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    return render(
      <QueryClientProvider client={client}>
        <QuizBuilder
          items={items}
          courses={[]}
          quizzes={[]}
          tags={[tag]}
          token={null}
        />
      </QueryClientProvider>,
    );
  };

  it("renders compact topic options and exposes their selected state", async () => {
    renderBuilder();
    const user = userEvent.setup();
    const topic = screen.getByRole("checkbox", { name: /React/ });
    const card = topic.closest("label");

    expect(card).toHaveClass("studio-topic-option");
    expect(
      screen.queryByText("Components, state and accessible interfaces."),
    ).not.toBeInTheDocument();

    await user.click(topic);

    expect(topic).toBeChecked();
    expect(card).toHaveClass("selected");
  });

  it("renders approved questions as selectable cards with visible metadata", async () => {
    renderBuilder([
      {
        _id: "question-1",
        stem: "Which hook stores local component state?",
        options: ["useState", "useEffect", "useMemo", "useRef"],
        answerIndex: 0,
        explanation: "useState stores local component state.",
        learningOutcome: "Identify the purpose of common React hooks.",
        status: "approved",
        difficulty: "beginner",
        tagId: tag,
        source: "seed",
      },
    ]);
    const user = userEvent.setup();
    const question = screen.getByRole("checkbox", {
      name: /Which hook stores local component state\?/,
    });
    const card = question.closest("label");

    expect(card).toHaveClass("question-pick");
    expect(within(card as HTMLElement).getByText("React")).toBeVisible();
    expect(within(card as HTMLElement).getByText("beginner")).toBeVisible();

    await user.click(question);

    expect(question).toBeChecked();
    expect(card).toHaveClass("selected");
  });
});
