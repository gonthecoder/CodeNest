import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  InvalidUploadException,
  StorageUnavailableException,
  UploadNotFoundException,
  UploadVerificationException,
} from '../common/exceptions';
import { MediaUpload } from './schemas/media-upload.schema';

const URL_TTL_SECONDS = 15 * 60;
export const VIDEO_PART_SIZE = 10 * 1024 * 1024;

@Injectable()
export class ObjectStorageService {
  private readonly logger = new Logger(ObjectStorageService.name);
  private s3?: S3Client;

  constructor(
    @InjectModel(MediaUpload.name)
    private readonly uploads: Model<MediaUpload>,
  ) {}

  get configured() {
    return Boolean(
      process.env.R2_ACCOUNT_ID &&
      process.env.R2_ACCESS_KEY_ID &&
      process.env.R2_SECRET_ACCESS_KEY &&
      process.env.R2_BUCKET,
    );
  }

  private client() {
    if (!this.configured) throw new StorageUnavailableException();
    this.s3 ??= new S3Client({
      region: 'auto',
      endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: process.env.R2_ACCESS_KEY_ID!,
        secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!,
      },
    });
    return this.s3;
  }

  private get bucket() {
    if (!process.env.R2_BUCKET) throw new StorageUnavailableException();
    return process.env.R2_BUCKET;
  }

  private async storageOperation<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof StorageUnavailableException) throw error;
      throw new StorageUnavailableException(error);
    }
  }

  async signedGet(objectPath: string, expiresIn = URL_TTL_SECONDS) {
    const url = await this.storageOperation(() =>
      getSignedUrl(
        this.client(),
        new GetObjectCommand({ Bucket: this.bucket, Key: objectPath }),
        { expiresIn },
      ),
    );
    return { url, expiresAt: new Date(Date.now() + expiresIn * 1000) };
  }

  async createAvatarUpload(input: {
    ownerId: string;
    objectPath: string;
    contentType: string;
    sizeBytes: number;
  }) {
    const expiresAt = new Date(Date.now() + URL_TTL_SECONDS * 1000);
    const upload = await this.uploads.create({
      ownerId: input.ownerId,
      kind: 'avatar',
      objectPath: input.objectPath,
      contentType: input.contentType,
      expectedSize: input.sizeBytes,
      status: 'initiated',
      expiresAt,
    });
    const uploadUrl = await this.storageOperation(() =>
      getSignedUrl(
        this.client(),
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: input.objectPath,
          ContentType: input.contentType,
          ContentLength: input.sizeBytes,
        }),
        { expiresIn: URL_TTL_SECONDS },
      ),
    );
    return {
      uploadId: upload._id.toString(),
      uploadUrl,
      objectPath: input.objectPath,
      expiresAt,
    };
  }

  async confirmAvatarUpload(uploadId: string, ownerId: string) {
    const upload = await this.uploads.findOne({
      _id: uploadId,
      ownerId,
      kind: 'avatar',
      status: 'initiated',
      expiresAt: { $gt: new Date() },
    });
    if (!upload) throw new UploadNotFoundException('avatar');
    try {
      await this.verifyObject(upload);
    } catch (error) {
      await this.delete(upload.objectPath).catch(() => undefined);
      upload.status = 'aborted';
      await upload.save();
      throw error;
    }
    upload.status = 'completed';
    await upload.save();
    return upload;
  }

  async createVideoUpload(input: {
    ownerId: string;
    courseId: string;
    lessonId: string;
    objectPath: string;
    contentType: string;
    sizeBytes: number;
  }) {
    const created = await this.storageOperation(() =>
      this.client().send(
        new CreateMultipartUploadCommand({
          Bucket: this.bucket,
          Key: input.objectPath,
          ContentType: input.contentType,
        }),
      ),
    );
    if (!created.UploadId) throw new StorageUnavailableException();
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    try {
      const upload = await this.uploads.create({
        ownerId: input.ownerId,
        kind: 'video',
        courseId: input.courseId,
        lessonId: input.lessonId,
        objectPath: input.objectPath,
        providerUploadId: created.UploadId,
        contentType: input.contentType,
        expectedSize: input.sizeBytes,
        status: 'initiated',
        expiresAt,
      });
      this.logger.log(
        `media.upload.started kind=video uploadId=${upload._id.toString()}`,
      );
      return {
        uploadId: upload._id.toString(),
        objectPath: input.objectPath,
        partSize: VIDEO_PART_SIZE,
        expiresAt,
      };
    } catch (error) {
      await this.storageOperation(() =>
        this.client().send(
          new AbortMultipartUploadCommand({
            Bucket: this.bucket,
            Key: input.objectPath,
            UploadId: created.UploadId,
          }),
        ),
      ).catch(() => undefined);
      throw error;
    }
  }

  async signedPartUrls(
    uploadId: string,
    ownerId: string,
    courseId: string,
    lessonId: string,
    partNumbers: number[],
  ) {
    const upload = await this.videoUpload(
      uploadId,
      ownerId,
      courseId,
      lessonId,
    );
    const expectedPartCount = Math.ceil(upload.expectedSize / VIDEO_PART_SIZE);
    if (partNumbers.some((partNumber) => partNumber > expectedPartCount))
      throw new InvalidUploadException(
        'One or more upload parts are out of range.',
      );
    const urls = await Promise.all(
      partNumbers.map(async (partNumber) => ({
        partNumber,
        uploadUrl: await this.storageOperation(() =>
          getSignedUrl(
            this.client(),
            new UploadPartCommand({
              Bucket: this.bucket,
              Key: upload.objectPath,
              UploadId: upload.providerUploadId,
              PartNumber: partNumber,
            }),
            { expiresIn: URL_TTL_SECONDS },
          ),
        ),
      })),
    );
    return {
      parts: urls,
      expiresAt: new Date(Date.now() + URL_TTL_SECONDS * 1000),
    };
  }

  async completeVideoUpload(
    uploadId: string,
    ownerId: string,
    courseId: string,
    lessonId: string,
    parts: { partNumber: number; etag: string }[],
  ) {
    const upload = await this.videoUpload(
      uploadId,
      ownerId,
      courseId,
      lessonId,
    );
    const expectedPartCount = Math.ceil(upload.expectedSize / VIDEO_PART_SIZE);
    const orderedPartNumbers = parts
      .map((part) => part.partNumber)
      .sort((a, b) => a - b);
    if (
      parts.length !== expectedPartCount ||
      orderedPartNumbers.some((partNumber, index) => partNumber !== index + 1)
    )
      throw new InvalidUploadException(
        'The completed upload must include every expected part exactly once.',
      );
    await this.storageOperation(() =>
      this.client().send(
        new CompleteMultipartUploadCommand({
          Bucket: this.bucket,
          Key: upload.objectPath,
          UploadId: upload.providerUploadId,
          MultipartUpload: {
            Parts: parts
              .sort((a, b) => a.partNumber - b.partNumber)
              .map((part) => ({
                PartNumber: part.partNumber,
                ETag: part.etag,
              })),
          },
        }),
      ),
    );
    try {
      await this.verifyObject(upload);
    } catch (error) {
      await this.delete(upload.objectPath).catch(() => undefined);
      upload.status = 'aborted';
      await upload.save();
      throw error;
    }
    upload.status = 'completed';
    await upload.save();
    this.logger.log(`media.upload.completed kind=video uploadId=${uploadId}`);
    return upload;
  }

  async abortVideoUpload(
    uploadId: string,
    ownerId: string,
    courseId: string,
    lessonId: string,
  ) {
    const upload = await this.videoUpload(
      uploadId,
      ownerId,
      courseId,
      lessonId,
    );
    await this.abortMultipart(upload.objectPath, upload.providerUploadId!);
    upload.status = 'aborted';
    await upload.save();
    this.logger.warn(`media.upload.aborted kind=video uploadId=${uploadId}`);
    return { message: 'Upload aborted.' };
  }

  async abortMultipart(objectPath: string, uploadId: string) {
    await this.storageOperation(() =>
      this.client().send(
        new AbortMultipartUploadCommand({
          Bucket: this.bucket,
          Key: objectPath,
          UploadId: uploadId,
        }),
      ),
    );
  }

  async delete(objectPath: string) {
    await this.storageOperation(() =>
      this.client().send(
        new DeleteObjectCommand({ Bucket: this.bucket, Key: objectPath }),
      ),
    );
  }

  private async videoUpload(
    id: string,
    ownerId: string,
    courseId: string,
    lessonId: string,
  ) {
    if (!Types.ObjectId.isValid(id)) throw new UploadNotFoundException('video');
    const upload = await this.uploads.findOne({
      _id: id,
      ownerId,
      courseId,
      lessonId,
      kind: 'video',
      status: 'initiated',
      expiresAt: { $gt: new Date() },
    });
    if (!upload?.providerUploadId) throw new UploadNotFoundException('video');
    return upload;
  }

  private async verifyObject(upload: MediaUpload) {
    const head = await this.storageOperation(() =>
      this.client().send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: upload.objectPath,
        }),
      ),
    );
    if (
      head.ContentLength !== upload.expectedSize ||
      head.ContentType !== upload.contentType
    )
      throw new UploadVerificationException();
  }
}
