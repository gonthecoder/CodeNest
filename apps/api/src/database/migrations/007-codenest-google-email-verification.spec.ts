import { codeNestGoogleEmailVerificationMigration } from "./007-codenest-google-email-verification";

describe("CodeNest Google email verification migration", () => {
  it("resets linked users and revokes their active refresh sessions", async () => {
    const userIds = ["google-user-1", "google-user-2"];
    const users = {
      find: jest.fn().mockReturnValue({
        map: jest.fn().mockReturnValue({
          toArray: jest.fn().mockResolvedValue(userIds),
        }),
      }),
      updateMany: jest.fn().mockResolvedValue({ modifiedCount: 2 }),
    };
    const refreshSessions = {
      updateMany: jest.fn().mockResolvedValue({ modifiedCount: 2 }),
    };
    const connection = {
      collection: jest.fn((name: string) =>
        name === "users" ? users : refreshSessions,
      ),
    };

    await codeNestGoogleEmailVerificationMigration.up(connection as never);

    expect(users.updateMany).toHaveBeenCalledWith(
      { _id: { $in: userIds } },
      { $set: { emailVerified: false } },
    );
    expect(refreshSessions.updateMany).toHaveBeenCalledWith(
      {
        userId: { $in: userIds },
        revokedAt: { $exists: false },
      },
      { $set: { revokedAt: expect.any(Date) } },
    );
  });
});
