import { BadRequestException } from '@nestjs/common';
import { FilterQuery, Types } from 'mongoose';
import { Question } from '../schemas/question.schema';

type Cursor = { createdAt: number; id: string; votes?: number };

export function encodeQuestionCursor(
  question: { createdAt: Date; _id: Types.ObjectId; voteScore?: number },
  popular = false,
) {
  return Buffer.from(
    JSON.stringify({
      createdAt: question.createdAt.getTime(),
      id: question._id.toHexString(),
      ...(popular ? { votes: question.voteScore } : {}),
    }),
  ).toString('base64url');
}

export function questionCursorFilter(
  token: string,
  popular: boolean,
  operator: '$lt' | '$gt',
): FilterQuery<Question> {
  let cursor: Cursor;
  try {
    const decoded = Buffer.from(token, 'base64url');
    if (decoded.toString('base64url') !== token) throw new Error();
    cursor = JSON.parse(decoded.toString('utf8')) as Cursor;
    if (
      !Number.isSafeInteger(cursor.createdAt) ||
      !Number.isFinite(new Date(cursor.createdAt).getTime()) ||
      typeof cursor.id !== 'string' ||
      !/^[a-f\d]{24}$/i.test(cursor.id) ||
      (popular
        ? !Number.isSafeInteger(cursor.votes)
        : cursor.votes !== undefined)
    )
      throw new Error();
  } catch {
    throw new BadRequestException('Invalid question cursor.');
  }
  const createdAt = new Date(cursor.createdAt);
  const _id = new Types.ObjectId(cursor.id);
  const votes = popular ? { voteScore: cursor.votes } : {};
  return {
    $or: [
      ...(popular ? [{ voteScore: { [operator]: cursor.votes } }] : []),
      { ...votes, createdAt: { [operator]: createdAt } },
      { ...votes, createdAt, _id: { [operator]: _id } },
    ],
  };
}
