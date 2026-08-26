import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GoogleCallbackPage,
  RegisterPage,
  VerifyEmailPage,
  googleErrorMessage,
} from "./AuthPages";

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  register: vi.fn(),
  signIn: vi.fn(),
  setSession: vi.fn(),
}));

vi.mock("../../api", () => ({
  request: mocks.request,
  apiUrl: (path: string) => `http://api.test${path}`,
}));

vi.mock("../../auth", () => ({
  useAuth: () => ({
    register: mocks.register,
    signIn: mocks.signIn,
    setSession: mocks.setSession,
  }),
}));

const renderPage = (children: ReactNode) => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>,
  );
};

describe("authentication pages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, "", "/");
  });

  afterEach(cleanup);

  it("uses the selected registration role for Google onboarding", async () => {
    mocks.request.mockResolvedValue({ google: true, smtp: true });
    renderPage(<RegisterPage />);
    const user = userEvent.setup();

    await user.selectOptions(screen.getByLabelText("I am joining as"), "tutor");

    expect(
      await screen.findByRole("link", {
        name: "Continue with Google as Tutor",
      }),
    ).toHaveAttribute(
      "href",
      "http://api.test/auth/google?requestedRole=tutor",
    );
  });

  it("offers a resend recovery path when verification delivery fails", async () => {
    mocks.request.mockResolvedValue({ google: true, smtp: true });
    mocks.register.mockResolvedValue({
      message:
        "Your account was created, but the verification email could not be sent.",
      verificationDelivery: "failed",
    });
    renderPage(<RegisterPage />);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Display name"), "Student");
    await user.type(screen.getByLabelText("Email"), "student@example.test");
    await user.type(screen.getByLabelText(/Password/), "strong-password");
    await user.click(screen.getByRole("button", { name: /Create account/ }));

    expect(
      await screen.findByText(/verification email could not be sent/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Go to sign in and resend" }),
    ).toHaveAttribute("href", "/login");
    expect(screen.getByLabelText("Display name")).toHaveValue("");
    expect(screen.queryByText(/Cannot read properties of null/)).not.toBeInTheDocument();
  });

  it("removes the verification token from the address bar before submitting it", async () => {
    window.history.replaceState(null, "", "/verify-email?token=signed-token");
    mocks.request.mockResolvedValue({ message: "Email verified." });

    renderPage(<VerifyEmailPage />);

    await waitFor(() =>
      expect(mocks.request).toHaveBeenCalledWith(
        "/auth/verify-email",
        null,
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ token: "signed-token" }),
        }),
      ),
    );
    expect(window.location.pathname).toBe("/verify-email");
    expect(window.location.search).toBe("");
  });

  it("shows a safe Google error and clears it from the address bar", async () => {
    window.history.replaceState(
      null,
      "",
      "/auth/callback?error=account_requires_password",
    );

    renderPage(<GoogleCallbackPage />);

    expect(
      await screen.findByText(
        "This account must be accessed with its existing email and password.",
      ),
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe("/auth/callback");
    expect(window.location.search).toBe("");
    expect(screen.getByRole("link", { name: "Return to sign in" })).toBeVisible();
  });

  it("uses a generic message for unknown Google error codes", () => {
    expect(googleErrorMessage("provider_detail_that_must_not_leak")).toBe(
      "Google sign-in could not be verified. Start the sign-in process again.",
    );
  });
});
