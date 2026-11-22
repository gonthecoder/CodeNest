import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { FilterQuery, Model, Types } from 'mongoose';
import { RefreshSession } from '../../auth/schemas/refresh-session.schema';
import { User } from '../../auth/schemas/user.schema';
import { escapeRegex } from '../../common/utils/escape-regex';
import { ListUsersQueryDto } from '../dto/admin-users-query.dto';

const managedUserFields =
  'displayName email emailVerified role requestedRole tutorApproval skillLevel deactivated createdAt updatedAt';

@Injectable()
export class AdminUsersService {
  constructor(
    @InjectModel(User.name) private readonly users: Model<User>,
    @InjectModel(RefreshSession.name)
    private readonly refreshSessions: Model<RefreshSession>,
  ) {}

  tutors() {
    return this.users
      .find({
        requestedRole: 'tutor',
        tutorApproval: 'pending',
        deactivated: { $ne: true },
      })
      .select('displayName email requestedRole tutorApproval createdAt');
  }

  async decideTutor(id: string, decision: 'approved' | 'rejected') {
    const user = await this.users.findOne({ _id: id, requestedRole: 'tutor' });
    if (!user) throw new NotFoundException('Tutor request not found.');
    if (user.deactivated)
      throw new BadRequestException(
        'Reactivate this account before reviewing its tutor request.',
      );
    user.tutorApproval = decision;
    user.role = decision === 'approved' ? 'tutor' : 'student';
    await user.save();
    return this.users.findById(user._id).select(managedUserFields);
  }

  async usersList(dto: ListUsersQueryDto) {
    const page = dto.page ?? 1;
    const limit = dto.limit ?? 10;
    const clauses: FilterQuery<User>[] = [
      { role: { $ne: 'admin' } },
      dto.group === 'tutor'
        ? { $or: [{ role: 'tutor' }, { requestedRole: 'tutor' }] }
        : { role: 'student', requestedRole: 'student' },
    ];

    if (dto.q?.trim()) {
      const search = new RegExp(escapeRegex(dto.q.trim()), 'i');
      clauses.push({ $or: [{ displayName: search }, { email: search }] });
    }

    const filter: FilterQuery<User> = { $and: clauses };
    if (dto.status) filter.deactivated = dto.status === 'deactivated';
    if (dto.group === 'tutor' && dto.approval)
      filter.tutorApproval = dto.approval;

    const [items, total] = await Promise.all([
      this.users
        .find(filter)
        .select(managedUserFields)
        .sort({ createdAt: -1, _id: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      this.users.countDocuments(filter),
    ]);

    return {
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async updateUserStatus(id: string, action: 'deactivate' | 'reactivate') {
    if (!Types.ObjectId.isValid(id))
      throw new NotFoundException('Managed user not found.');
    const user = await this.users.findOne({ _id: id, role: { $ne: 'admin' } });
    if (!user) throw new NotFoundException('Managed user not found.');

    user.deactivated = action === 'deactivate';
    await user.save();

    if (user.deactivated) {
      await this.refreshSessions.updateMany(
        { userId: user._id, revokedAt: { $exists: false } },
        { $set: { revokedAt: new Date() } },
      );
    }

    return this.users.findById(user._id).select(managedUserFields);
  }
}
