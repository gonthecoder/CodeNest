import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module";
import { RecommendationsModule } from "../recommendations/recommendations.module";
import { AssessmentController } from "./assessment.controller";
import { AssessmentService } from "./assessment.service";

@Module({
  imports: [DatabaseModule, RecommendationsModule],
  controllers: [AssessmentController],
  providers: [AssessmentService],
})
export class AssessmentModule {}
