import { request } from '../api';

type UploadInit = {
  uploadId: string;
  partSize: number;
};

const retryPart = async (uploadUrl: string, body: Blob) => {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(uploadUrl, { method: 'PUT', body });
      const etag = response.headers.get('ETag');
      if (!response.ok || !etag)
        throw new Error(
          'Cloudflare R2 rejected an upload part. Check bucket CORS and try again.',
        );
      return etag;
    } catch (error) {
      lastError = error;
      if (attempt < 3)
        await new Promise((resolve) =>
          window.setTimeout(resolve, attempt * 300),
        );
    }
  }
  throw lastError;
};

export async function uploadVideoMultipart(input: {
  courseId: string;
  lessonId: string;
  file: File;
  token: string | null;
  onProgress: (percent: number) => void;
}) {
  const base = `/courses/${input.courseId}/lessons/${input.lessonId}/uploads`;
  const started = await request<UploadInit>(base, input.token, {
    method: 'POST',
    body: JSON.stringify({
      fileName: input.file.name,
      contentType: input.file.type,
      sizeBytes: input.file.size,
    }),
  });
  const partCount = Math.ceil(input.file.size / started.partSize);
  const completed: { partNumber: number; etag: string }[] = [];
  let uploadedBytes = 0;

  try {
    for (let offset = 0; offset < partCount; offset += 4) {
      const partNumbers = Array.from(
        { length: Math.min(4, partCount - offset) },
        (_, index) => offset + index + 1,
      );
      const signed = await request<{
        parts: { partNumber: number; uploadUrl: string }[];
      }>(`${base}/${started.uploadId}/parts`, input.token, {
        method: 'POST',
        body: JSON.stringify({ partNumbers }),
      });
      const batch = await Promise.all(
        signed.parts.map(async (part) => {
          const start = (part.partNumber - 1) * started.partSize;
          const end = Math.min(start + started.partSize, input.file.size);
          const etag = await retryPart(
            part.uploadUrl,
            input.file.slice(start, end),
          );
          uploadedBytes += end - start;
          input.onProgress(
            Math.min(99, Math.round((uploadedBytes / input.file.size) * 100)),
          );
          return { partNumber: part.partNumber, etag };
        }),
      );
      completed.push(...batch);
    }
    await request(`${base}/${started.uploadId}/complete`, input.token, {
      method: 'POST',
      body: JSON.stringify({ parts: completed }),
    });
    input.onProgress(100);
  } catch (error) {
    await request(`${base}/${started.uploadId}`, input.token, {
      method: 'DELETE',
    }).catch(() => undefined);
    throw error;
  }
}
