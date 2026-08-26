import { NestFactory } from '@nestjs/core';
import { getConnectionToken } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';
import { AppModule } from '../app.module';
import { baselineMigration } from './migrations/001-baseline';
import { objectIdReferencesMigration } from './migrations/002-object-id-references';
import { schemaReferenceTypesMigration } from './migrations/003-schema-reference-types';
import { questionAnswerCountsMigration } from './migrations/004-question-answer-counts';

const migrations = [baselineMigration, objectIdReferencesMigration, schemaReferenceTypesMigration, questionAnswerCountsMigration];

async function migrate() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const connection = app.get<Connection>(getConnectionToken());
  const history = connection.collection('schema_migrations');

  await history.createIndex({ version: 1 }, { unique: true });

  for (const migration of migrations) {
    const completed = await history.findOne({ version: migration.version });
    if (completed) {
      console.log(`Skipping ${migration.version}; already applied.`);
      continue;
    }

    await migration.up(connection);
    await history.insertOne({
      version: migration.version,
      description: migration.description,
      appliedAt: new Date(),
    });
    console.log(`Applied ${migration.version}.`);
  }

  await app.close();
}

migrate().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
