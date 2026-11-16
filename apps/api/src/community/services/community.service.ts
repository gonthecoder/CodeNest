import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import { AuthUser, assertOwner, assertOwnerOrAdmin } from '../../common';
import { escapeRegex } from '../../common/utils/escape-regex';
import { PROGRAMMING_LANGUAGE_SLUGS } from '../../database/programming-languages';
import { Tag } from '../../database/schemas/tag.schema';
import { NotificationsGateway } from '../../notifications/notifications.gateway';
import { NotificationsService } from '../../notifications/notifications.service';
import type { CreateNotificationInput } from '../../notifications/types/notification-input';
import { NotificationType } from '../../notifications/types/notification.types';
import {
  AnswerDto,
  CommentDto,
  ListQuery,
  QuestionDto,
  QuestionFeedQuery,
  ReportDto,
} from '../dto/community.dto';
import { Answer } from '../schemas/answer.schema';
import { Comment } from '../schemas/comment.schema';
import { Question } from '../schemas/question.schema';
import { Report } from '../schemas/report.schema';
import { Vote } from '../schemas/vote.schema';
import {
  encodeQuestionCursor,
  questionCursorFilter,
} from '../utils/question-cursor';

const newestFirst = { createdAt: -1, _id: -1 } as const;

@Injectable()
export class CommunityService {
  private readonly logger = new Logger(CommunityService.name);

  constructor(
    @InjectModel(Question.name) private readonly questions: Model<Question>,
    @InjectModel(Answer.name) private readonly answers: Model<Answer>,
    @InjectModel(Comment.name) private readonly comments: Model<Comment>,
    @InjectModel(Vote.name) private readonly votes: Model<Vote>,
    @InjectModel(Report.name) private readonly reports: Model<Report>,
    @InjectModel(Tag.name) private readonly tags: Model<Tag>,
    private readonly notifications: NotificationsService,
    private readonly gateway: NotificationsGateway,
  ) {}

  async listTags() {
    const tags = await this.tags
      .find({ active: true })
      .sort({ name: 1 })
      .lean();
    return tags.map((tag) => ({
      ...tag,
      isProgrammingLanguage: PROGRAMMING_LANGUAGE_SLUGS.includes(tag.slug),
    }));
  }

  private async questionFilter(query: ListQuery) {
    const filter: FilterQuery<Question> = { status: 'visible' };
    if (query.tag) filter.tagIds = new Types.ObjectId(query.tag);
    const keyword = query.q?.trim();
    if (keyword) {
      // shortcut: substring search scans visible questions, use a substring index if search slows down.
      const search = new RegExp(escapeRegex(keyword), 'i');
      const matchingTagIds = await this.tags.distinct('_id', { name: search });
      filter.$or = [{ title: search }, { tagIds: { $in: matchingTagIds } }];
    }
    if (query.sort === 'unanswered') filter.answerCount = 0;
    return filter;
  }

  private questionCards(filter: FilterQuery<Question>, popular: boolean) {
    return this.questions
      .find(filter)
      .populate('authorId', 'displayName role')
      .populate('tagIds', 'name slug description')
      .sort(popular ? { voteScore: -1, ...newestFirst } : newestFirst);
  }

  async list(query: ListQuery) {
    const page = Math.max(1, Number(query.page || 1));
    const filter = await this.questionFilter(query);
    const [items, total] = await Promise.all([
      this.questionCards(filter, query.sort === 'votes')
        .skip((page - 1) * 12)
        .limit(12),
      this.questions.countDocuments(filter),
    ]);
    return {
      items,
      page,
      total,
      pageCount: Math.max(1, Math.ceil(total / 12)),
    };
  }

  async feed(query: QuestionFeedQuery) {
    const { cursor, since, page = 1, limit = 15 } = query;
    const popular = query.sort === 'votes';
    if ((cursor && since) || ((cursor || since) && page !== 1)) {
      throw new BadRequestException('Choose one question page position.');
    }
    const position = since
      ? questionCursorFilter(since, false, '$gt')
      : cursor
        ? questionCursorFilter(cursor, popular, '$lt')
        : null;
    const filter = await this.questionFilter(query);
    const where = position ? { $and: [filter, position] } : filter;
    if (since)
      return { hasNewQuestions: Boolean(await this.questions.exists(where)) };

    // Capture the chronological head for Popular and legacy offset entry points too.
    const head =
      !cursor && (popular || page > 1)
        ? await this.questions
            .findOne(filter)
            .sort(newestFirst)
            .select('_id createdAt')
            .lean()
        : null;
    const cards = this.questionCards(where, popular);
    if (page > 1) cards.skip((page - 1) * 12);
    const rows = await cards.limit(limit + 1).lean();
    const hasNextPage = rows.length > limit;
    const items = rows.slice(0, limit);
    const latest = popular || page > 1 ? head : items[0];
    return {
      items,
      hasNextPage,
      nextCursor: hasNextPage
        ? encodeQuestionCursor(items[items.length - 1], popular)
        : null,
      headCursor: cursor
        ? null
        : encodeQuestionCursor(
            latest ?? {
              _id: new Types.ObjectId('000000000000000000000000'),
              createdAt: new Date(0),
            },
          ),
    };
  }

  async detail(id: string) {
    const question = await this.questions
      .findOne({ _id: id, status: 'visible' })
      .populate('authorId', 'displayName role')
      .populate('tagIds', 'name slug description');
    if (!question) throw new NotFoundException('Question not found.');
    const answers = await this.answers
      .find({ questionId: id, status: 'visible' })
      .populate('authorId', 'displayName role')
      .sort({ voteScore: -1, createdAt: 1 });
    const parentIds = [question._id, ...answers.map((answer) => answer._id)];
    const comments = await this.comments
      .find({ parentId: { $in: parentIds }, status: 'visible' })
      .populate('authorId', 'displayName role')
      .sort({ createdAt: 1 });
    return { question, answers, comments };
  }

  async myVotes(questionId: string, user: AuthUser) {
    const question = await this.questions
      .findOne({ _id: questionId, status: 'visible' })
      .select('_id')
      .lean();
    if (!question) throw new NotFoundException('Question not found.');
    const answers = await this.answers
      .find({ questionId, status: 'visible' })
      .select('_id')
      .lean();
    const votes = await this.votes
      .find({
        userId: user.id,
        $or: [
          { targetType: 'question', targetId: question._id },
          {
            targetType: 'answer',
            targetId: { $in: answers.map((answer) => answer._id) },
          },
        ],
      })
      .select('targetId value')
      .lean();
    return Object.fromEntries(
      votes.map((vote) => [vote.targetId.toString(), vote.value]),
    );
  }

  async create(user: AuthUser, dto: QuestionDto) {
    const tags = await this.tags.countDocuments({
      _id: { $in: dto.tagIds },
      active: true,
    });
    if (!dto.tagIds.length || tags !== dto.tagIds.length)
      throw new BadRequestException('Select one or more valid tags.');
    const question = await this.questions.create({ ...dto, authorId: user.id });
    if (question.status === 'visible') {
      this.gateway.emitQuestionCreated({
        questionId: String(question._id),
        createdAt: question.createdAt.toISOString(),
        tagIds: question.tagIds.map(String),
      });
    }
    return question;
  }

  async updateQuestion(id: string, user: AuthUser, dto: QuestionDto) {
    const question = await this.questions.findById(id);
    if (!question) throw new NotFoundException('Question not found.');
    assertOwner(question.authorId, user);
    const tags = await this.tags.countDocuments({
      _id: { $in: dto.tagIds },
      active: true,
    });
    if (!dto.tagIds.length || tags !== dto.tagIds.length)
      throw new BadRequestException('Select one or more valid tags.');
    Object.assign(question, dto);
    return question.save();
  }

  async deleteQuestion(id: string, user: AuthUser) {
    const question = await this.questions.findById(id);
    if (!question) throw new NotFoundException('Question not found.');
    assertOwnerOrAdmin(question.authorId, user);
    await this.questions.findByIdAndUpdate(id, { status: 'hidden' });
    return { message: 'Question hidden.' };
  }

  async answer(questionId: string, user: AuthUser, dto: AnswerDto) {
    const question = await this.questions.findOne({
      _id: questionId,
      status: 'visible',
    });
    if (!question) throw new NotFoundException('Question not found.');
    const answer = await this.answers.create({
      questionId,
      authorId: user.id,
      body: dto.body,
    });
    await this.questions.findByIdAndUpdate(questionId, {
      $inc: { answerCount: 1 },
    });
    await this.notifyAfterContribution({
      recipientId: question.authorId.toString(),
      actorId: user.id,
      type: NotificationType.QUESTION_ANSWERED,
      title: 'New answer to your question',
      entityType: 'question',
      entityId: questionId,
      dedupeKey: `question-answered:${answer._id.toString()}`,
    });
    return answer;
  }

  async updateAnswer(id: string, user: AuthUser, dto: AnswerDto) {
    const answer = await this.answers.findOne({ _id: id, status: 'visible' });
    if (!answer) throw new NotFoundException('Answer not found.');
    assertOwner(answer.authorId, user);
    answer.body = dto.body;
    return answer.save();
  }

  async deleteAnswer(id: string, user: AuthUser) {
    const answer = await this.answers.findOne({ _id: id, status: 'visible' });
    if (!answer) throw new NotFoundException('Answer not found.');
    assertOwnerOrAdmin(answer.authorId, user);
    const hidden = await this.answers.updateOne(
      { _id: answer._id, status: 'visible' },
      { $set: { status: 'hidden' } },
    );
    if (hidden.modifiedCount !== 1)
      throw new NotFoundException('Answer not found.');
    const question = await this.questions.findById(answer.questionId);
    if (question) {
      question.answerCount = Math.max(0, question.answerCount - 1);
      if (question.acceptedAnswerId?.toString() === id)
        question.acceptedAnswerId = undefined;
      await question.save();
    }
    return { message: 'Answer hidden.' };
  }

  async accept(questionId: string, answerId: string, user: AuthUser) {
    const [question, answer] = await Promise.all([
      this.questions.findOne({ _id: questionId, status: 'visible' }),
      this.answers.findOne({ _id: answerId, status: 'visible' }),
    ]);
    if (!question || !answer || answer.questionId.toString() !== questionId)
      throw new NotFoundException('Answer not found for this question.');
    assertOwner(question.authorId, user);
    await this.questions.findByIdAndUpdate(questionId, {
      acceptedAnswerId: answer._id,
    });
    return { message: 'Accepted answer updated.' };
  }

  async comment(
    parentType: 'question' | 'answer',
    parentId: string,
    user: AuthUser,
    dto: CommentDto,
  ) {
    const parent =
      parentType === 'question'
        ? await this.questions.findOne({ _id: parentId, status: 'visible' })
        : await this.answers.findOne({ _id: parentId, status: 'visible' });
    if (!parent)
      throw new NotFoundException(
        'The item you want to comment on is unavailable.',
      );
    const comment = await this.comments.create({
      parentType,
      parentId,
      authorId: user.id,
      body: dto.body,
    });
    if (parentType === 'answer') {
      const answer = parent as Answer & { questionId: Types.ObjectId };
      await this.notifyAfterContribution({
        recipientId: answer.authorId.toString(),
        actorId: user.id,
        type: NotificationType.ANSWER_REPLIED,
        title: 'New reply to your answer',
        entityType: 'question',
        entityId: answer.questionId.toString(),
        dedupeKey: `answer-replied:${comment._id.toString()}`,
      });
    }
    return comment;
  }

  private async notifyAfterContribution(input: CreateNotificationInput) {
    try {
      await this.notifications.createNotification(input);
    } catch {
      this.logger.warn('Saved a community contribution without its notification.');
    }
  }

  async updateComment(id: string, user: AuthUser, dto: CommentDto) {
    const comment = await this.comments.findOne({ _id: id, status: 'visible' });
    if (!comment) throw new NotFoundException('Comment not found.');
    assertOwner(comment.authorId, user);
    comment.body = dto.body;
    return comment.save();
  }

  async deleteComment(id: string, user: AuthUser) {
    const comment = await this.comments.findOne({ _id: id, status: 'visible' });
    if (!comment) throw new NotFoundException('Comment not found.');
    assertOwnerOrAdmin(comment.authorId, user);
    comment.status = 'hidden';
    await comment.save();
    return { message: 'Comment hidden.' };
  }

  async vote(
    targetType: 'question' | 'answer',
    targetId: string,
    user: AuthUser,
    value: -1 | 1,
  ) {
    const target =
      targetType === 'question'
        ? await this.questions.findOne({ _id: targetId, status: 'visible' })
        : await this.answers.findOne({ _id: targetId, status: 'visible' });
    if (!target) throw new NotFoundException('Content not found.');
    if (target.authorId.toString() === user.id)
      throw new BadRequestException('You cannot vote on your own content.');
    const existing = await this.votes.findOne({
      userId: user.id,
      targetType,
      targetId,
    });
    let delta: number = value;
    let activeVote: -1 | 0 | 1 = value;
    if (existing?.value === value) {
      await existing.deleteOne();
      delta = -value;
      activeVote = 0;
    } else if (existing) {
      delta = value - existing.value;
      existing.value = value;
      await existing.save();
    } else
      await this.votes.create({ userId: user.id, targetType, targetId, value });
    if (targetType === 'question')
      await this.questions.findByIdAndUpdate(targetId, {
        $inc: { voteScore: delta },
      });
    else
      await this.answers.findByIdAndUpdate(targetId, {
        $inc: { voteScore: delta },
      });
    return {
      voteScore: target.voteScore + delta,
      activeVote,
    };
  }

  async report(
    targetType: 'question' | 'answer' | 'comment',
    targetId: string,
    user: AuthUser,
    dto: ReportDto,
  ) {
    const target =
      targetType === 'question'
        ? await this.questions.findOne({ _id: targetId, status: 'visible' })
        : targetType === 'answer'
          ? await this.answers.findOne({ _id: targetId, status: 'visible' })
          : await this.comments.findOne({ _id: targetId, status: 'visible' });
    if (!target) throw new NotFoundException('Content not found.');
    const existing = await this.reports.findOne({
      reporterId: user.id,
      targetType,
      targetId,
      status: 'open',
    });
    if (existing) return existing;
    try {
      return await this.reports.create({
        reporterId: user.id,
        targetType,
        targetId,
        reason: dto.reason,
      });
    } catch (error) {
      if (
        typeof error !== 'object' ||
        error === null ||
        !('code' in error) ||
        (error as { code?: number }).code !== 11000
      )
        throw error;
      const raced = await this.reports.findOne({
        reporterId: user.id,
        targetType,
        targetId,
        status: 'open',
      });
      if (raced) return raced;
      throw error;
    }
  }
}
