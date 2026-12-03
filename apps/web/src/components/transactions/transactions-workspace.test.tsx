import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TransactionsWorkspace } from "@/components/transactions/transactions-workspace";
import type { PageResponse, TransactionResponse } from "@/lib/api";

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
    username: "investigator",
    email: "investigator@example.test",
    fullName: "Ivy Investigator",
    role: "INVESTIGATOR",
    isActive: true,
    lastLoginAt: null,
    createdAt: "2026-01-01T00:00:00Z",
  },
};

const transactions: TransactionResponse[] = [
  {
    id: "tx-1",
    idempotencyKey: "idem-1",
    senderAccountId: "acc-1",
    senderAccountNumber: "SYNTH-ACC-001",
    receiverAccountId: "acc-2",
    receiverAccountNumber: "SYNTH-ACC-002",
    amount: 1250.5,
    currency: "USD",
    txType: "TRANSFER",
    channel: "SIMULATION",
    status: "COMPLETED",
    txTimestamp: "2026-01-01T12:30:00Z",
    riskScore: 12,
    isFlagged: false,
    isSynthetic: true,
    datasetSource: null,
    scenarioId: null,
    description: "Seed transfer",
    createdAt: "2026-01-01T12:30:01Z",
  },
  {
    id: "tx-2",
    idempotencyKey: "idem-2",
    senderAccountId: "acc-3",
    senderAccountNumber: "SYNTH-ACC-003",
    receiverAccountId: "acc-4",
    receiverAccountNumber: "SYNTH-ACC-004",
    amount: 98000,
    currency: "USD",
    txType: "CASH_OUT",
    channel: "DATASET_IMPORT",
    status: "FLAGGED",
    txTimestamp: "2026-01-02T08:00:00Z",
    riskScore: 90,
    isFlagged: true,
    isSynthetic: false,
    datasetSource: "PAYSIM",
    scenarioId: null,
    description: null,
    createdAt: "2026-01-02T08:00:01Z",
  },
];

const page: PageResponse<TransactionResponse> = {
  content: transactions,
  page: 0,
  size: 25,
  totalElements: 2,
  totalPages: 1,
  first: true,
  last: true,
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

describe("TransactionsWorkspace", () => {
  it("redirects to login when no session is stored", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    render(<TransactionsWorkspace />);

    await waitFor(() =>
      expect(routerMock.replace).toHaveBeenCalledWith("/login"),
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("loads the ledger with the default sort and renders rows", async () => {
    signIn();
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(page));
    vi.stubGlobal("fetch", fetchMock);

    render(<TransactionsWorkspace />);

    expect(await screen.findByText("SYNTH-ACC-001")).toBeInTheDocument();
    expect(screen.getByText("SYNTH-ACC-004")).toBeInTheDocument();
    expect(screen.getByText("$1,250.50")).toBeInTheDocument();
    expect(screen.getByText("$98,000.00")).toBeInTheDocument();
    expect(screen.getByText(/2 records/)).toBeInTheDocument();
    expect(screen.getByText(/Page 1 of 1/)).toBeInTheDocument();

    const [url] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "http://localhost:8081/api/v1/transactions?page=0&size=25&sort=txTimestamp&direction=desc",
    );
  });

  it("refetches with a new sort when a sortable header is clicked", async () => {
    signIn();
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(page));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();

    render(<TransactionsWorkspace />);
    await screen.findByText("SYNTH-ACC-001");

    await user.click(screen.getByRole("button", { name: "Amount" }));

    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([url]) =>
          String(url).includes("sort=amount&direction=asc"),
        ),
      ).toBe(true),
    );
  });

  it("opens the detail drawer from a row and closes on Escape", async () => {
    signIn();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(page)));
    const user = userEvent.setup();

    render(<TransactionsWorkspace />);
    await screen.findByText("SYNTH-ACC-001");

    await user.click(screen.getByLabelText("Open transaction tx-2"));

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("tx-2");
    expect(dialog).toHaveTextContent("PAYSIM");
    expect(dialog).toHaveTextContent("$98,000.00");

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("imports a CSV file and reports the result", async () => {
    signIn();
    const fetchMock = vi.fn().mockImplementation((input: string) => {
      if (String(input).includes("/import")) {
        return Promise.resolve(
          jsonResponse({ imported: 2, skipped: 1, failed: 0, errors: [] }),
        );
      }
      return Promise.resolve(jsonResponse(page));
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();

    render(<TransactionsWorkspace />);
    await screen.findByText("SYNTH-ACC-001");

    const file = new File(["id,amount\ntx-9,10\n"], "ledger.csv", {
      type: "text/csv",
    });
    await user.upload(screen.getByLabelText("CSV file to import"), file);

    expect(
      await screen.findByText("2 imported · 1 skipped · 0 failed"),
    ).toBeInTheDocument();

    const importCall = fetchMock.mock.calls.find(([url]) =>
      String(url).includes("/api/v1/transactions/import"),
    );
    expect(importCall).toBeTruthy();
    expect(importCall?.[1].method).toBe("POST");
    expect(importCall?.[1].body).toBeInstanceOf(FormData);
  });

  it("starts a simulation and labels the generated feed as synthetic", async () => {
    signIn();
    const fetchMock = vi.fn().mockImplementation((input: string) => {
      if (String(input).includes("/api/v1/simulations")) {
        return Promise.resolve(
          jsonResponse(
            {
              simulationId: "sim-1",
              status: "COMPLETED",
              scenario: "normal",
              seed: 42,
              accountCount: 10,
              txCount: 20,
              generatedCount: 20,
              suspiciousPct: 20,
              speed: 1,
              startedAt: "2026-01-01T00:00:00Z",
              completedAt: "2026-01-01T00:00:02Z",
            },
            201,
          ),
        );
      }
      return Promise.resolve(jsonResponse(page));
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();

    render(<TransactionsWorkspace />);
    await screen.findByText("SYNTH-ACC-001");

    await user.click(screen.getByRole("button", { name: /start simulation/i }));

    expect(await screen.findByText(/synthetic feed/i)).toBeInTheDocument();

    const simulationCall = fetchMock.mock.calls.find(([url]) =>
      String(url).includes("/api/v1/simulations"),
    );
    expect(simulationCall).toBeTruthy();
    expect(simulationCall?.[1].method).toBe("POST");
    expect(simulationCall?.[1].headers.Authorization).toBe("Bearer token-abc");
  });

  it("shows an error alert when the ledger request fails", async () => {
    signIn();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({ detail: "Ledger unavailable" }, 503),
      ),
    );

    render(<TransactionsWorkspace />);

    expect(
      await screen.findByText("Could not load transactions"),
    ).toBeInTheDocument();
    expect(screen.getByText("Ledger unavailable")).toBeInTheDocument();
  });
});
