export type AuthUser = {
  id: string;
  username: string;
  email: string;
  fullName: string | null;
  role: string;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
};

export type AuthSession = {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
  user: AuthUser;
};

export type LoginPayload = {
  usernameOrEmail: string;
  password: string;
};

export type RegisterPayload = {
  username: string;
  email: string;
  password: string;
  fullName?: string;
};

export class ApiError extends Error {
  readonly status: number;
  readonly fieldErrors: Record<string, string>;

  constructor(
    status: number,
    message: string,
    fieldErrors: Record<string, string> = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "") ??
  "http://localhost:8081";

const REQUEST_TIMEOUT_MS = 15_000;

type ProblemBody = {
  detail?: string;
  title?: string;
  fieldErrors?: Record<string, string>;
};

type RequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  token?: string;
  signal?: AbortSignal;
  headers?: Record<string, string>;
};

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, token, signal, headers = {} } = options;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const abortSignal = signal ?? controller.signal;

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: {
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: abortSignal,
    });
  } catch (error) {
    if (signal?.aborted) {
      throw error;
    }
    const message =
      error instanceof DOMException && error.name === "AbortError"
        ? "The API took too long to respond. Try again."
        : "The API is unreachable. Confirm the core service is running.";
    throw new ApiError(0, message);
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    throw await toApiError(response);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

async function toApiError(response: Response): Promise<ApiError> {
  let problem: ProblemBody = {};
  try {
    problem = (await response.json()) as ProblemBody;
  } catch {
    // Non-JSON error bodies are common from proxies; fall back to status text.
  }

  const message =
    problem.detail ??
    problem.title ??
    `Request failed with status ${response.status}.`;

  return new ApiError(response.status, message, problem.fieldErrors ?? {});
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, { method: "POST", body });
}

export type TransactionResponse = {
  id: string;
  idempotencyKey: string;
  senderAccountId: string;
  senderAccountNumber: string;
  receiverAccountId: string;
  receiverAccountNumber: string;
  amount: number | string;
  currency: string;
  txType: string;
  channel: string;
  status: string;
  txTimestamp: string;
  riskScore: number | string;
  isFlagged: boolean;
  isSynthetic: boolean;
  datasetSource: string | null;
  scenarioId: string | null;
  description: string | null;
  createdAt: string;
};

export type SimulationResponse = {
  simulationId: string;
  status: string;
  scenario: string;
  seed: number;
  accountCount: number;
  txCount: number;
  generatedCount: number;
  suspiciousPct: number;
  speed: number;
  startedAt: string;
  completedAt: string | null;
};

export type SimulationStartPayload = {
  accountCount: number;
  txCount: number;
  suspiciousPct: number;
  scenario: string;
  seed: number;
};

export type DashboardAlert = {
  id: string;
  message: string;
  severity: string;
};

export type DashboardSummaryResponse = {
  totalTransactions: number;
  flaggedTransactions: number;
  highRiskAccounts: number;
  activeInvestigations: number;
  totalVolume: number;
  averageRiskScore: number;
  detectionDistribution: Record<string, number>;
  transactionVelocity: number;
  recentAlerts: DashboardAlert[];
  systemHealth: {
    database: string;
    kafka: string;
    redis: string;
    graphStore: string;
  };
};

export type PageResponse<T> = {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  first: boolean;
  last: boolean;
};

export type TransactionImportResult = {
  imported: number;
  skipped: number;
  failed: number;
  errors: string[];
};

export type TransactionFilters = {
  search?: string;
  status?: string;
  txType?: string;
  channel?: string;
  flagged?: boolean;
  synthetic?: boolean;
  page?: number;
  size?: number;
  sort?: string;
  direction?: "asc" | "desc";
};

function toQuery(filters: Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

export function listTransactions(
  filters: TransactionFilters,
  token: string,
  signal?: AbortSignal,
): Promise<PageResponse<TransactionResponse>> {
  return request<PageResponse<TransactionResponse>>(
    `/api/v1/transactions${toQuery(filters)}`,
    { token, signal },
  );
}

export function getTransaction(
  id: string,
  token: string,
  signal?: AbortSignal,
): Promise<TransactionResponse> {
  return request<TransactionResponse>(`/api/v1/transactions/${id}`, { token, signal });
}

export async function exportTransactions(
  filters: TransactionFilters,
  token: string,
): Promise<{ blob: Blob; filename: string }> {
  const exportFilters = { ...filters, page: undefined, size: undefined };
  let response: Response;
  try {
    response = await fetch(
      `${API_BASE_URL}/api/v1/transactions/export${toQuery(exportFilters)}`,
      { headers: { Accept: "text/csv", Authorization: `Bearer ${token}` } },
    );
  } catch {
    throw new ApiError(0, "The API is unreachable. Confirm the core service is running.");
  }

  if (!response.ok) {
    throw await toApiError(response);
  }

  const disposition = response.headers.get("content-disposition") ?? "";
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  return {
    blob: await response.blob(),
    filename: match?.[1] ?? "transactions.csv",
  };
}

async function postForm<T>(path: string, form: FormData, token: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: "POST",
      headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
      body: form,
    });
  } catch {
    throw new ApiError(0, "The API is unreachable. Confirm the core service is running.");
  }

  if (!response.ok) {
    throw await toApiError(response);
  }
  return (await response.json()) as T;
}

export function importTransactions(
  file: File,
  token: string,
): Promise<TransactionImportResult> {
  const form = new FormData();
  form.set("file", file);
  return postForm<TransactionImportResult>("/api/v1/transactions/import", form, token);
}

export function importDataset(
  format: "PAYSIM" | "AMLSIM",
  file: File,
  token: string,
  alerts?: File | null,
): Promise<TransactionImportResult> {
  const form = new FormData();
  form.set("format", format);
  form.set("file", file);
  if (alerts) {
    form.set("alerts", alerts);
  }
  return postForm<TransactionImportResult>("/api/v1/transactions/import/dataset", form, token);
}

export function login(payload: LoginPayload): Promise<AuthSession> {
  return postJson<AuthSession>("/api/v1/auth/login", payload);
}

export function register(payload: RegisterPayload): Promise<AuthSession> {
  return postJson<AuthSession>("/api/v1/auth/register", payload);
}

export function describeApiError(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return "Something went wrong. Try again.";
}

export async function startSimulation(
  payload: SimulationStartPayload,
  token: string,
): Promise<SimulationResponse> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/v1/simulations/start`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new ApiError(0, "The API is unreachable. Confirm the core service is running.");
  }

  if (!response.ok) {
    throw await toApiError(response);
  }
  return (await response.json()) as SimulationResponse;
}

export async function getSimulation(
  id: string,
  token: string,
): Promise<SimulationResponse> {
  return request<SimulationResponse>(`/api/v1/simulations/${id}`, { token });
}

export async function pauseSimulation(
  id: string,
  token: string,
): Promise<SimulationResponse> {
  return request<SimulationResponse>(`/api/v1/simulations/${id}/pause`, {
    method: "POST",
    token,
  });
}

export async function resumeSimulation(
  id: string,
  token: string,
): Promise<SimulationResponse> {
  return request<SimulationResponse>(`/api/v1/simulations/${id}/resume`, {
    method: "POST",
    token,
  });
}

export async function stopSimulation(
  id: string,
  token: string,
): Promise<SimulationResponse> {
  return request<SimulationResponse>(`/api/v1/simulations/${id}/stop`, {
    method: "POST",
    token,
  });
}

type DashboardAlertPayload = {
  id?: unknown;
  message?: unknown;
  title?: unknown;
  severity?: unknown;
};

type DashboardSummaryPayload = Omit<DashboardSummaryResponse, "recentAlerts"> & {
  recentAlerts?: DashboardAlertPayload[] | null;
};

function normalizeDashboardAlert(
  alert: DashboardAlertPayload,
  index: number,
): DashboardAlert {
  const message =
    typeof alert.message === "string" && alert.message.trim()
      ? alert.message
      : typeof alert.title === "string" && alert.title.trim()
        ? alert.title
        : "Security alert";

  return {
    id: typeof alert.id === "string" && alert.id ? alert.id : `alert-${index + 1}`,
    message,
    severity:
      typeof alert.severity === "string" && alert.severity
        ? alert.severity
        : "UNKNOWN",
  };
}

export async function getDashboardSummary(
  filters: { window?: string },
  token: string,
): Promise<DashboardSummaryResponse> {
  const payload = await request<DashboardSummaryPayload>(
    `/api/v1/dashboard/summary${toQuery(filters)}`,
    { token },
  );

  return {
    ...payload,
    recentAlerts: Array.isArray(payload.recentAlerts)
      ? payload.recentAlerts.map(normalizeDashboardAlert)
      : [],
  };
}

export function streamEventsUrl(accessToken: string): string {
  const params = new URLSearchParams({ access_token: accessToken });
  return `${API_BASE_URL}/api/v1/stream/events?${params.toString()}`;
}

export type NetworkGraphNode = {
  id: string;
  accountNumber: string;
  accountType: string;
  riskScore: number | string;
  riskTier: string;
  synthetic: boolean;
  inDegree: number;
  outDegree: number;
  degree: number;
};

export type NetworkGraphEdge = {
  id: string;
  source: string;
  target: string;
  senderAccountNumber: string;
  receiverAccountNumber: string;
  amount: number | string;
  currency: string;
  txTimestamp: string;
  riskScore: number | string;
  flagged: boolean;
  synthetic: boolean;
};

export type NetworkGraphResponse = {
  backend: string;
  nodeCount: number;
  edgeCount: number;
  nodes: NetworkGraphNode[];
  edges: NetworkGraphEdge[];
};

export type NetworkGraphFilters = {
  accountId?: string;
  search?: string;
  riskTier?: string;
  backend?: string;
  limit?: number;
};

export type GraphRebuildResponse = {
  status: string;
  backend: string;
  nodeCount: number;
  edgeCount: number;
  idempotent: boolean;
};

export function getNetworkGraph(
  filters: NetworkGraphFilters,
  token: string,
  signal?: AbortSignal,
): Promise<NetworkGraphResponse> {
  return request<NetworkGraphResponse>(
    `/api/v1/network/graph${toQuery(filters)}`,
    { token, signal },
  );
}

export function expandNetworkNode(
  filters: NetworkGraphFilters,
  token: string,
  signal?: AbortSignal,
): Promise<NetworkGraphResponse> {
  return request<NetworkGraphResponse>(`/api/v1/network${toQuery(filters)}`, {
    token,
    signal,
  });
}

export function rebuildNetworkGraph(token: string): Promise<GraphRebuildResponse> {
  return request<GraphRebuildResponse>("/api/v1/network/rebuild", {
    method: "POST",
    token,
  });
}

export type TraceAccount = {
  id: string;
  accountNumber: string;
  accountType: string;
  riskScore: number | string;
  riskTier: string;
  synthetic: boolean;
  inDegree: number;
  outDegree: number;
  role: string;
};

export type TraceEdge = {
  id: string;
  source: string;
  target: string;
  amount: number | string;
  currency: string;
  txTimestamp: string;
  riskScore: number | string;
  flagged: boolean;
  synthetic: boolean;
};

export type RepeatedTransfer = {
  senderAccount: string;
  receiverAccount: string;
  count: number;
  totalAmount: number | string;
};

export type TracePath = {
  accounts: string[];
  amount: number | string;
};

export type TraceResponse = {
  sourceAccount: string;
  targetAccount: string | null;
  maxDepth: number;
  minAmount: number | string | null;
  hopCount: number;
  transactionCount: number;
  grossVolume: number | string;
  uniqueTransactionSum: number | string;
  estimatedFundFlow: number | string;
  cycles: string[][];
  intermediaries: TraceAccount[];
  repeatedTransfers: RepeatedTransfer[];
  paths: TracePath[];
  nodes: TraceAccount[];
  edges: TraceEdge[];
};

export type TraceRequestPayload = {
  sourceAccount: string;
  targetAccount?: string;
  maxDepth?: number;
  minAmount?: number;
};

export function traceFunds(
  payload: TraceRequestPayload,
  token: string,
  signal?: AbortSignal,
): Promise<TraceResponse> {
  return request<TraceResponse>("/api/v1/investigations/trace", {
    method: "POST",
    body: payload,
    token,
    signal,
  });
}

export type CaseRequestPayload = {
  title: string;
  description?: string;
  priority?: string;
};

export type CaseResponse = {
  id: string;
  caseId: string | null;
  caseNumber: string | null;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  synthetic: boolean;
  createdAt: string;
};

export function createCase(
  payload: CaseRequestPayload,
  token: string,
): Promise<CaseResponse> {
  return request<CaseResponse>("/api/v1/cases", {
    method: "POST",
    body: payload,
    token,
  });
}

export type DetectionResultItem = {
  id: string;
  transactionId: string | null;
  accountId: string;
  accountNumber: string;
  modelVersionId: string | null;
  riskScore: number;
  severity: string;
  ruleScore: number;
  anomalyScore: number;
  mlProbability: number;
  graphScore: number;
  triggeredRules: string[];
  supportingEvidence: Record<string, unknown>;
  latencyMs: number;
  isSynthetic: boolean;
  detectedAt: string;
  createdAt: string;
};

export type DetectionRuleItem = {
  id: string;
  ruleCode: string;
  name: string;
  patternCategory: string;
  description: string;
  severity: string;
  weight: number;
  thresholdConfig: Record<string, unknown>;
  isEnabled: boolean;
  version: number;
  updatedAt: string;
};

export type DetectionMetricsResponse = {
  modelVersionId: string | null;
  versionTag: string;
  modelType: string;
  trainedAt: string;
  precision: number;
  recall: number;
  f1: number;
  falsePositiveRate: number;
  confusionMatrix: {
    truePositives: number;
    falsePositives: number;
    trueNegatives: number;
    falseNegatives: number;
  };
  splitMetadata: Record<string, unknown>;
  totalEvaluated: number;
  flaggedCount: number;
  severityBreakdown: Record<string, number>;
};

export type DetectionTrainResponse = {
  modelVersionId: string;
  versionTag: string;
  modelType: string;
  active: boolean;
  trainedAt: string;
  metrics: Record<string, unknown>;
  splitMetadata: Record<string, unknown>;
};

export function getDetectionResults(
  token: string,
  params?: { severity?: string; page?: number; size?: number },
): Promise<PageResponse<DetectionResultItem>> {
  const qs = new URLSearchParams();
  if (params?.severity) qs.set("severity", params.severity);
  qs.set("page", String(params?.page ?? 0));
  qs.set("size", String(params?.size ?? 25));
  return request<PageResponse<DetectionResultItem>>(`/api/v1/detection/results?${qs.toString()}`, {
    token,
  });
}

export function getDetectionRules(token: string): Promise<DetectionRuleItem[]> {
  return request<DetectionRuleItem[]>("/api/v1/detection/rules", { token });
}

export function updateDetectionRule(
  id: string,
  payload: { weight?: number; threshold?: number; isEnabled?: boolean },
  token: string,
): Promise<DetectionRuleItem> {
  return request<DetectionRuleItem>(`/api/v1/detection/rules/${id}`, {
    method: "PUT",
    body: payload,
    token,
  });
}

export function getDetectionMetrics(token: string): Promise<DetectionMetricsResponse> {
  return request<DetectionMetricsResponse>("/api/v1/detection/metrics", { token });
}

export function trainDetectionModel(token: string): Promise<DetectionTrainResponse> {
  return request<DetectionTrainResponse>("/api/v1/detection/train", {
    method: "POST",
    body: {},
    token,
  });
}

export type CaseNoteItem = {
  id: string;
  content: string;
  noteType: string;
  authorUsername: string;
  createdAt: string;
};

export type CaseAccountItem = {
  id: string;
  accountId: string;
  accountNumber: string;
  roleInCase: string;
  riskTier: string;
  riskScore: number;
  notes: string | null;
  createdAt: string;
};

export type CaseTransactionItem = {
  id: string;
  transactionId: string;
  senderAccountNumber: string;
  receiverAccountNumber: string;
  amount: number;
  currency: string;
  evidenceTag: string | null;
  notes: string | null;
  createdAt: string;
};

export type CaseEventItem = {
  id: string;
  eventType: string;
  payload: Record<string, unknown>;
  createdAt: string;
};

export type CaseDetailResponse = {
  id: string;
  caseId: string;
  caseNumber: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  findings: string | null;
  assignedTo: string | null;
  synthetic: boolean;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
  notes: CaseNoteItem[];
  accounts: CaseAccountItem[];
  transactions: CaseTransactionItem[];
  events: CaseEventItem[];
};

export function getCases(
  token: string,
  params?: { status?: string; page?: number; size?: number },
): Promise<PageResponse<CaseResponse>> {
  const qs = new URLSearchParams();
  if (params?.status) qs.set("status", params.status);
  qs.set("page", String(params?.page ?? 0));
  qs.set("size", String(params?.size ?? 50));
  return request<PageResponse<CaseResponse>>(`/api/v1/cases?${qs.toString()}`, { token });
}

export function getCaseDetail(id: string, token: string): Promise<CaseDetailResponse> {
  return request<CaseDetailResponse>(`/api/v1/cases/${id}`, { token });
}

export function updateCaseStatus(
  id: string,
  payload: { status: string; reason?: string; findings?: string },
  token: string,
): Promise<CaseResponse> {
  return request<CaseResponse>(`/api/v1/cases/${id}/status`, {
    method: "PATCH",
    body: payload,
    token,
  });
}

export function addCaseNote(
  id: string,
  payload: { content: string; noteType?: string },
  token: string,
): Promise<CaseNoteItem> {
  return request<CaseNoteItem>(`/api/v1/cases/${id}/notes`, {
    method: "POST",
    body: payload,
    token,
  });
}

export function attachCaseEvidence(
  id: string,
  payload: {
    accountIds?: string[];
    accountNumbers?: string[];
    transactionIds?: string[];
    notes?: string;
  },
  token: string,
): Promise<CaseDetailResponse> {
  return request<CaseDetailResponse>(`/api/v1/cases/${id}/evidence`, {
    method: "POST",
    body: payload,
    token,
  });
}

export type AssistantChatResponse = {
  reply: string;
  model: string;
  grounded: boolean;
  referencedEntities: string[];
  evidenceContext: Record<string, unknown>;
  timestamp: string;
};

export function chatAssistant(
  payload: { message: string; caseId?: string; accountNumber?: string },
  token: string,
): Promise<AssistantChatResponse> {
  return request<AssistantChatResponse>("/api/v1/assistant/chat", {
    method: "POST",
    body: payload,
    token,
  });
}

export type AuditLogItem = {
  id: number;
  actorUserId: string | null;
  actorUsername: string | null;
  actorRole: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  outcome: string;
  ipAddress: string | null;
  details: Record<string, unknown>;
  createdAt: string;
};

export function getAuditLogs(
  token: string,
  params?: { action?: string; page?: number; size?: number },
): Promise<PageResponse<AuditLogItem>> {
  const qs = new URLSearchParams();
  if (params?.action) qs.set("action", params.action);
  qs.set("page", String(params?.page ?? 0));
  qs.set("size", String(params?.size ?? 25));
  return request<PageResponse<AuditLogItem>>(`/api/v1/audit-logs?${qs.toString()}`, { token });
}

export async function downloadReportExport(
  category: string,
  format: "csv" | "pdf",
  token: string,
): Promise<Blob> {
  const qs = new URLSearchParams({ category, format });
  const response = await fetch(`${API_BASE_URL}/api/v1/reports/export?${qs.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    throw await toApiError(response);
  }
  return response.blob();
}
