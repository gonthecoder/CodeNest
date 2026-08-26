import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { CourseDto } from "./courses.service";

describe("Course DTO media boundary", () => {
  it("rejects a client-supplied lesson storage path", async () => {
    const dto = plainToInstance(CourseDto, {
      title: "Secure course",
      summary: "A sufficiently long course summary.",
      description: "A sufficiently long course description.",
      tagIds: ["507f1f77bcf86cd799439011"],
      difficulty: "beginner",
      priceCents: 0,
      modules: [
        {
          title: "Module one",
          lessons: [
            {
              title: "Lesson one",
              durationSeconds: 300,
              storagePath: "courses/another-owner/private.mp4",
            },
          ],
        },
      ],
    });

    const errors = await validate(dto, {
      whitelist: true,
      forbidNonWhitelisted: true,
    });
    expect(JSON.stringify(errors)).toContain("storagePath");
  });
});
