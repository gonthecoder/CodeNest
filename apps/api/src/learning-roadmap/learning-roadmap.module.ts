import { Module } from '@nestjs/common';
import { AssessmentModule } from '../assessment/assessment.module';
import { CoursesModule } from '../courses/courses.module';
import { DatabaseModule } from '../database/database.module';
import { LearningContextController } from './controllers/learning-context.controller';
import { LearningContextService } from './services/learning-context.service';
import { CourseCatalogService } from './services/course-catalog.service';
import { CourseIndexService } from './services/course-index.service';
import { OllamaProvider } from './providers/ollama.provider';
import { RagProvider } from './providers/rag-provider';
import { LearningSourcesController } from './controllers/learning-sources.controller';
import { LearningSourcesService } from './services/learning-sources.service';
import { LearningAssistantAi } from './services/learning-assistant.ai';
import { LearningAssistantStore } from './services/learning-assistant.store';
import { LearningAssistantService } from './services/learning-assistant.service';
import { LearningChatController } from './controllers/learning-chat.controller';
import { LearningRoadmapController } from './controllers/learning-roadmap.controller';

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
