import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { request } from '../../../api';
import type { Course } from '../../../types/models';
import { uploadVideoMultipart } from '../../../utils/multipartUpload';
import { CourseWorkspace } from './CourseWorkspace';

vi.mock('../../../api', () => ({ request: vi.fn() }));
vi.mock('../../../utils/multipartUpload', () => ({
  uploadVideoMultipart: vi.fn(),
}));
vi.mock('../../../components/ui/Modal', () => ({
  Modal: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
    open ? <div role="dialog">{children}</div> : null,
}));

const course: Course = {
  _id: 'course-1',
  title: 'React course',
  summary: 'Introduction to React',
  description: 'Learn the fundamentals of React.',
  difficulty: 'beginner',
  priceCents: 0,
  currency: 'USD',
  status: 'draft',
  tagIds: [],
  tutorId: { _id: 'tutor-1', displayName: 'Tutor', role: 'tutor' },
  modules: [
    {
      _id: 'module-1',
      title: 'Getting started',
      lessons: [
        {
          _id: 'lesson-1',
          title: 'Introduction',
          description: 'Description',
          transcript: 'Transcript',
          durationSeconds: 300,
          storagePath: 'lesson-video.mp4',
        },
      ],
    },
  ],
};

function renderWorkspace(value = course) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  client.setQueryData(['video-url', 'course-1', 'lesson-1'], {
    videoUrl: 'old-signed-url',
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <CourseWorkspace courses={[value]} tags={[]} token="token" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { client, invalidate };
}

async function openRemoval() {
  await userEvent.click(
    screen.getByRole('button', { name: 'Remove video from Introduction' }),
  );
  return within(screen.getByRole('dialog'));
}

describe('CourseWorkspace video removal', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(request).mockResolvedValue({ message: 'Lesson video removed.' });
  });
  afterEach(cleanup);

  it('requires confirmation and cancellation makes no request', async () => {
    renderWorkspace();
    const removeActions = screen.getByRole('button', {
      name: 'Remove video from Introduction',
    }).parentElement;
    expect(removeActions).toHaveClass('lesson-video-actions');
    expect(removeActions?.previousElementSibling).toHaveClass('upload-control');
    const dialog = await openRemoval();
    expect(dialog.getByText(/permanently deleted/)).toBeInTheDocument();
    expect(request).not.toHaveBeenCalled();
    await userEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('Replace lesson video')).toBeInTheDocument();
    expect(request).not.toHaveBeenCalled();
  });

  it('saves edits, removes only the video and returns to upload state', async () => {
    const { client, invalidate } = renderWorkspace();
    await userEvent.type(screen.getByLabelText('Transcript'), ' edited');
    const dialog = await openRemoval();
    await userEvent.click(dialog.getByRole('button', { name: 'Remove video' }));
    await screen.findByText(
      'Lesson video removed. You can upload a new video.',
    );
    expect(request).toHaveBeenNthCalledWith(1, '/courses/course-1', 'token', {
      method: 'PATCH',
      body: expect.any(String),
    });
    const saved = JSON.parse(
      vi.mocked(request).mock.calls[0][2]!.body as string,
    );
    expect(saved.modules[0].lessons[0].transcript).toBe('Transcript edited');
    expect(request).toHaveBeenNthCalledWith(
      2,
      '/courses/course-1/lessons/lesson-1/video',
      'token',
      { method: 'DELETE' },
    );
    expect(screen.getByText('Upload lesson video')).toBeInTheDocument();
    expect(screen.queryByText('Video ready')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Transcript')).toHaveValue(
      'Transcript edited',
    );
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['my-courses'] });
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ['learn', 'course-1'],
    });
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ['course', 'course-1'],
    });
    expect(
      client.getQueryData(['video-url', 'course-1', 'lesson-1']),
    ).toBeUndefined();
  });

  it('disables upload, save, removal and cancellation while R2 removal is pending', async () => {
    let finish!: (value: unknown) => void;
    vi.mocked(request).mockImplementation((path) =>
      path.endsWith('/video')
        ? new Promise((resolve) => {
            finish = resolve;
          })
        : Promise.resolve({}),
    );
    renderWorkspace();
    const dialog = await openRemoval();
    await userEvent.click(dialog.getByRole('button', { name: 'Remove video' }));
    expect(dialog.getByRole('button', { name: 'Removing…' })).toBeDisabled();
    expect(dialog.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(screen.getByLabelText(/Replace lesson video/)).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByLabelText('Transcript')).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Remove lesson Introduction' }),
    ).toBeDisabled();
    await userEvent.click(dialog.getByRole('button', { name: 'Removing…' }));
    expect(
      vi.mocked(request).mock.calls.filter(([path]) => path.endsWith('/video')),
    ).toHaveLength(1);
    finish({});
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
  });

  it.each(['save', 'remove'])(
    'keeps the video and permits retry when %s fails',
    async (stage) => {
      if (stage === 'save')
        vi.mocked(request).mockRejectedValueOnce(new Error('Save failed'));
      else
        vi.mocked(request)
          .mockResolvedValueOnce({})
          .mockRejectedValueOnce(new Error('R2 unavailable'));
      renderWorkspace();
      const dialog = await openRemoval();
      await userEvent.click(
        dialog.getByRole('button', { name: 'Remove video' }),
      );
      await waitFor(() =>
        expect(dialog.getByRole('alert')).toHaveTextContent(
          stage === 'save' ? 'Save failed' : 'R2 unavailable',
        ),
      );
      expect(screen.getByText('Replace lesson video')).toBeInTheDocument();
      expect(screen.getByText('Video ready')).toBeInTheDocument();
      expect(
        dialog.getByRole('button', { name: 'Remove video' }),
      ).toBeEnabled();
      if (stage === 'save') expect(request).toHaveBeenCalledTimes(1);
      await userEvent.click(
        dialog.getByRole('button', { name: 'Remove video' }),
      );
      await screen.findByText('Upload lesson video');
    },
  );

  it('does not offer removal without an uploaded video', () => {
    renderWorkspace({
      ...course,
      modules: [
        {
          ...course.modules![0],
          lessons: [{ ...course.modules![0].lessons[0], storagePath: '' }],
        },
      ],
    });
    expect(
      screen.queryByRole('button', { name: /Remove video from/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('Upload lesson video')).toBeInTheDocument();
  });

  it('disables video removal during replacement upload', async () => {
    let finish!: () => void;
    vi.mocked(uploadVideoMultipart).mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    renderWorkspace();
    await userEvent.upload(
      screen.getByLabelText(/Replace lesson video/),
      new File(['video'], 'new.mp4', { type: 'video/mp4' }),
    );
    expect(
      screen.getByRole('button', { name: 'Remove video from Introduction' }),
    ).toBeDisabled();
    finish();
    await screen.findByText('Uploaded new.mp4.');
  });

  it.each(['module', 'lesson'])(
    'confirms %s removal before changing the curriculum',
    async (kind) => {
      renderWorkspace();
      const user = userEvent.setup();
      const name =
        kind === 'module'
          ? 'Remove module Getting started'
          : 'Remove lesson Introduction';
      await user.click(screen.getByRole('button', { name }));
      expect(screen.getByLabelText('Lesson title')).toHaveValue('Introduction');
      await user.click(
        within(screen.getByRole('dialog')).getByRole('button', {
          name: 'Cancel',
        }),
      );
      expect(screen.getByLabelText('Lesson title')).toHaveValue('Introduction');
      await user.click(screen.getByRole('button', { name }));
      await user.click(
        within(screen.getByRole('dialog')).getByRole('button', {
          name: `Remove ${kind}`,
        }),
      );
      expect(screen.queryByLabelText('Lesson title')).not.toBeInTheDocument();
      expect(request).not.toHaveBeenCalled();
    },
  );

  it('prevents saving invalid required fields without discarding entered values', async () => {
    renderWorkspace();
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText('Title', { exact: true }));
    await user.type(screen.getByLabelText('Transcript'), ' unsaved');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByLabelText('Title', { exact: true })).toBeInvalid();
    expect(screen.getByLabelText('Transcript')).toHaveValue(
      'Transcript unsaved',
    );
    expect(request).not.toHaveBeenCalled();
  });
});
