import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NetworkWorkspace } from "@/components/network/network-workspace";
import type { NetworkGraphResponse } from "@/lib/api";

const routerMock = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => routerMock,
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const storedSession = {
  accessToken: "token-abc",
  tokenType: "Bearer",
  expiresIn: 3600,
  storedAt: Date.now(),
  user: {
    id: "11111111-1111-1111-1111-111111111111",
    username: "analyst",
    email: "analyst@example.test",
    fullName: "Ada Analyst",
    role: "ANALYST",
    isActive: true,
    lastLoginAt: null,
    createdAt: "2026-01-01T00:00:00Z",
  },
};

const graph: NetworkGraphResponse = {
  backend: "networkx",
  nodeCount: 3,
  edgeCount: 2,
  nodes: [
    {
      id: "acc-1",
      accountNumber: "ACCT-SRC-001",
      accountType: "CHECKING",
      riskScore: 12,
      riskTier: "LOW",
      synthetic: true,
      inDegree: 0,
      outDegree: 1,
      degree: 1,
    },
    {
      id: "acc-2",
      accountNumber: "ACCT-MID-002",
      accountType: "SAVINGS",
      riskScore: 82,
      riskTier: "HIGH",
      synthetic: true,
      inDegree: 1,
      outDegree: 1,
      degree: 2,
    },
    {
      id: "acc-3",
      accountNumber: "ACCT-DST-003",
      accountType: "BUSINESS",
      riskScore: 45,
      riskTier: "MEDIUM",
      synthetic: true,
      inDegree: 1,
      outDegree: 0,
      degree: 1,
    },
  ],
  edges: [
    {
      id: "edge-1",
      source: "ACCT-SRC-001",
      target: "ACCT-MID-002",
      senderAccountNumber: "ACCT-SRC-001",
      receiverAccountNumber: "ACCT-MID-002",
      amount: 10000,
      currency: "USD",
      txTimestamp: "2026-01-01T10:00:00Z",
      riskScore: 12,
      flagged: false,
      synthetic: true,
    },
    {
      id: "edge-2",
      source: "ACCT-MID-002",
      target: "ACCT-DST-003",
      senderAccountNumber: "ACCT-MID-002",
      receiverAccountNumber: "ACCT-DST-003",
      amount: 9500,
      currency: "USD",
      txTimestamp: "2026-01-01T11:00:00Z",
      riskScore: 82,
      flagged: true,
      synthetic: true,
    },
  ],
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function signIn() {
  window.localStorage.setItem(
    "moneytrail.session",
    JSON.stringify(storedSession),
  );
}

function graphFetchMock() {
  return vi.fn((input: RequestInfo | URL) => {
    const url = String(input);
    if (
      url.includes("/api/v1/network/graph") ||
      url.includes("/api/v1/network?")
    ) {
      return Promise.resolve(jsonResponse(graph));
    }
    return Promise.resolve(jsonResponse({ detail: "Not found" }, 404));
  });
}

beforeEach(() => {
  window.localStorage.clear();
  routerMock.push.mockClear();
  routerMock.replace.mockClear();
  routerMock.refresh.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("NetworkWorkspace", () => {
  it("redirects to login when no session is stored", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    render(<NetworkWorkspace />);

    await waitFor(() =>
      expect(routerMock.replace).toHaveBeenCalledWith("/login"),
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("loads the graph and opens an account drawer when a node is selected", async () => {
    signIn();
    vi.stubGlobal("fetch", graphFetchMock());

    render(<NetworkWorkspace />);

    expect(
      await screen.findByRole("img", { name: /network graph/i }),
    ).toBeInTheDocument();
    expect(screen.getByText("3 accounts")).toBeInTheDocument();
    expect(screen.getByText("2 transfers")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /ACCT-SRC-001/i }));

    const drawer = screen.getByRole("complementary", {
      name: /account details/i,
    });
    expect(within(drawer).getByText("ACCT-SRC-001")).toBeInTheDocument();
    expect(within(drawer).getByText("Risk score")).toBeInTheDocument();
    expect(within(drawer).getByText("Degree")).toBeInTheDocument();
  });

  it("re-queries the graph API when the account search changes", async () => {
    signIn();
    const fetchMock = graphFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    render(<NetworkWorkspace />);
    await screen.findByRole("img", { name: /network graph/i });
    fetchMock.mockClear();

    fireEvent.change(screen.getByPlaceholderText(/search accounts/i), {
      target: { value: "ACCT" },
    });

    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([input]) =>
          String(input).includes("search=ACCT"),
        ),
      ).toBe(true),
    );
  });

  it("supports zoom and suspicious highlighting controls", async () => {
    signIn();
    vi.stubGlobal("fetch", graphFetchMock());

    render(<NetworkWorkspace />);
    await screen.findByRole("img", { name: /network graph/i });

    expect(screen.getByText("100%")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /zoom in/i }));
    expect(screen.getByText("110%")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /zoom out/i }));
    expect(screen.getByText("100%")).toBeInTheDocument();

    const highlight = screen.getByRole("button", {
      name: /highlight suspicious/i,
    });
    expect(highlight).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(highlight);
    expect(highlight).toHaveAttribute("aria-pressed", "true");
  });

  it("expands the selected node through /api/v1/network", async () => {
    signIn();
    const fetchMock = graphFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    render(<NetworkWorkspace />);
    await screen.findByRole("img", { name: /network graph/i });

    fireEvent.click(screen.getByRole("button", { name: /ACCT-SRC-001/i }));
    fetchMock.mockClear();

    fireEvent.click(screen.getByRole("button", { name: /expand neighbors/i }));

    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([input]) =>
          String(input).includes("/api/v1/network?accountId=acc-1"),
        ),
      ).toBe(true),
    );
    expect(
      screen.getByRole("button", { name: /trace path/i }),
    ).toBeInTheDocument();
  });
});
