import type { Connection } from "mongoose";

export const codeNestGoogleEmailVerificationMigration = {
  version: "007-codenest-google-email-verification",
  description:
    "Require existing Google-linked users to complete CodeNest email verification.",
  async up(connection: Connection) {
    const users = connection.collection("users");
    const refreshSessions = connection.collection("refreshsessions");
    const googleUserIds = await users
      .find(
        { googleId: { $type: "string" } },
        { projection: { _id: 1 } },
      )
      .map((user) => user._id)
      .toArray();

    if (!googleUserIds.length) return;

    await users.updateMany(
      { _id: { $in: googleUserIds } },
      { $set: { emailVerified: false } },
    );
    await refreshSessions.updateMany(
      {
        userId: { $in: googleUserIds },
        revokedAt: { $exists: false },
      },
      { $set: { revokedAt: new Date() } },
    );
  },
} as const;
