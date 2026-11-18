import { NestFactory } from '@nestjs/core';
import { AppModule } from '../../app.module';
import { CourseIndexService } from '../services/course-index.service';

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['warn', 'error'],
  });
  try {
    console.log(JSON.stringify(await app.get(CourseIndexService).reindex()));
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  console.error(
    JSON.stringify({
      status: 'FAIL',
      error: error instanceof Error ? error.name : 'Error',
      code:
        error instanceof Error && /^RAG_[A-Z_]+$/.test(error.message)
          ? error.message
          : 'RAG_INDEXING_FAILED',
    }),
  );
  process.exitCode = 1;
});
