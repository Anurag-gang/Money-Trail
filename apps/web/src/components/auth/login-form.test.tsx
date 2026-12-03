import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { LoginForm } from "@/components/auth/login-form";

const routerMock = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => routerMock,
}));

const session = {
  accessToken: "token-abc",
  tokenType: "Bearer",
  expiresIn: 3600,
  user: {
    id: "11111111-1111-1111-1111-111111111111",
    username: "investigator",
    email: "investigator@example.test",
    fullName: "Ivy Investigator",
    role: "INVESTIGATOR",
    isActive: true,
    lastLoginAt: null,
    createdAt: "2026-01-01T00:00:00Z",
  },
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  window.localStorage.clear();
  routerMock.push.mockClear();
  routerMock.refresh.mockClear();
});

describe("LoginForm", () => {
  it("stores the session and opens the workspace on success", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(session));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();

    render(<LoginForm />);

    await user.type(screen.getByLabelText("Username or email"), "investigator");
    await user.type(screen.getByLabelText("Password"), "secret-pass");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => expect(routerMock.push).toHaveBeenCalledWith("/dashboard"));

    const stored = JSON.parse(
      window.localStorage.getItem("moneytrail.session") ?? "null",
    );
    expect(stored.accessToken).toBe("token-abc");
    expect(stored.user.username).toBe("investigator");
  });

  it("shows a ProblemDetail message when the API rejects the login", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({ detail: "Invalid username or password" }, 401),
      ),
    );
    const user = userEvent.setup();

    render(<LoginForm />);

    await user.type(screen.getByLabelText("Username or email"), "investigator");
    await user.type(screen.getByLabelText("Password"), "wrong-pass");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Invalid username or password",
    );
    expect(routerMock.push).not.toHaveBeenCalled();
    expect(window.localStorage.getItem("moneytrail.session")).toBeNull();
  });

  it("blocks submission when both fields are empty", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();

    render(<LoginForm />);
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Enter your username or email and password.",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
