import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AccountUnavailableException } from '../common/exceptions';
import { ObjectStorageService } from '../storage/object-storage.service';
import { AvatarConfirmDto, AvatarUploadDto } from './dto/avatar.dto';
import { User } from './schemas/user.schema';
import { ProfileService } from './services/profile.service';

@Injectable()
export class AvatarService {
  private readonly logger = new Logger(AvatarService.name);

  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    private readonly storage: ObjectStorageService,
    private readonly profiles: ProfileService,
  ) {}

  async avatarUploadUrl(userId: string, dto: AvatarUploadDto) {
    const extension =
      dto.contentType === 'image/png'
        ? 'png'
        : dto.contentType === 'image/webp'
          ? 'webp'
          : 'jpg';
    const safeName =
      dto.fileName.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 48) || 'profile';
    const objectPath = `avatars/${userId}/${Date.now()}-${safeName}.${extension}`;
    return this.storage.createAvatarUpload({
      ownerId: userId,
      objectPath,
      contentType: dto.contentType,
      sizeBytes: dto.sizeBytes,
    });
  }

  async confirmAvatar(userId: string, dto: AvatarConfirmDto) {
    const upload = await this.storage.confirmAvatarUpload(dto.uploadId, userId);
    const user = await this.users.findById(userId);
    if (!user) throw new AccountUnavailableException();
    const previousPath = user.avatarPath;
    user.avatarPath = upload.objectPath;
    try {
      await user.save();
    } catch (error) {
      user.avatarPath = previousPath;
      await this.storage
        .delete(upload.objectPath)
        .catch(() =>
          this.logger.warn(
            `media.cleanup.incomplete kind=avatar userId=${userId}`,
          ),
        );
      throw error;
    }
    if (previousPath && previousPath !== upload.objectPath)
      this.storage
        .delete(previousPath)
        .catch(() =>
          this.logger.warn(
            `media.cleanup.incomplete kind=avatar userId=${userId}`,
          ),
        );
    return this.profiles.profile(userId);
  }

  async remove(userId: string) {
    const user = await this.users.findById(userId);
    if (!user) throw new AccountUnavailableException();

    const previousPath = user.avatarPath;
    if (!previousPath) return this.profiles.profile(userId);

    user.avatarPath = '';
    await user.save();

    await this.storage
      .delete(previousPath)
      .catch(() =>
        this.logger.warn(
          `media.cleanup.incomplete kind=avatar userId=${userId}`,
        ),
      );

    return this.profiles.profile(userId);
  }
}
