import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Question } from '../../types/models';
import { QuestionCard } from './CommunityPages';

describe('QuestionCard', () => {
  afterEach(cleanup);

  const question: Question = {
    _id: 'question-1',
    title: 'How does React preserve component state?',
    body: 'I want to understand how state is associated with a component.',
    tagIds: [
      {
        _id: 'react',
        name: 'React',
        slug: 'react',
        description: 'React components and state.',
      },
    ],
    voteScore: 4,
    answerCount: 2,
    authorId: {
      _id: 'author-1',
      displayName: 'Ada Tutor',
      role: 'tutor',
    },
    createdAt: '2026-08-28T00:00:00.000Z',
  };

  const renderCard = () =>
    render(
      <MemoryRouter initialEntries={['/questions']}>
        <Routes>
          <Route
            path="/questions"
            element={<QuestionCard question={question} />}
          />
          <Route path="/questions/:id" element={<p>Question detail</p>} />
          <Route path="/users/:id" element={<p>Author profile</p>} />
        </Routes>
      </MemoryRouter>,
    );

  it('opens the question when the card body is clicked', async () => {
    renderCard();

    await userEvent.click(screen.getByText(/I want to understand/));

    expect(screen.getByText('Question detail')).toBeInTheDocument();
  });

  it('preserves navigation for links inside the card', async () => {
    renderCard();

    await userEvent.click(screen.getByRole('link', { name: 'by Ada Tutor' }));

    expect(screen.getByText('Author profile')).toBeInTheDocument();
  });
});
