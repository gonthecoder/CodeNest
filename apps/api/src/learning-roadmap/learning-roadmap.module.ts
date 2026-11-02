import { Module } from '@nestjs/common';
import { AssessmentModule } from '../assessment/assessment.module';
import { CoursesModule } from '../courses/courses.module';
import { DatabaseModule } from '../database/database.module';
import { LearningContextController } from './learning-context.controller';
import { LearningContextService } from './learning-context.service';
import { CourseCatalogService } from './course-catalog.service';
import { CourseIndexService } from './course-index.service';
import { OllamaProvider } from './ollama.provider';
import { RagProvider } from './rag-provider';
import { LearningSourcesController } from './learning-sources.controller';
import { LearningSourcesService } from './learning-sources.service';

@Module({
  imports: [DatabaseModule, AssessmentModule, CoursesModule],
  controllers: [LearningContextController, LearningSourcesController],
  providers: [
    LearningContextService,
    CourseCatalogService,
    CourseIndexService,
    OllamaProvider,
    { provide: RagProvider, useExisting: OllamaProvider },
    LearningSourcesService,
  ],
})
export class LearningRoadmapModule {}
