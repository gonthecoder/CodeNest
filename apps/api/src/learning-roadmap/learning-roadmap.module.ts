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
import { LearningAssistantAi } from './learning-assistant.ai';
import { LearningAssistantStore } from './learning-assistant.store';
import { LearningAssistantService } from './learning-assistant.service';
import { LearningChatController } from './learning-chat.controller';
import { LearningRoadmapController } from './learning-roadmap.controller';

@Module({
  imports: [DatabaseModule, AssessmentModule, CoursesModule],
  controllers: [
    LearningContextController,
    LearningSourcesController,
    LearningChatController,
    LearningRoadmapController,
  ],
  providers: [
    LearningContextService,
    CourseCatalogService,
    CourseIndexService,
    OllamaProvider,
    { provide: RagProvider, useExisting: OllamaProvider },
    LearningSourcesService,
    LearningAssistantAi,
    LearningAssistantStore,
    LearningAssistantService,
  ],
})
export class LearningRoadmapModule {}
