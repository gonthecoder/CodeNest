import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { ObjectStorageService } from './object-storage.service';

@Module({
  imports: [DatabaseModule],
  providers: [ObjectStorageService],
  exports: [ObjectStorageService],
})
export class StorageModule {}
