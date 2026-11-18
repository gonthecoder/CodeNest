import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CheckoutSuccessPage } from '../courses/CheckoutSuccessPage';
import { googleErrorMessage } from './auth-shared';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { GoogleCallbackPage } from './pages/GoogleCallbackPage';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { VerifyEmailPage } from './pages/VerifyEmailPage';

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  register: vi.fn(),
  signIn: vi.fn(),
  setSession: vi.fn(),
}));

vi.mock('../../api', () => ({
  request: mocks.request,
  apiUrl: (path: string) => `http://api.test${path}`,
}));

vi.mock('../../auth', () => ({
  useAuth: () => ({
    token: 'access-token',
    register: mocks.register,
    signIn: mocks.signIn,
    setSession: mocks.setSession,
  }),
}));

function LocationProbe() {
  return <output data-testid="location">{useLocation().pathname}</output>;
}

const renderPage = (children: ReactNode, entry = '/') => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        {children}
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

describe('authentication pages', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    window.history.replaceState(null, '', '/');
  });

  afterEach(cleanup);

  it('waits for backend confirmation before linking to the paid course', async () => {
    let status = 'pending';
    mocks.request.mockImplementation(async () => ({
      status,
      enrolled: true,
      courseId: 'course-1',
    }));
    renderPage(
      <CheckoutSuccessPage />,
      '/checkout/success?session_id=CN-order&outcome=success',
    );
    expect(
      await screen.findByRole(
        'link',
        { name: 'Back to course' },
        { timeout: 3000 },
      ),
    ).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Start course' })).toBeNull();
    status = 'paid';
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(
      await screen.findByRole('link', { name: 'Start course' }),
    ).toHaveAttribute('href', '/courses/course-1/learn');
  });

  it('resumes the same URL and confirms cancellation through the backend', async () => {
    const checkoutUrl = 'https://pay-sandbox.sepay.vn/v1/checkout';
    const pending = {
      enrolled: false,
      courseId: 'course-1',
      checkoutUrl,
      status: 'pending',
    };
    const cancel = vi.fn().mockResolvedValueOnce(pending).mockResolvedValue({
      status: 'cancelled',
      enrolled: false,
      courseId: 'course-1',
    });
    mocks.request.mockImplementation(async (path: string) =>
      path.endsWith('/cancel') ? cancel() : pending,
    );
    renderPage(
      <CheckoutSuccessPage />,
      '/checkout/success?session_id=CN-order&outcome=cancel',
    );
    expect(
      await screen.findByRole(
        'link',
        { name: 'Continue to SePay' },
        { timeout: 3000 },
      ),
    ).toHaveAttribute('href', checkoutUrl);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel order' }));
    expect(await screen.findByText(/SePay is still verifying/)).toBeVisible();
    expect(mocks.request).toHaveBeenCalledWith(
      '/payments/checkout/CN-order/cancel',
      'access-token',
      { method: 'POST' },
    );
    await userEvent.click(screen.getByRole('button', { name: 'Cancel order' }));
    expect(
      await screen.findByRole('heading', { name: 'Order cancelled' }),
    ).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'Back to course' }),
    ).toHaveAttribute('href', '/courses/course-1');
    expect(
      screen.queryByRole('link', { name: 'Continue to SePay' }),
    ).toBeNull();
    expect(screen.queryByRole('link', { name: 'Start course' })).toBeNull();
  });

  it('lands on My Learning after password sign-in', async () => {
    mocks.signIn.mockResolvedValueOnce(undefined);
    mocks.request.mockResolvedValue({ google: false, smtp: true });
    renderPage(<LoginPage />);
    await userEvent.type(
      screen.getByLabelText('Email'),
      'learner@example.test',
    );
    await userEvent.type(screen.getByLabelText('Password'), 'strong-password');
    await userEvent.click(screen.getByRole('button', { name: /Sign in/ }));
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent('/learning'),
    );
  });

  it('lands on My Learning after the Google callback establishes the session', async () => {
    window.history.replaceState(
      null,
      '',
      '/auth/callback#access_token=callback-token',
    );
    const user = { id: 'tutor-1', displayName: 'Tutor', role: 'tutor' };
    mocks.request.mockResolvedValue(user);
    renderPage(<GoogleCallbackPage />);
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent('/learning'),
    );
    expect(mocks.setSession).toHaveBeenCalledWith('callback-token', user);
    expect(window.location.hash).toBe('');
  });

  it('explains the starting level and sends both selections to Google', async () => {
    mocks.request.mockResolvedValue({ google: true, smtp: true });
    renderPage(<RegisterPage />);
    const user = userEvent.setup();
    const level = screen.getByRole('combobox', {
      name: 'Self-reported programming level',
    });
    expect(level).toHaveAccessibleDescription(
      'This is your starting level based on your own experience. CodeNest may offer skill assessments to help evaluate your abilities later.',
    );
    expect(level).toHaveValue('beginner');

    await user.selectOptions(screen.getByLabelText('I am joining as'), 'tutor');
    await user.selectOptions(level, 'intermediate');

    expect(
      await screen.findByRole('link', {
        name: 'Continue with Google as Tutor',
      }),
    ).toHaveAttribute(
      'href',
      'http://api.test/auth/google?requestedRole=tutor&skillLevel=intermediate',
    );
  });

  it('starts Google sign-in without registration preferences', async () => {
    mocks.request.mockResolvedValue({ google: true, smtp: true });
    renderPage(<LoginPage />);

    expect(
      await screen.findByRole('link', { name: 'Continue with Google' }),
    ).toHaveAttribute('href', 'http://api.test/auth/google');
  });

  it('reveals resend only after an unverified account tries to sign in', async () => {
    mocks.request.mockImplementation((path: string) =>
      Promise.resolve(
        path === '/auth/capabilities'
          ? { google: false, smtp: true }
          : {
              message:
                'If this account needs verification, a new email will be sent.',
            },
      ),
    );
    mocks.signIn.mockRejectedValue(
      new Error('Verify your email before signing in.'),
    );
    renderPage(<LoginPage />);
    const user = userEvent.setup();

    expect(
      screen.queryByRole('button', { name: 'Resend verification email' }),
    ).not.toBeInTheDocument();

    await user.type(screen.getByLabelText('Email'), 'student@example.test');
    await user.type(screen.getByLabelText('Password'), 'strong-password');
    await user.click(screen.getByRole('button', { name: /Sign in/ }));

    const resend = await screen.findByRole('button', {
      name: 'Resend verification email',
    });
    await user.click(resend);

    expect(mocks.request).toHaveBeenCalledWith(
      '/auth/resend-verification',
      null,
      {
        method: 'POST',
        body: JSON.stringify({ email: 'student@example.test' }),
      },
    );
  });

  it('links sign-in users to password recovery', async () => {
    mocks.request.mockResolvedValue({ google: false, smtp: true });
    renderPage(<LoginPage />);

    expect(
      screen.getByRole('link', { name: 'Forgot password?' }),
    ).toHaveAttribute('href', '/forgot-password');
  });

  it('requests a password reset without exposing account existence', async () => {
    mocks.request.mockResolvedValue({
      message:
        'If an active password account exists for this email, a reset link will be sent.',
    });
    renderPage(<ForgotPasswordPage />);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText('Email'), 'student@example.test');
    await user.click(screen.getByRole('button', { name: /Send reset link/ }));

    expect(mocks.request).toHaveBeenCalledWith('/auth/forgot-password', null, {
      method: 'POST',
      body: JSON.stringify({ email: 'student@example.test' }),
    });
    expect(
      await screen.findByText(/If an active password account exists/),
    ).toBeInTheDocument();
  });

  it('clears the reset token from the address bar and submits matching passwords', async () => {
    window.history.replaceState(
      null,
      '',
      '/reset-password?token=signed-reset-token',
    );
    mocks.request.mockResolvedValue({
      message: 'Your password has been reset. You can now sign in.',
    });
    renderPage(<ResetPasswordPage />);
    const user = userEvent.setup();

    await user.type(
      screen.getByLabelText('New password'),
      'new-strong-password',
    );
    await user.type(
      screen.getByLabelText('Confirm new password'),
      'new-strong-password',
    );
    await user.click(screen.getByRole('button', { name: /Update password/ }));

    expect(window.location.pathname).toBe('/reset-password');
    expect(window.location.search).toBe('');
    expect(mocks.request).toHaveBeenCalledWith('/auth/reset-password', null, {
      method: 'POST',
      body: JSON.stringify({
        token: 'signed-reset-token',
        password: 'new-strong-password',
      }),
    });
    expect(
      await screen.findByRole('heading', { name: 'Password updated' }),
    ).toBeInTheDocument();
  });

  it('keeps mismatched password confirmation on the client', async () => {
    window.history.replaceState(
      null,
      '',
      '/reset-password?token=signed-reset-token',
    );
    renderPage(<ResetPasswordPage />);
    const user = userEvent.setup();

    await user.type(
      screen.getByLabelText('New password'),
      'new-strong-password',
    );
    await user.type(
      screen.getByLabelText('Confirm new password'),
      'different-password',
    );
    await user.click(screen.getByRole('button', { name: /Update password/ }));

    expect(
      await screen.findByText('The password confirmation does not match.'),
    ).toBeInTheDocument();
    expect(mocks.request).not.toHaveBeenCalled();
  });

  it('keeps a clear sign-in recovery path when verification delivery fails', async () => {
    mocks.request.mockResolvedValue({ google: true, smtp: true });
    mocks.register.mockResolvedValue({
      message:
        'Your account was created, but the verification email could not be sent.',
      verificationDelivery: 'failed',
    });
    renderPage(<RegisterPage />);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText('Display name'), 'Student');
    await user.type(screen.getByLabelText('Email'), 'student@example.test');
    await user.type(screen.getByLabelText(/Password/), 'strong-password');
    const level = screen.getByRole('combobox', {
      name: 'Self-reported programming level',
    });
    await user.selectOptions(level, 'advanced');
    await user.click(screen.getByRole('button', { name: /Create account/ }));

    expect(
      await screen.findByText(/verification email could not be sent/),
    ).toBeInTheDocument();
    expect(mocks.register).toHaveBeenCalledWith({
      displayName: 'Student',
      email: 'student@example.test',
      password: 'strong-password',
      requestedRole: 'student',
      skillLevel: 'advanced',
    });
    expect(
      screen.getByRole('link', { name: 'Return to sign in' }),
    ).toHaveAttribute('href', '/login');
    expect(screen.getByLabelText('Display name')).toHaveValue('');
    expect(level).toHaveValue('beginner');
    expect(
      screen.queryByText(/Cannot read properties of null/),
    ).not.toBeInTheDocument();
  });

  it('removes the verification token from the address bar before submitting it', async () => {
    window.history.replaceState(null, '', '/verify-email?token=signed-token');
    mocks.request.mockResolvedValue({ message: 'Email verified.' });

    renderPage(<VerifyEmailPage />);

    await waitFor(() =>
      expect(mocks.request).toHaveBeenCalledWith(
        '/auth/verify-email',
        null,
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ token: 'signed-token' }),
        }),
      ),
    );
    expect(window.location.pathname).toBe('/verify-email');
    expect(window.location.search).toBe('');
  });

  it('shows a safe Google error and clears it from the address bar', async () => {
    window.history.replaceState(
      null,
      '',
      '/auth/callback?error=account_requires_password',
    );

    renderPage(<GoogleCallbackPage />);

    expect(
      await screen.findByText(
        'This account must be accessed with its existing email and password.',
      ),
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe('/auth/callback');
    expect(window.location.search).toBe('');
    expect(
      screen.getByRole('link', { name: 'Return to sign in' }),
    ).toBeVisible();
  });

  it.each([false, true])(
    'shows sign-in recovery when callback credentials are unusable (token=%s)',
    async (hasToken) => {
      window.history.replaceState(
        null,
        '',
        hasToken
          ? '/auth/callback#access_token=invalid-token'
          : '/auth/callback',
      );
      mocks.request.mockRejectedValue(new Error('Session unavailable'));
      renderPage(<GoogleCallbackPage />);
      expect(await screen.findByRole('alert')).toHaveTextContent(
        hasToken
          ? 'Session unavailable'
          : 'Google did not return an access token.',
      );
      expect(
        screen.getByRole('link', { name: 'Return to sign in' }),
      ).toHaveAttribute('href', '/login');
      expect(mocks.setSession).not.toHaveBeenCalled();
      expect(window.location.hash).toBe('');
    },
  );

  it.each([false, true])(
    'does not show a verification success icon for a failed link (token=%s)',
    async (hasToken) => {
      window.history.replaceState(
        null,
        '',
        hasToken ? '/verify-email?token=expired-token' : '/verify-email',
      );
      mocks.request.mockRejectedValue(
        new Error('This verification link has expired.'),
      );
      renderPage(<VerifyEmailPage />);
      expect(await screen.findByRole('alert')).toHaveTextContent(
        hasToken
          ? 'This verification link has expired.'
          : 'This verification link is missing a token.',
      );
      expect(document.querySelector('.empty-state > svg')).toBeNull();
      expect(
        screen.getByRole('link', { name: 'Go to sign in' }),
      ).toHaveAttribute('href', '/login');
    },
  );

  it('shows the Google email-delivery recovery action without leaking provider details', async () => {
    window.history.replaceState(
      null,
      '',
      '/auth/callback?error=email_verification_delivery_failed',
    );

    renderPage(<GoogleCallbackPage />);

    expect(
      await screen.findByText(/could not send the verification email/i),
    ).toBeInTheDocument();
    expect(window.location.search).toBe('');
    expect(
      screen.getByRole('link', { name: 'Try Google again' }),
    ).toHaveAttribute('href', 'http://api.test/auth/google');
  });

  it('explains that Google accounts still require CodeNest email verification', () => {
    expect(googleErrorMessage('email_verification_required')).toContain(
      'CodeNest verification link',
    );
  });

  it('uses a generic message for unknown Google error codes', () => {
    expect(googleErrorMessage('provider_detail_that_must_not_leak')).toBe(
      'Google sign-in could not be verified. Start the sign-in process again.',
    );
  });
});
