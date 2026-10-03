import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AccountUnavailableException } from '../common/exceptions';
import { ObjectStorageService } from '../storage/object-storage.service';
import { AuthService } from './auth.service';
import { User } from './schemas/user.schema';

@Injectable()
export class AvatarService {
  private readonly logger = new Logger(AvatarService.name);

  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    private readonly storage: ObjectStorageService,
    private readonly auth: AuthService,
  ) {}

  async remove(userId: string) {
    const user = await this.users.findById(userId);
    if (!user) throw new AccountUnavailableException();

    const previousPath = user.avatarPath;
    if (!previousPath) return this.auth.profile(userId);

    user.avatarPath = '';
    await user.save();

    await this.storage
      .delete(previousPath)
      .catch(() =>
        this.logger.warn(
          `media.cleanup.incomplete kind=avatar userId=${userId}`,
        ),
      );

    return this.auth.profile(userId);
  }
}
