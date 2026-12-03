import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  describeApiError,
  exportTransactions,
  getDashboardSummary,
  getSimulation,
  getTransaction,
  importDataset,
  importTransactions,
  listTransactions,
  login,
  pauseSimulation,
  register,
  resumeSimulation,
  startSimulation,
  stopSimulation,
  streamEventsUrl,
  type PageResponse,
  type TransactionResponse,
} from "@/lib/api";

const session = {
  accessToken: "token-123",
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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("auth api client", () => {
  it("posts login credentials and returns the session", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(session));
    vi.stubGlobal("fetch", fetchMock);

    const result = await login({
      usernameOrEmail: "investigator",
      password: "secret-pass",
    });

    expect(result.accessToken).toBe("token-123");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://localhost:8081/api/v1/auth/login");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({
      usernameOrEmail: "investigator",
      password: "secret-pass",
    });
  });

  it("surfaces ProblemDetail messages and field errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            title: "Unauthorized",
            detail: "Invalid username or password",
            fieldErrors: { password: "Invalid credentials" },
          },
          401,
        ),
      ),
    );

    await expect(
      login({ usernameOrEmail: "nobody", password: "wrong-pass" }),
    ).rejects.toMatchObject({
      status: 401,
      message: "Invalid username or password",
      fieldErrors: { password: "Invalid credentials" },
    });
  });

  it("reports an unreachable API as a status 0 ApiError", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("failed")));

    await expect(
      login({ usernameOrEmail: "investigator", password: "secret-pass" }),
    ).rejects.toBeInstanceOf(ApiError);

    await expect(
      login({ usernameOrEmail: "investigator", password: "secret-pass" }),
    ).rejects.toMatchObject({
      status: 0,
      message: "The API is unreachable. Confirm the core service is running.",
    });
  });

  it("omits an empty optional full name when registering", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(session));
    vi.stubGlobal("fetch", fetchMock);

    await register({
      username: "new.analyst",
      email: "analyst@example.test",
      password: "long-enough-pass",
    });

    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse(init.body)).toEqual({
      username: "new.analyst",
      email: "analyst@example.test",
      password: "long-enough-pass",
    });
  });

  it("describes unknown errors without leaking internals", () => {
    expect(describeApiError(new ApiError(500, "Server exploded"))).toBe(
      "Server exploded",
    );
    expect(describeApiError("nope")).toBe("Something went wrong. Try again.");
  });
});

const transaction: TransactionResponse = {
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
  description: null,
  createdAt: "2026-01-01T12:30:01Z",
};

const page: PageResponse<TransactionResponse> = {
  content: [transaction],
  page: 0,
  size: 25,
  totalElements: 1,
  totalPages: 1,
  first: true,
  last: true,
};

describe("transactions api client", () => {
  it("builds a filtered, sorted, paginated list request", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(page));
    vi.stubGlobal("fetch", fetchMock);

    const result = await listTransactions(
      {
        search: "acme",
        status: "",
        txType: "TRANSFER",
        flagged: false,
        page: 2,
        size: 25,
        sort: "amount",
        direction: "asc",
      },
      "token-123",
    );

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "http://localhost:8081/api/v1/transactions?search=acme&txType=TRANSFER&flagged=false&page=2&size=25&sort=amount&direction=asc",
    );
    expect(init.headers.Authorization).toBe("Bearer token-123");
    expect(result.totalElements).toBe(1);
  });

  it("fetches a single transaction by id", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(transaction));
    vi.stubGlobal("fetch", fetchMock);

    const result = await getTransaction("tx-1", "token-123");

    expect(fetchMock.mock.calls[0][0]).toBe(
      "http://localhost:8081/api/v1/transactions/tx-1",
    );
    expect(result.id).toBe("tx-1");
  });

  it("surfaces API problem details as ApiError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({ detail: "Transaction not found" }, 404),
      ),
    );

    await expect(getTransaction("missing", "token-123")).rejects.toMatchObject({
      status: 404,
      message: "Transaction not found",
    });
  });

  it("downloads CSV exports with the server filename", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("id,amount\ntx-1,10.00\n", {
        status: 200,
        headers: {
          "content-type": "text/csv",
          "content-disposition": 'attachment; filename="ledger-2026.csv"',
        },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await exportTransactions(
      { search: "acme", page: 3, size: 25, sort: "amount" },
      "token-123",
    );

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "http://localhost:8081/api/v1/transactions/export?search=acme&sort=amount",
    );
    expect(init.headers.Accept).toBe("text/csv");
    expect(result.filename).toBe("ledger-2026.csv");
    expect(await result.blob.text()).toContain("tx-1");
  });

  it("uploads a CSV import as multipart form data", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ imported: 2, skipped: 0, failed: 0, errors: [] }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const file = new File(["id,amount\n"], "ledger.csv", { type: "text/csv" });
    const result = await importTransactions(file, "token-123");

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://localhost:8081/api/v1/transactions/import");
    expect(init.method).toBe("POST");
    expect(init.body).toBeInstanceOf(FormData);
    expect(init.headers.Authorization).toBe("Bearer token-123");
    expect(init.headers["Content-Type"]).toBeUndefined();
    expect((init.body as FormData).get("file")).toBe(file);
    expect(result.imported).toBe(2);
  });

  it("attaches an optional AMLSim alerts file to dataset imports", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ imported: 5, skipped: 1, failed: 0, errors: [] }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const file = new File(["TXN_ID\n"], "amlsim.csv", { type: "text/csv" });
    const alerts = new File(["ACCOUNT_ID\n"], "alerts.csv", { type: "text/csv" });
    await importDataset("AMLSIM", file, "token-123", alerts);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "http://localhost:8081/api/v1/transactions/import/dataset",
    );
    const body = init.body as FormData;
    expect(body.get("format")).toBe("AMLSIM");
    expect(body.get("file")).toBe(file);
    expect(body.get("alerts")).toBe(alerts);
  });
});

const simulation = {
  simulationId: "sim-1",
  status: "COMPLETED",
  scenario: "money_mule_network",
  seed: 42,
  accountCount: 25,
  txCount: 100,
  generatedCount: 100,
  suspiciousPct: 20,
  speed: 1,
  startedAt: "2026-01-01T00:00:00Z",
  completedAt: "2026-01-01T00:00:05Z",
};

describe("simulation api client", () => {
  it("starts a deterministic simulation run with the bearer token", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(simulation, 201));
    vi.stubGlobal("fetch", fetchMock);

    const result = await startSimulation(
      {
        accountCount: 25,
        txCount: 100,
        suspiciousPct: 20,
        scenario: "money_mule_network",
        seed: 42,
      },
      "token-123",
    );

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://localhost:8081/api/v1/simulations/start");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer token-123");
    expect(JSON.parse(init.body)).toEqual({
      accountCount: 25,
      txCount: 100,
      suspiciousPct: 20,
      scenario: "money_mule_network",
      seed: 42,
    });
    expect(result.simulationId).toBe("sim-1");
  });

  it("reads and transitions a simulation through pause, resume and stop", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ ...simulation, status: "RUNNING" }))
      .mockResolvedValueOnce(jsonResponse({ ...simulation, status: "PAUSED" }))
      .mockResolvedValueOnce(jsonResponse({ ...simulation, status: "RUNNING" }))
      .mockResolvedValueOnce(jsonResponse({ ...simulation, status: "STOPPED" }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getSimulation("sim-1", "token-123")).resolves.toMatchObject({
      status: "RUNNING",
    });
    await expect(pauseSimulation("sim-1", "token-123")).resolves.toMatchObject({
      status: "PAUSED",
    });
    await expect(resumeSimulation("sim-1", "token-123")).resolves.toMatchObject({
      status: "RUNNING",
    });
    await expect(stopSimulation("sim-1", "token-123")).resolves.toMatchObject({
      status: "STOPPED",
    });

    const urls = fetchMock.mock.calls.map(([url]) => url);
    expect(urls).toEqual([
      "http://localhost:8081/api/v1/simulations/sim-1",
      "http://localhost:8081/api/v1/simulations/sim-1/pause",
      "http://localhost:8081/api/v1/simulations/sim-1/resume",
      "http://localhost:8081/api/v1/simulations/sim-1/stop",
    ]);
  });
});

describe("dashboard api client", () => {
  it("loads the summary for a selected window", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        totalTransactions: 10,
        flaggedTransactions: 2,
        highRiskAccounts: 1,
        activeInvestigations: 1,
        totalVolume: 125000,
        averageRiskScore: 42.5,
        detectionDistribution: { LOW: 6, MEDIUM: 2, HIGH: 2 },
        transactionVelocity: 0.5,
        recentAlerts: [],
        systemHealth: {
          database: "UP",
          kafka: "CONFIGURED",
          redis: "UP",
          graphStore: "UP",
        },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await getDashboardSummary({ window: "7d" }, "token-123");

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "http://localhost:8081/api/v1/dashboard/summary?window=7d",
    );
    expect(init.headers.Authorization).toBe("Bearer token-123");
    expect(result.totalTransactions).toBe(10);
    expect(result.systemHealth.database).toBe("UP");
  });

  it("normalizes backend alert titles into dashboard alert messages", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        totalTransactions: 10,
        flaggedTransactions: 2,
        highRiskAccounts: 1,
        activeInvestigations: 1,
        totalVolume: 125000,
        averageRiskScore: 42.5,
        detectionDistribution: { LOW: 6, MEDIUM: 2, HIGH: 2 },
        transactionVelocity: 0.5,
        recentAlerts: [
          {
            id: "alert-7",
            title: "Unusual cash-out pattern",
            severity: "HIGH",
          },
        ],
        systemHealth: {
          database: "UP",
          kafka: "CONFIGURED",
          redis: "UP",
          graphStore: "UP",
        },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await getDashboardSummary({ window: "24h" }, "token-123");

    expect(result.recentAlerts).toEqual([
      {
        id: "alert-7",
        message: "Unusual cash-out pattern",
        severity: "HIGH",
      },
    ]);
  });

  it("builds a stream URL with the access_token query parameter", () => {
    expect(streamEventsUrl("token-123")).toBe(
      "http://localhost:8081/api/v1/stream/events?access_token=token-123",
    );
  });
});
