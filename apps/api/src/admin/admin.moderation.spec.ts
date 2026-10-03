import { NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { AdminService } from './admin.service';

const id = (value: number) =>
  new Types.ObjectId(value.toString(16).padStart(24, '0'));
function fixture(targetType = 'answer') {
  const events: string[] = [];
  const report = {
    _id: id(1),
    targetId: id(2),
    targetType,
    status: 'open',
    save: jest.fn().mockImplementation(async () => {
      events.push('report-save');
      return report;
    }),
    toObject: jest.fn(),
  };
  report.toObject.mockReturnValue({
    _id: report._id,
    targetId: report.targetId,
    targetType,
    status: 'open',
  });
  const answer = { _id: id(2), questionId: id(3), body: 'A'.repeat(250) };
  const question = {
    _id: id(3),
    title: 'Question title',
    body: 'Q'.repeat(200),
    answerCount: 2,
    acceptedAnswerId: id(2) as Types.ObjectId | undefined,
    save: jest.fn().mockImplementation(async () => {
      events.push('question-save');
      return question;
    }),
  };
  const comment = {
    body: 'C'.repeat(250),
    parentType: 'question',
    parentId: id(3),
  };
  const reportQuery = {
    populate: jest.fn().mockReturnThis(),
    sort: jest.fn().mockResolvedValue([report]),
  };
  const reports = {
    find: jest.fn().mockReturnValue(reportQuery),
    findById: jest.fn().mockResolvedValue(report),
    updateMany: jest.fn().mockImplementation(async () => {
      events.push('reports-hide');
      return { modifiedCount: 2 };
    }),
  };
  const questions = {
    findById: jest.fn().mockResolvedValue(question),
    findByIdAndUpdate: jest.fn().mockImplementation(async () => {
      events.push('question-hide');
    }),
  };
  const answers = {
    findById: jest.fn().mockResolvedValue(answer),
    findOneAndUpdate: jest.fn().mockImplementation(async () => {
      events.push('answer-hide');
      return answer;
    }),
  };
  const comments = {
    findById: jest.fn().mockResolvedValue(comment),
    findByIdAndUpdate: jest.fn().mockImplementation(async () => {
      events.push('comment-hide');
    }),
  };
  const service = new AdminService(
    {} as never,
    {} as never,
    {} as never,
    reports as never,
    questions as never,
    answers as never,
    comments as never,
  );
  return {
    service,
    report,
    answer,
    question,
    comment,
    reports,
    questions,
    answers,
    comments,
    reportQuery,
    events,
  };
}

describe('Admin report resolution contracts', () => {
  it.each(['question', 'answer', 'question-comment', 'answer-comment'])(
    'presents current context for %s with original excerpt limits',
    async (kind) => {
      const targetType = kind.endsWith('comment') ? 'comment' : kind;
      const f = fixture(targetType);
      if (kind === 'answer-comment') {
        f.comment.parentType = 'answer';
        f.comment.parentId = id(2);
      }
      const result = await f.service.reportsList();
      expect(f.reports.find).toHaveBeenCalledWith({ status: 'open' });
      expect(f.reportQuery.populate).toHaveBeenCalledWith(
        'reporterId',
        'displayName email',
      );
      expect(f.reportQuery.sort).toHaveBeenCalledWith({ createdAt: 1 });
      expect(result).toEqual([
        {
          ...f.report.toObject(),
          context: {
            summary:
              kind === 'question'
                ? 'Question title — ' + 'Q'.repeat(180)
                : (kind === 'answer' ? 'A' : 'C').repeat(220),
            href: `/questions/${id(3).toString()}`,
          },
        },
      ]);
    },
  );
  it.each(['question', 'answer', 'comment', 'answer-parent'])(
    'retains unavailable context for missing %s',
    async (kind) => {
      const f = fixture(kind === 'answer-parent' ? 'comment' : kind);
      f.questions.findById.mockResolvedValue(null);
      f.answers.findById.mockResolvedValue(null);
      if (kind !== 'answer-parent') f.comments.findById.mockResolvedValue(null);
      else f.comment.parentType = 'answer';
      const result = await f.service.reportsList();
      expect(result[0].context).toEqual({
        summary:
          kind === 'answer-parent'
            ? 'C'.repeat(220)
            : 'Content is no longer available.',
        href: undefined,
      });
    },
  );
  it.each([null, { status: 'hidden' }, { status: 'dismissed' }])(
    'rejects a missing/non-open report %# before writes',
    async (value) => {
      const f = fixture();
      f.reports.findById.mockResolvedValue(value);
      await expect(f.service.resolveReport('report', 'hidden')).rejects.toEqual(
        new NotFoundException('Open report not found.'),
      );
      expect(f.answers.findOneAndUpdate).not.toHaveBeenCalled();
      expect(f.reports.updateMany).not.toHaveBeenCalled();
      expect(f.report.save).not.toHaveBeenCalled();
    },
  );
  it('dismisses just this report without hiding content or sibling reports', async () => {
    const f = fixture();
    await expect(f.service.resolveReport('report', 'dismissed')).resolves.toBe(
      f.report,
    );
    expect(f.report.status).toBe('dismissed');
    expect(f.events).toEqual(['report-save']);
    expect(f.questions.findByIdAndUpdate).not.toHaveBeenCalled();
    expect(f.answers.findOneAndUpdate).not.toHaveBeenCalled();
    expect(f.comments.findByIdAndUpdate).not.toHaveBeenCalled();
    expect(f.reports.updateMany).not.toHaveBeenCalled();
  });
  it.each(['question', 'comment'])(
    'hides %s, then all open target reports, then saves the selected report',
    async (targetType) => {
      const f = fixture(targetType);
      await expect(f.service.resolveReport('report', 'hidden')).resolves.toBe(
        f.report,
      );
      const model = targetType === 'question' ? f.questions : f.comments;
      expect(model.findByIdAndUpdate).toHaveBeenCalledWith(id(2), {
        status: 'hidden',
      });
      expect(f.reports.updateMany).toHaveBeenCalledWith(
        { targetType, targetId: id(2), status: 'open' },
        { $set: { status: 'hidden' } },
      );
      expect(f.report.status).toBe('hidden');
      expect(f.events).toEqual([
        `${targetType}-hide`,
        'reports-hide',
        'report-save',
      ]);
    },
  );
  it.each([
    'accepted',
    'other-accepted',
    'zero-counter',
    'missing-answer',
    'missing-question',
  ])('preserves answer cleanup for %s', async (variant) => {
    const f = fixture();
    if (variant === 'other-accepted') f.question.acceptedAnswerId = id(8);
    if (variant === 'zero-counter') f.question.answerCount = 0;
    if (variant === 'missing-answer')
      f.answers.findOneAndUpdate.mockImplementation(async () => {
        f.events.push('answer-hide');
        return null;
      });
    if (variant === 'missing-question')
      f.questions.findById.mockResolvedValue(null);
    await f.service.resolveReport('report', 'hidden');
    expect(f.answers.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: id(2), status: 'visible' },
      { $set: { status: 'hidden' } },
    );
    const savedQuestion = !['missing-answer', 'missing-question'].includes(
      variant,
    );
    expect(f.question.save).toHaveBeenCalledTimes(savedQuestion ? 1 : 0);
    if (savedQuestion) {
      expect(f.question.answerCount).toBe(variant === 'zero-counter' ? 0 : 1);
      expect(f.question.acceptedAnswerId).toEqual(
        variant === 'other-accepted' ? id(8) : undefined,
      );
    }
    expect(f.events).toEqual([
      'answer-hide',
      ...(savedQuestion ? ['question-save'] : []),
      'reports-hide',
      'report-save',
    ]);
  });
  it.each(['counter-save', 'reports-hide'])(
    'retains partial-write and failure propagation at %s',
    async (boundary) => {
      const f = fixture(),
        failure = new Error(boundary);
      if (boundary === 'counter-save')
        f.question.save.mockRejectedValue(failure);
      else f.reports.updateMany.mockRejectedValue(failure);
      await expect(f.service.resolveReport('report', 'hidden')).rejects.toBe(
        failure,
      );
      expect(f.answers.findOneAndUpdate).toHaveBeenCalledTimes(1);
      expect(f.question.answerCount).toBe(1);
      expect(f.question.acceptedAnswerId).toBeUndefined();
      expect(f.report.status).toBe('open');
      expect(f.report.save).not.toHaveBeenCalled();
      if (boundary === 'counter-save')
        expect(f.reports.updateMany).not.toHaveBeenCalled();
    },
  );
});
