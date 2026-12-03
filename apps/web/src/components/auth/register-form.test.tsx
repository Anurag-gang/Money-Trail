import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RegisterForm } from "@/components/auth/register-form";

const routerMock = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => routerMock,
}));

const session = {
  accessToken: "token-new",
  tokenType: "Bearer",
  expiresIn: 3600,
  user: {
    id: "22222222-2222-2222-2222-222222222222",
    username: "new.analyst",
    email: "analyst@example.test",
    fullName: null,
    role: "ANALYST",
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

async function fillForm(
  user: ReturnType<typeof userEvent.setup>,
  overrides: { password?: string; confirmPassword?: string } = {},
) {
  await user.type(screen.getByLabelText("Username"), "new.analyst");
  await user.type(screen.getByLabelText("Work email"), "analyst@example.test");
  await user.type(
    screen.getByLabelText("Password"),
    overrides.password ?? "long-enough-pass",
  );
  await user.type(
    screen.getByLabelText("Confirm password"),
    overrides.confirmPassword ?? overrides.password ?? "long-enough-pass",
  );
}

beforeEach(() => {
  window.localStorage.clear();
  routerMock.push.mockClear();
});

describe("RegisterForm", () => {
  it("rejects mismatched passwords before calling the API", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();

    render(<RegisterForm />);
    await fillForm(user, { confirmPassword: "different-pass" });
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByText("Passwords do not match.")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a username with unsupported characters", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();

    render(<RegisterForm />);
    await user.type(screen.getByLabelText("Username"), "bad name!");
    await user.type(screen.getByLabelText("Work email"), "analyst@example.test");
    await user.type(screen.getByLabelText("Password"), "long-enough-pass");
    await user.type(screen.getByLabelText("Confirm password"), "long-enough-pass");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(
      await screen.findByText("Use letters, digits, '.', '_' or '-' only."),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("registers, stores the session and opens the workspace", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(session));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();

    render(<RegisterForm />);
    await fillForm(user);
    await user.click(screen.getByRole("button", { name: "Create account" }));

    await waitFor(() => expect(routerMock.push).toHaveBeenCalledWith("/dashboard"));

    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse(init.body)).toEqual({
      username: "new.analyst",
      email: "analyst@example.test",
      password: "long-enough-pass",
    });
    expect(window.localStorage.getItem("moneytrail.session")).toContain("token-new");
  });

  it("shows server-side field errors on conflict", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            detail: "Username already exists",
            fieldErrors: { username: "This username is taken" },
          },
          409,
        ),
      ),
    );
    const user = userEvent.setup();

    render(<RegisterForm />);
    await fillForm(user);
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByText("This username is taken")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Username already exists");
  });
});
