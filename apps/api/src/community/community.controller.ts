import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { AuthUser, CurrentUser, JwtAuthGuard } from "../common";
import {
  AnswerDto,
  CommentDto,
  CommunityService,
  ListQuery,
  QuestionDto,
  ReportDto,
  VoteDto,
} from "./community.service";
@ApiTags("community")
@Controller()
export class CommunityController {
  constructor(private readonly community: CommunityService) {}
  @Get("tags") tags() {
    return this.community.listTags();
  }
  @Get("questions") list(@Query() query: ListQuery) {
    return this.community.list(query);
  }
  @Get("questions/:id") detail(@Param("id") id: string) {
    return this.community.detail(id);
  }

  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Post("questions") create(
    @CurrentUser() user: AuthUser,
    @Body() dto: QuestionDto,
  ) {
    return this.community.create(user, dto);
  }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Patch("questions/:id") update(
    @Param("id") id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: QuestionDto,
  ) {
    return this.community.updateQuestion(id, user, dto);
  }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Delete("questions/:id") remove(
    @Param("id") id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.community.deleteQuestion(id, user);
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post("questions/:id/answers")
  answer(
    @Param("id") id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: AnswerDto,
  ) {
    return this.community.answer(id, user, dto);
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post("questions/:id/answers/:answerId/accept")
  accept(
    @Param("id") id: string,
    @Param("answerId") answerId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.community.accept(id, answerId, user);
  }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Patch("answers/:id") updateAnswer(
    @Param("id") id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: AnswerDto,
  ) {
    return this.community.updateAnswer(id, user, dto);
  }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Delete("answers/:id") removeAnswer(
    @Param("id") id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.community.deleteAnswer(id, user);
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post("questions/:id/comments")
  questionComment(
    @Param("id") id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CommentDto,
  ) {
    return this.community.comment("question", id, user, dto);
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post("answers/:id/comments")
  answerComment(
    @Param("id") id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CommentDto,
  ) {
    return this.community.comment("answer", id, user, dto);
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Patch("comments/:id")
  updateComment(
    @Param("id") id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: CommentDto,
  ) {
    return this.community.updateComment(id, user, dto);
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Delete("comments/:id")
  removeComment(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.community.deleteComment(id, user);
  }
  @ApiBearerAuth() @UseGuards(JwtAuthGuard) @Post(":targetType/:id/vote") vote(
    @Param("targetType") targetType: string,
    @Param("id") id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: VoteDto,
  ) {
    if (targetType !== "questions" && targetType !== "answers")
      throw new BadRequestException(
        "Votes are only available for questions and answers.",
      );
    return this.community.vote(
      targetType === "questions" ? "question" : "answer",
      id,
      user,
      dto.value,
    );
  }
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @Post(":targetType/:id/report")
  report(
    @Param("targetType") targetType: string,
    @Param("id") id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: ReportDto,
  ) {
    if (!["questions", "answers", "comments"].includes(targetType))
      throw new BadRequestException("This content cannot be reported.");
    return this.community.report(
      targetType.slice(0, -1) as "question" | "answer" | "comment",
      id,
      user,
      dto,
    );
  }
}
