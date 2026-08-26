import type { Connection } from "mongoose";

export const googleAuthIdentityMigration = {
  version: "006-google-auth-identity",
  description:
    "Restrict privileged Google identities and enforce one Google subject per user.",
  async up(connection: Connection) {
    const users = connection.collection("users");
    const refreshSessions = connection.collection("refreshsessions");

    await users.updateMany(
      { googleId: { $type: 10 } },
      { $unset: { googleId: "" } },
    );

    const adminIds = await users
      .find(
        {
          role: "admin",
          googleId: { $exists: true },
        },
        { projection: { _id: 1 } },
      )
      .map((user) => user._id)
      .toArray();

    if (adminIds.length) {
      await users.updateMany(
        { _id: { $in: adminIds } },
        { $unset: { googleId: "" } },
      );
      await refreshSessions.updateMany(
        { userId: { $in: adminIds }, revokedAt: { $exists: false } },
        { $set: { revokedAt: new Date() } },
      );
    }

    const duplicates = await users
      .aggregate<{ _id: string; count: number }>([
        { $match: { googleId: { $type: "string" } } },
        { $group: { _id: "$googleId", count: { $sum: 1 } } },
        { $match: { count: { $gt: 1 } } },
        { $limit: 1 },
      ])
      .toArray();
    if (duplicates.length)
      throw new Error(
        "Cannot create the unique googleId index because duplicate Google identities exist.",
      );

    await users.createIndex(
      { googleId: 1 },
      { name: "googleId_1", unique: true, sparse: true },
    );
  },
} as const;
