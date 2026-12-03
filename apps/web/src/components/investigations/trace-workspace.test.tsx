import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { TraceWorkspace } from "@/components/investigations/trace-workspace";
import type { TraceResponse } from "@/lib/api";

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

const traceResult: TraceResponse = {
  sourceAccount: "TRACE-A",
  targetAccount: "TRACE-C",
  maxDepth: 3,
  minAmount: 100,
  hopCount: 2,
  transactionCount: 2,
  grossVolume: 19500,
  uniqueTransactionSum: 19500,
  estimatedFundFlow: 9500,
  cycles: [["TRACE-A", "TRACE-B", "TRACE-A"]],
  intermediaries: [
    {
      id: "acc-b",
      accountNumber: "TRACE-B",
      accountType: "CHECKING",
      riskScore: 72,
      riskTier: "HIGH",
      synthetic: true,
      inDegree: 1,
      outDegree: 1,
      role: "INTERMEDIARY",
    },
  ],
  repeatedTransfers: [
    {
      senderAccount: "TRACE-A",
      receiverAccount: "TRACE-B",
      count: 2,
      totalAmount: 10000,
    },
  ],
  paths: [
    {
      accounts: ["TRACE-A", "TRACE-B", "TRACE-C"],
      amount: 9500,
    },
  ],
  nodes: [
    {
      id: "acc-a",
      accountNumber: "TRACE-A",
      accountType: "CHECKING",
      riskScore: 20,
      riskTier: "LOW",
      synthetic: true,
      inDegree: 1,
      outDegree: 1,
      role: "SOURCE",
    },
    {
      id: "acc-b",
      accountNumber: "TRACE-B",
      accountType: "CHECKING",
      riskScore: 72,
      riskTier: "HIGH",
      synthetic: true,
      inDegree: 1,
      outDegree: 1,
      role: "INTERMEDIARY",
    },
    {
      id: "acc-c",
      accountNumber: "TRACE-C",
      accountType: "BUSINESS",
      riskScore: 45,
      riskTier: "MEDIUM",
      synthetic: true,
      inDegree: 1,
      outDegree: 0,
      role: "TERMINAL",
    },
  ],
  edges: [
    {
      id: "edge-1",
      source: "TRACE-A",
      target: "TRACE-B",
      amount: 10000,
      currency: "USD",
      txTimestamp: "2026-01-01T10:00:00Z",
      riskScore: 20,
      flagged: false,
      synthetic: true,
    },
    {
      id: "edge-2",
      source: "TRACE-B",
      target: "TRACE-C",
      amount: 9500,
      currency: "USD",
      txTimestamp: "2026-01-01T11:00:00Z",
      riskScore: 72,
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

beforeEach(() => {
  window.localStorage.clear();
  routerMock.push.mockClear();
  routerMock.replace.mockClear();
  routerMock.refresh.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("TraceWorkspace", () => {
  it("redirects to login when no session is stored", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    render(<TraceWorkspace />);

    await waitFor(() =>
      expect(routerMock.replace).toHaveBeenCalledWith("/login"),
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("submits configurable filters and renders the traced chain and flow metrics", async () => {
    signIn();
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(traceResult));
    vi.stubGlobal("fetch", fetchMock);

    render(<TraceWorkspace />);

    fireEvent.change(screen.getByLabelText(/source account/i), {
      target: { value: "TRACE-A" },
    });
    fireEvent.change(screen.getByLabelText(/max hop depth/i), {
      target: { value: "3" },
    });
    fireEvent.change(screen.getByLabelText(/minimum amount/i), {
      target: { value: "100" },
    });
    fireEvent.click(screen.getByRole("button", { name: /run trace/i }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain("/api/v1/investigations/trace");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toMatchObject({
      sourceAccount: "TRACE-A",
      maxDepth: 3,
      minAmount: 100,
    });

    expect(await screen.findAllByText("TRACE-C")).not.toHaveLength(0);
    const summary = screen.getByRole("region", { name: /fund flow summary/i });
    expect(within(summary).getByText("Gross volume")).toBeInTheDocument();
    expect(
      within(summary).getByText("Unique transaction sum"),
    ).toBeInTheDocument();
    expect(within(summary).getByText("Estimated fund flow")).toBeInTheDocument();
    expect(within(summary).getAllByText("$19,500.00")).toHaveLength(2);
    expect(within(summary).getByText("$9,500.00")).toBeInTheDocument();
    expect(screen.getByText(/circular transfer/i)).toBeInTheDocument();
    expect(screen.getByText(/repeated transfer/i)).toBeInTheDocument();
  });

  it("attaches the current trace evidence to an investigation case", async () => {
    signIn();
    const fetchMock = vi.fn((...args: [RequestInfo | URL, RequestInit?]) => {
      const input = args[0];
      const url = String(input);
      if (url.includes("/api/v1/investigations/trace")) {
        return Promise.resolve(jsonResponse(traceResult));
      }
      if (url.includes("/api/v1/cases")) {
        return Promise.resolve(
          jsonResponse(
            {
              id: "case-1",
              caseId: "case-1",
              caseNumber: "CASE-ABC1234567",
              title: "Trace evidence",
              description: null,
              status: "OPEN",
              priority: "HIGH",
              synthetic: false,
              createdAt: "2026-01-01T12:00:00Z",
            },
            201,
          ),
        );
      }
      return Promise.resolve(jsonResponse({ detail: "Not found" }, 404));
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<TraceWorkspace />);

    fireEvent.change(screen.getByLabelText(/source account/i), {
      target: { value: "TRACE-A" },
    });
    fireEvent.click(screen.getByRole("button", { name: /run trace/i }));
    await screen.findAllByText("TRACE-C");

    fireEvent.click(
      screen.getByRole("button", { name: /attach evidence to case/i }),
    );

    expect(
      await screen.findByText(/CASE-ABC1234567/),
    ).toBeInTheDocument();
    const caseCall = fetchMock.mock.calls.find(([input]) =>
      String(input).includes("/api/v1/cases"),
    );
    expect(caseCall).toBeDefined();
    expect(JSON.parse(String(caseCall?.[1]?.body))).toMatchObject({
      title: expect.stringContaining("TRACE-A"),
      priority: "HIGH",
    });
  });

  it("shows an error when the trace request fails", async () => {
    signIn();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({ detail: "Source account not found" }, 404),
      ),
    );

    render(<TraceWorkspace />);

    fireEvent.change(screen.getByLabelText(/source account/i), {
      target: { value: "MISSING" },
    });
    fireEvent.click(screen.getByRole("button", { name: /run trace/i }));

    expect(
      await screen.findByText("Could not run the trace"),
    ).toBeInTheDocument();
    expect(screen.getByText("Source account not found")).toBeInTheDocument();
  });
});
