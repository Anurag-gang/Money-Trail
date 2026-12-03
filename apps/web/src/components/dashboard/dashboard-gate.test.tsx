import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DashboardGate } from "@/components/dashboard/dashboard-gate";
import type { DashboardSummaryResponse } from "@/lib/api";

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

const summary: DashboardSummaryResponse = {
  totalTransactions: 1240,
  flaggedTransactions: 37,
  highRiskAccounts: 8,
  activeInvestigations: 3,
  totalVolume: 9876543.21,
  averageRiskScore: 42.6,
  detectionDistribution: { RULE: 22, ML: 15 },
  transactionVelocity: 14.5,
  recentAlerts: [
    {
      id: "alert-1",
      message: "Unusual cash-out pattern",
      severity: "HIGH",
    },
  ],
  systemHealth: {
    database: "UP",
    kafka: "UP",
    redis: "UP",
    graphStore: "UP",
  },
};

class FakeEventSource {
  static instances: FakeEventSource[] = [];

  readonly url: string;
  closed = false;
  private readonly listeners = new Map<string, Set<EventListener>>();

  constructor(url: string | URL) {
    this.url = String(url);
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: EventListener): void {
    const listeners = this.listeners.get(type) ?? new Set<EventListener>();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(type: string, listener: EventListener): void {
    this.listeners.get(type)?.delete(listener);
  }

  emit(type: string, data: string): void {
    const event = new MessageEvent(type, { data });
    this.listeners.get(type)?.forEach((listener) => listener(event));
  }

  close(): void {
    this.closed = true;
  }
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function signIn() {
  window.localStorage.setItem("moneytrail.session", JSON.stringify(storedSession));
}

function renderDashboard() {
  return render(
    <main>
      <DashboardGate />
    </main>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  FakeEventSource.instances = [];
  routerMock.push.mockClear();
  routerMock.replace.mockClear();
  routerMock.refresh.mockClear();
  vi.stubGlobal("EventSource", FakeEventSource);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("DashboardGate", () => {
  it("loads KPI cards from the authenticated dashboard summary endpoint", async () => {
    signIn();
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(summary));
    vi.stubGlobal("fetch", fetchMock);

    renderDashboard();

    expect(await screen.findByText(/total transactions/i)).toBeInTheDocument();
    expect(screen.getByText("37")).toBeInTheDocument();
    expect(screen.getByText(/high-risk accounts/i)).toBeInTheDocument();
    expect(screen.getByText(/active investigations/i)).toBeInTheDocument();

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/api/v1/dashboard/summary");
    expect(url).toContain("window=24h");
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer token-abc",
    );
  });

  it("re-queries the summary when the range button changes", async () => {
    signIn();
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(summary));
    vi.stubGlobal("fetch", fetchMock);

    renderDashboard();
    expect(await screen.findByText(/total transactions/i)).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /range/i }));

    await waitFor(() => {
      const urls = fetchMock.mock.calls.map((call) => String(call[0]));
      expect(urls.some((url) => url.includes("window=7d"))).toBe(true);
    });
    expect(screen.getByRole("button", { name: /7d/i })).toBeInTheDocument();
  });

  it("renders a sized chart and the command center panels", async () => {
    signIn();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(summary)));

    const { container } = renderDashboard();
    expect(await screen.findByText(/total transactions/i)).toBeInTheDocument();

    const chart = screen.getByRole("img", {
      name: /transaction detection/i,
    });
    expect(Number(chart.getAttribute("width"))).toBeGreaterThan(50);
    expect(Number(chart.getAttribute("height"))).toBeGreaterThan(50);
    expect(container.querySelector("main svg")).toBe(chart);

    expect(screen.getByText(/recent alerts/i)).toBeInTheDocument();
    expect(screen.getByText(/network activity/i)).toBeInTheDocument();
    expect(screen.getByText(/system health/i)).toBeInTheDocument();
    expect(screen.getByText(/unusual cash-out pattern/i)).toBeInTheDocument();
  });

  it("reflects transaction events received over the authenticated SSE stream", async () => {
    signIn();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(summary)));

    const { container } = renderDashboard();
    expect(await screen.findByText(/total transactions/i)).toBeInTheDocument();
    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));

    expect(FakeEventSource.instances[0].url).toContain(
      "/api/v1/stream/events?access_token=token-abc",
    );
    FakeEventSource.instances[0].emit(
      "transaction.synthetic",
      JSON.stringify({
        eventId: "evt-live-1",
        type: "transaction.synthetic",
        aggregateId: "tx-live-1",
        severity: "info",
        payload: { amount: 88000, isFlagged: true },
      }),
    );

    await waitFor(() => {
      expect(container.textContent).toMatch(/live update/i);
      expect(container.textContent).toContain("tx-live-1");
    });
  });
});
