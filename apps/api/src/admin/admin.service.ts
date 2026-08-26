import { Injectable, NotFoundException } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  Length,
} from "class-validator";
import { Model } from "mongoose";
import { Answer, Comment, Question, Report, Tag, User } from "../schemas";

export class TutorDecisionDto {
  @IsEnum(["approved", "rejected"]) decision!: "approved" | "rejected";
}
export class TagDto {
  @IsString() @Length(2, 64) slug!: string;
  @IsString() @Length(2, 80) name!: string;
  @IsString() @Length(4, 240) description!: string;
}
export class UpdateTagDto {
  @IsOptional() @IsString() @Length(2, 64) slug?: string;
  @IsOptional() @IsString() @Length(2, 80) name?: string;
  @IsOptional() @IsString() @Length(4, 240) description?: string;
  @IsOptional() @IsBoolean() active?: boolean;
}
export class ModerationDto {
  @IsEnum(["dismissed", "hidden"]) action!: "dismissed" | "hidden";
}

@Injectable()
export class AdminService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(Tag.name) private readonly tags: Model<Tag>,
    @InjectModel(Report.name) private readonly reports: Model<Report>,
    @InjectModel(Question.name) private readonly questions: Model<Question>,
    @InjectModel(Answer.name) private readonly answers: Model<Answer>,
    @InjectModel(Comment.name) private readonly comments: Model<Comment>,
  ) {}

  tutors() {
    return this.users
      .find({ requestedRole: "tutor", tutorApproval: "pending" })
      .select("displayName email requestedRole tutorApproval createdAt");
  }
  async decideTutor(id: string, decision: "approved" | "rejected") {
    const user = await this.users.findOne({ _id: id, requestedRole: "tutor" });
    if (!user) throw new NotFoundException("Tutor request not found.");
    user.tutorApproval = decision;
    user.role = decision === "approved" ? "tutor" : "student";
    return user.save();
  }
  tagsList() {
    return this.tags.find().sort({ name: 1 });
  }
  createTag(dto: TagDto) {
    return this.tags.create({ ...dto, slug: dto.slug.toLowerCase() });
  }
  async updateTag(id: string, dto: UpdateTagDto) {
    const tag = await this.tags.findById(id);
    if (!tag) throw new NotFoundException("Tag not found.");
    Object.assign(tag, dto, dto.slug ? { slug: dto.slug.toLowerCase() } : {});
    return tag.save();
  }
  async reportsList() {
    const reports = await this.reports
      .find({ status: "open" })
      .populate("reporterId", "displayName email")
      .sort({ createdAt: 1 });
    return Promise.all(
      reports.map(async (report) => {
        let summary = "Content is no longer available.";
        let href: string | undefined;
        if (report.targetType === "question") {
          const question = await this.questions.findById(report.targetId);
          if (question) {
            summary = `${question.title} — ${question.body.slice(0, 180)}`;
            href = `/questions/${question._id.toString()}`;
          }
        } else if (report.targetType === "answer") {
          const answer = await this.answers.findById(report.targetId);
          if (answer) {
            summary = answer.body.slice(0, 220);
            href = `/questions/${answer.questionId.toString()}`;
          }
        } else {
          const comment = await this.comments.findById(report.targetId);
          if (comment) {
            summary = comment.body.slice(0, 220);
            if (comment.parentType === "question")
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
  async resolveReport(id: string, action: "dismissed" | "hidden") {
    const report = await this.reports.findById(id);
    if (!report || report.status !== "open")
      throw new NotFoundException("Open report not found.");
    if (action === "hidden") {
      if (report.targetType === "question")
        await this.questions.findByIdAndUpdate(report.targetId, {
          status: "hidden",
        });
      else if (report.targetType === "answer") {
        const answer = await this.answers.findOne({
          _id: report.targetId,
          status: "visible",
        });
        if (answer) {
          await this.answers.findByIdAndUpdate(report.targetId, {
            status: "hidden",
          });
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
          status: "hidden",
        });
    }
    report.status = action;
    return report.save();
  }
}
