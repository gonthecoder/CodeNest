import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { request } from '../../api';
import { AuthProvider, useAuth, type User } from '../../auth';
import { ProtectedRoute } from '../../components/routing/ProtectedRoute';
import {
  certificateListQueryKey,
  type CourseCertificate,
} from './certificates';
import { MyCertificatesPage } from './MyCertificatesPage';

vi.mock('../../api', () => ({ request: vi.fn() }));
vi.mock('../../components/layout/AppShell', () => ({
  Page: ({ children }: { children: React.ReactNode }) => (
    <main>{children}</main>
  ),
}));

const first: User = {
  id: 'learner-one',
  displayName: 'Nguyễn Thị Thu Hà',
  email: 'first@example.test',
  emailVerified: true,
  role: 'student',
  requestedRole: 'student',
  tutorApproval: '',
  followedTags: [],
  skillLevel: 'beginner',
  shortBio: '',
  institution: '',
  fieldOfStudy: '',
  areasOfExpertise: [],
  hasAvatar: false,
};
const second: User = {
  ...first,
  id: 'learner-two',
  displayName: 'Second Learner',
  email: 'second@example.test',
};
const certificate: CourseCertificate = {
  id: 'cert-1',
  certificateCode: 'CN-CERT-SAMPLE',
  learnerNameSnapshot: first.displayName,
  courseTitleSnapshot: 'TypeScript Foundations',
  issuerSnapshot: { name: 'CodeNest', tutorName: 'Course instructor name' },
  completionBasis: { totalLessons: 2, completedLessons: 2 },
  completedAt: '2026-11-15T12:00:00Z',
  issuedAt: '2026-11-15T12:01:00Z',
};

const mockRequest = vi.mocked(request);
const baseRequest = async (path: string, token?: string | null) => {
  if (path === '/auth/refresh')
    return { accessToken: 'first-token', user: first };
  if (path === '/me') return first;
  if (path === '/auth/logout') return;
  if (path === '/me/certificates')
    return { items: token === 'first-token' ? [certificate] : [] };
  if (path === '/me/certificates/cert-1') {
    if (token === 'first-token') return certificate;
    throw new Error('Certificate not found.');
  }
  throw new Error(`Unexpected request: ${path}`);
};

function AccountControls() {
  const { setSession, signOut } = useAuth();
  return (
    <>
      <button onClick={() => setSession('second-token', second)}>
        Switch account
      </button>
      <button onClick={() => void signOut()}>Sign out</button>
    </>
  );
}

function renderCertificates(path = '/learning/certificates') {
  const client = new QueryClient();
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider>
          <AccountControls />
          <Routes>
            <Route
              path="/learning/certificates/:certificateId?"
              element={
                <ProtectedRoute>
                  <MyCertificatesPage />
                </ProtectedRoute>
              }
            />
            <Route path="/login" element={<h1>Sign in</h1>} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { client, user };
}

describe('My Certificates', () => {
  beforeEach(() => {
    mockRequest.mockReset();
    mockRequest.mockImplementation(baseRequest);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('shows pending, error with retry, and an empty issuer-provided list', async () => {
    let rejectList: (error: Error) => void = () => undefined;
    const list = vi
      .fn()
      .mockReturnValueOnce(
        new Promise((_resolve, reject) => {
          rejectList = reject;
        }),
      )
      .mockResolvedValue({ items: [] });
    mockRequest.mockImplementation((path, token) =>
      path === '/me/certificates' ? list() : baseRequest(path, token),
    );
    const { user } = renderCertificates();

    await screen.findByRole('heading', { name: 'My Certificates' });
    expect(screen.getByRole('status')).toBeVisible();
    await act(async () => rejectList(new Error('Certificates unavailable.')));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Certificates unavailable.',
    );
    await user.click(
      screen.getByRole('button', { name: 'Retry certificates' }),
    );
    expect(
      await screen.findByRole('heading', {
        name: "You haven't earned any certificates yet.",
      }),
    ).toBeVisible();
    expect(screen.getByText('Complete a course to receive one.')).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Download PDF' }),
    ).not.toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('opens snapshot details and downloads a PDF only when requested', async () => {
    const pdf = new Blob(['%PDF-1.7'], { type: 'application/pdf' });
    const createObjectURL = vi.fn(() => 'blob:local-demo');
    vi.stubGlobal(
      'URL',
      Object.assign(class extends URL {}, {
        createObjectURL,
        revokeObjectURL: vi.fn(),
      }),
    );
    const pickedFile = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      pickedFile(this.download, this.href);
    });
    const download = vi
      .fn()
      .mockRejectedValueOnce(new Error('Connection unavailable.'))
      .mockResolvedValue(pdf);
    mockRequest.mockImplementation((path, token) =>
      path.endsWith('/pdf') ? download() : baseRequest(path, token),
    );
    const { user } = renderCertificates();

    const view = await screen.findByRole('link', {
      name: 'View details for TypeScript Foundations',
    });
    view.focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByText(first.displayName)).toBeVisible();
    expect(screen.getByText(certificate.certificateCode)).toBeVisible();
    expect(screen.getByText('2 of 2')).toBeVisible();
    expect(screen.getByText('Certificate of Completion')).toBeVisible();
    expect(
      screen.queryByText(/Skill Achievement|Provisional/i),
    ).not.toBeInTheDocument();
    expect(download).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Download PDF' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Connection unavailable.',
    );
    await user.click(screen.getByRole('button', { name: 'Download PDF' }));
    await waitFor(() =>
      expect(pickedFile).toHaveBeenCalledWith(
        'CodeNest-CN-CERT-SAMPLE.pdf',
        'blob:local-demo',
      ),
    );
    expect(createObjectURL).toHaveBeenCalledWith(pdf);
    expect(mockRequest).toHaveBeenCalledWith(
      '/me/certificates/cert-1/pdf',
      'first-token',
      expect.objectContaining({ responseType: 'blob', cache: 'no-store' }),
    );
  });

  it('clears the former owner’s metadata when switching accounts and signing out', async () => {
    const { client, user } = renderCertificates();

    await screen.findByRole('heading', {
      name: certificate.courseTitleSnapshot,
    });
    expect(client.getQueryData(certificateListQueryKey(first.id))).toEqual([
      certificate,
    ]);
    await user.click(screen.getByRole('button', { name: 'Switch account' }));
    expect(
      screen.queryByText(certificate.courseTitleSnapshot),
    ).not.toBeInTheDocument();
    await screen.findByRole('heading', {
      name: "You haven't earned any certificates yet.",
    });
    expect(
      client.getQueryData(certificateListQueryKey(first.id)),
    ).toBeUndefined();
    expect(client.getQueryData(certificateListQueryKey(second.id))).toEqual([]);
    expect(mockRequest).toHaveBeenCalledWith(
      '/me/certificates',
      'second-token',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );

    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(
      await screen.findByRole('heading', { name: 'Sign in' }),
    ).toBeVisible();
    expect(
      client.getQueryData(certificateListQueryKey(second.id)),
    ).toBeUndefined();
  });

  it('aborts the former owner’s pending PDF and rejects details for another account', async () => {
    let resolvePdf: (pdf: Blob) => void = () => undefined;
    let downloadSignal: AbortSignal | null | undefined;
    const pdf = new Promise<Blob>((resolve) => {
      resolvePdf = resolve;
    });
    const createObjectURL = vi.fn();
    vi.stubGlobal(
      'URL',
      Object.assign(class extends URL {}, { createObjectURL }),
    );
    mockRequest.mockImplementation((path, token, options) => {
      if (path.endsWith('/pdf')) {
        downloadSignal = options?.signal;
        return pdf;
      }
      return baseRequest(path, token);
    });
    const { user } = renderCertificates('/learning/certificates/cert-1');

    await user.click(
      await screen.findByRole('button', { name: 'Download PDF' }),
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Preparing your download',
    );
    await user.click(screen.getByRole('button', { name: 'Switch account' }));
    expect(downloadSignal?.aborted).toBe(true);
    await act(async () =>
      resolvePdf(new Blob([], { type: 'application/pdf' })),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Certificate not found.',
    );
    expect(screen.queryByText(first.displayName)).not.toBeInTheDocument();
    expect(createObjectURL).not.toHaveBeenCalled();
  });
});
