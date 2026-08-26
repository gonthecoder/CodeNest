# Approved scope changes

1. Public member/tutor profiles, avatar and academic profile fields are retained but frozen. They are not counted as new Must-Have evidence and receive only security/accessibility fixes.
2. Firebase Storage is replaced by private Cloudflare R2 for all media. Video uses multipart upload; avatar uses single signed PUT. This removes the dual-provider risk.
3. Admin learning-content overrides are removed. Admin scope remains tutor approval, tags, reports and moderation.
4. Admin user management is extended to a read-only Student/Tutor directory with search and filters. Admin may approve Tutor requests and deactivate/reactivate accounts, but cannot edit identities, create users, promote Admins or hard-delete user data.

No chat, compiler, badges, notifications, bookmarks, localisation, payout or marketplace scope is approved.
