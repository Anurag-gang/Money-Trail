import fs from 'node:fs';
import path from 'node:path';

export interface EnvConfig {
  workspaceRoot: string;
  e2eRoot: string;
  baseUrl: string;
  apiUrl: string;
  intelligenceApiUrl: string;
  webPort: number;
  coreApiPort: number;
  intelligenceApiPort: number;
  postgresPort: number;
  redisPort: number;
  kafkaExternalPort: number;
  neo4jHttpPort: number;
  neo4jBoltPort: number;
  ollamaPort: number;
  sonarqubePort: number;
  prometheusPort: number;
  grafanaPort: number;
  otelGrpcPort: number;
  otelHttpPort: number;
  postgresDb: string;
  postgresUser: string;
  postgresPassword: string;
  internalServiceToken: string;
  composeProfiles: string;
}

export interface LoadEnvOptions {
  cwd?: string;
  env?: Record<string, string | undefined>;
}

export function parseDotEnvContent(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  const lines = raw.replace(/\r\n/g, '\n').split('\n');

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const withoutExport = trimmed.startsWith('export ')
      ? trimmed.slice('export '.length).trim()
      : trimmed;

    const eqIdx = withoutExport.indexOf('=');
    if (eqIdx <= 0) {
      continue;
    }

    const key = withoutExport.slice(0, eqIdx).trim();
    const rawValue = withoutExport.slice(eqIdx + 1).trim();
    let value = rawValue;

    if (rawValue.startsWith('"') || rawValue.startsWith("'")) {
      const quote = rawValue[0];
      let closingIdx = -1;
      if (quote === '"') {
        for (let i = 1; i < rawValue.length; i += 1) {
          if (rawValue[i] === '\\') {
            i += 1;
            continue;
          }
          if (rawValue[i] === '"') {
            closingIdx = i;
            break;
          }
        }
      } else {
        closingIdx = rawValue.indexOf("'", 1);
      }
      if (closingIdx > 0) {
        value = rawValue.slice(1, closingIdx);
        if (quote === '"') {
          value = value.replace(/\\([nrt"\\])/g, (_, ch: string) => {
            if (ch === 'n') return '\n';
            if (ch === 'r') return '\r';
            if (ch === 't') return '\t';
            return ch;
          });
        }
      }
    } else {
      const hashIdx = rawValue.indexOf(' #');
      if (hashIdx >= 0) {
        value = rawValue.slice(0, hashIdx).trim();
      }
    }

    result[key] = value;
  }

  return result;
}

function parsePort(raw: string | undefined, fallback: number): number {
  const trimmed = raw?.trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) {
    return fallback;
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 65535) {
    return fallback;
  }
  return parsed;
}

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

function nonEmptyTrimmed(raw: string | undefined): string | undefined {
  const trimmed = raw?.trim();
  return trimmed ? trimmed : undefined;
}

function isDockerInternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return true;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '[::1]'
    ) {
      return false;
    }
    // Single-label service hostnames (e.g. intelligence-api, core-api, web) are Compose-internal DNS names
    return !host.includes('.') && !host.includes(':');
  } catch {
    return true;
  }
}

function pickHostUrl(raw: string | undefined): string | undefined {
  const trimmed = nonEmptyTrimmed(raw);
  if (!trimmed || isDockerInternalUrl(trimmed)) {
    return undefined;
  }
  return stripTrailingSlash(trimmed);
}

function resolveServiceUrl(params: {
  e2eKey: string;
  urlKeys: string[];
  portKey: string;
  port: number;
  runtimeEnv: Record<string, string | undefined>;
  merged: Record<string, string | undefined>;
}): string {
  const runtimeE2e = nonEmptyTrimmed(params.runtimeEnv[params.e2eKey]);
  if (runtimeE2e) {
    return stripTrailingSlash(runtimeE2e);
  }

  for (const key of params.urlKeys) {
    const runtimeUrl = pickHostUrl(params.runtimeEnv[key]);
    if (runtimeUrl) {
      return runtimeUrl;
    }
  }

  if (nonEmptyTrimmed(params.runtimeEnv[params.portKey])) {
    return `http://localhost:${params.port}`;
  }

  const fileE2e = nonEmptyTrimmed(params.merged[params.e2eKey]);
  if (fileE2e) {
    return stripTrailingSlash(fileE2e);
  }

  for (const key of params.urlKeys) {
    const fileUrl = pickHostUrl(params.merged[key]);
    if (fileUrl) {
      return fileUrl;
    }
  }

  return `http://localhost:${params.port}`;
}

function readEnvFileIfExists(filePath: string): Record<string, string> {
  if (!fs.existsSync(filePath)) {
    return {};
  }
  return parseDotEnvContent(fs.readFileSync(filePath, 'utf8'));
}

export function resolveWorkspaceDirs(cwdInput?: string): {
  workspaceRoot: string;
  e2eRoot: string;
} {
  const startDir = path.resolve(cwdInput ?? process.cwd());
  if (path.basename(startDir).toLowerCase() === 'e2e') {
    return {
      workspaceRoot: path.dirname(startDir),
      e2eRoot: startDir,
    };
  }
  const nestedE2e = path.join(startDir, 'e2e');
  if (fs.existsSync(nestedE2e)) {
    return {
      workspaceRoot: startDir,
      e2eRoot: nestedE2e,
    };
  }
  return {
    workspaceRoot: startDir,
    e2eRoot: startDir,
  };
}

export function loadEnvConfig(options?: LoadEnvOptions): EnvConfig {
  const { workspaceRoot, e2eRoot } = resolveWorkspaceDirs(options?.cwd);
  const exampleEnv = readEnvFileIfExists(path.join(workspaceRoot, '.env.example'));
  const dotEnv = readEnvFileIfExists(path.join(workspaceRoot, '.env'));
  const runtimeEnv = options?.env ?? process.env;

  const merged: Record<string, string | undefined> = {
    ...exampleEnv,
    ...dotEnv,
  };
  for (const [k, v] of Object.entries(runtimeEnv)) {
    if (v !== undefined) {
      merged[k] = v;
    }
  }

  const webPort = parsePort(merged['WEB_PORT'], 3001);
  const coreApiPort = parsePort(merged['CORE_API_PORT'], 8081);
  const intelligenceApiPort = parsePort(merged['INTELLIGENCE_API_PORT'], 8002);

  const baseUrl = resolveServiceUrl({
    e2eKey: 'E2E_BASE_URL',
    urlKeys: ['BASE_URL', 'NEXT_PUBLIC_APP_URL'],
    portKey: 'WEB_PORT',
    port: webPort,
    runtimeEnv,
    merged,
  });
  const apiUrl = resolveServiceUrl({
    e2eKey: 'E2E_API_URL',
    urlKeys: ['API_URL', 'CORE_API_URL'],
    portKey: 'CORE_API_PORT',
    port: coreApiPort,
    runtimeEnv,
    merged,
  });
  const intelligenceApiUrl = resolveServiceUrl({
    e2eKey: 'E2E_INTELLIGENCE_API_URL',
    urlKeys: ['INTELLIGENCE_API_URL'],
    portKey: 'INTELLIGENCE_API_PORT',
    port: intelligenceApiPort,
    runtimeEnv,
    merged,
  });

  return {
    workspaceRoot,
    e2eRoot,
    baseUrl,
    apiUrl,
    intelligenceApiUrl,
    webPort,
    coreApiPort,
    intelligenceApiPort,
    postgresPort: parsePort(merged['POSTGRES_PORT'], 5433),
    redisPort: parsePort(merged['REDIS_PORT'], 6380),
    kafkaExternalPort: parsePort(merged['KAFKA_EXTERNAL_PORT'], 9092),
    neo4jHttpPort: parsePort(merged['NEO4J_HTTP_PORT'], 7474),
    neo4jBoltPort: parsePort(merged['NEO4J_BOLT_PORT'], 7687),
    ollamaPort: parsePort(merged['OLLAMA_PORT'], 11434),
    sonarqubePort: parsePort(merged['SONARQUBE_PORT'], 9000),
    prometheusPort: parsePort(merged['PROMETHEUS_PORT'], 9090),
    grafanaPort: parsePort(merged['GRAFANA_PORT'], 3002),
    otelGrpcPort: parsePort(merged['OTEL_GRPC_PORT'], 4317),
    otelHttpPort: parsePort(merged['OTEL_HTTP_PORT'], 4318),
    postgresDb: nonEmptyTrimmed(merged['POSTGRES_DB']) ?? 'moneytrail',
    postgresUser: nonEmptyTrimmed(merged['POSTGRES_USER']) ?? 'moneytrail',
    postgresPassword:
      nonEmptyTrimmed(merged['POSTGRES_PASSWORD']) ?? 'moneytrail_dev_password',
    internalServiceToken:
      nonEmptyTrimmed(merged['INTERNAL_SERVICE_TOKEN']) ??
      'moneytrail-local-internal-token',
    composeProfiles:
      nonEmptyTrimmed(merged['COMPOSE_PROFILES']) ??
      'core,intelligence,observability,ai',
  };
}
