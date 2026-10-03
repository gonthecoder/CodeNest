import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Answer, Comment, Question, Report, Tag } from '../schemas';
import { TagDto, UpdateTagDto } from './dto/admin.dto';

@Injectable()
export class AdminService {
  constructor(
    @InjectModel(Tag.name) private readonly tags: Model<Tag>,
    @InjectModel(Report.name) private readonly reports: Model<Report>,
    @InjectModel(Question.name) private readonly questions: Model<Question>,
    @InjectModel(Answer.name) private readonly answers: Model<Answer>,
    @InjectModel(Comment.name) private readonly comments: Model<Comment>,
  ) {}
  tagsList() {
    return this.tags.find().sort({ name: 1 });
  }
  createTag(dto: TagDto) {
    return this.saveTag(() =>
      this.tags.create({ ...dto, slug: dto.slug.toLowerCase() }),
    );
  }
  async updateTag(id: string, dto: UpdateTagDto) {
    const tag = await this.tags.findById(id);
    if (!tag) throw new NotFoundException('Tag not found.');
    Object.assign(tag, dto, dto.slug ? { slug: dto.slug.toLowerCase() } : {});
    return this.saveTag(() => tag.save());
  }
  async reportsList() {
    const reports = await this.reports
      .find({ status: 'open' })
      .populate('reporterId', 'displayName email')
      .sort({ createdAt: 1 });
    return Promise.all(
      reports.map(async (report) => {
        let summary = 'Content is no longer available.';
        let href: string | undefined;
        if (report.targetType === 'question') {
          const question = await this.questions.findById(report.targetId);
          if (question) {
            summary = `${question.title} — ${question.body.slice(0, 180)}`;
            href = `/questions/${question._id.toString()}`;
          }
        } else if (report.targetType === 'answer') {
          const answer = await this.answers.findById(report.targetId);
          if (answer) {
            summary = answer.body.slice(0, 220);
            href = `/questions/${answer.questionId.toString()}`;
          }
        } else {
          const comment = await this.comments.findById(report.targetId);
          if (comment) {
            summary = comment.body.slice(0, 220);
            if (comment.parentType === 'question')
              href = `/questions/${comment.parentId.toString()}`;
            else {
              const answer = await this.answers.findById(comment.parentId);
              if (answer) href = `/questions/${answer.questionId.toString()}`;
            }
          }
        }
        return { ...report.toObject(), context: { summary, href } };
      }),
    );
  }
  async resolveReport(id: string, action: 'dismissed' | 'hidden') {
    const report = await this.reports.findById(id);
    if (!report || report.status !== 'open')
      throw new NotFoundException('Open report not found.');
    if (action === 'hidden') {
      if (report.targetType === 'question')
        await this.questions.findByIdAndUpdate(report.targetId, {
          status: 'hidden',
        });
      else if (report.targetType === 'answer') {
        const answer = await this.answers.findOneAndUpdate(
          { _id: report.targetId, status: 'visible' },
          { $set: { status: 'hidden' } },
        );
        if (answer) {
          const question = await this.questions.findById(answer.questionId);
          if (question) {
            question.answerCount = Math.max(0, question.answerCount - 1);
            if (question.acceptedAnswerId?.toString() === answer._id.toString())
              question.acceptedAnswerId = undefined;
            await question.save();
          }
        }
      } else
        await this.comments.findByIdAndUpdate(report.targetId, {
          status: 'hidden',
        });
      await this.reports.updateMany(
        {
          targetType: report.targetType,
          targetId: report.targetId,
          status: 'open',
        },
        { $set: { status: 'hidden' } },
      );
    }
    report.status = action;
    return report.save();
  }

  private async saveTag<T>(work: () => Promise<T>) {
    try {
      return await work();
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code?: number }).code === 11000
      )
        throw new BadRequestException('A tag with this slug already exists.');
      throw error;
    }
  }
}
