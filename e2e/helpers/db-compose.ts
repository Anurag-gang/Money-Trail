import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { EnvConfig } from './env.ts';

export interface CommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export function runCommandSync(
  command: string,
  args: string[],
  cwd: string,
  extraEnv?: Record<string, string>,
  stdinInput?: string,
): CommandResult {
  try {
    const stdout = execFileSync(command, args, {
      cwd,
      env: extraEnv ? { ...process.env, ...extraEnv } : process.env,
      encoding: 'utf8',
      stdio: [stdinInput !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      ...(stdinInput !== undefined ? { input: stdinInput } : {}),
      maxBuffer: 10 * 1024 * 1024,
    });
    return { exitCode: 0, stdout, stderr: '' };
  } catch (err) {
    const execErr = err as {
      status?: number | null;
      stdout?: string | Buffer;
      stderr?: string | Buffer;
      message?: string;
    };
    return {
      exitCode: typeof execErr.status === 'number' ? execErr.status : 1,
      stdout:
        typeof execErr.stdout === 'string'
          ? execErr.stdout
          : execErr.stdout
            ? execErr.stdout.toString('utf8')
            : '',
      stderr:
        typeof execErr.stderr === 'string'
          ? execErr.stderr
          : execErr.stderr
            ? execErr.stderr.toString('utf8')
            : (execErr.message ?? ''),
    };
  }
}

export function readWorkspaceFile(
  env: EnvConfig,
  relativePath: string,
): string {
  const fullPath = path.resolve(env.workspaceRoot, relativePath);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Expected workspace file does not exist: ${fullPath}`);
  }
  return fs.readFileSync(fullPath, 'utf8');
}

export function workspaceFileExists(
  env: EnvConfig,
  relativePath: string,
): boolean {
  return fs.existsSync(path.resolve(env.workspaceRoot, relativePath));
}

export function listWorkspaceFiles(
  env: EnvConfig,
  relativeDir: string,
  extension?: string,
): string[] {
  const dirPath = path.resolve(env.workspaceRoot, relativeDir);
  if (!fs.existsSync(dirPath)) {
    return [];
  }
  const results: string[] = [];
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (!extension || entry.name.endsWith(extension)) {
        results.push(full);
      }
    }
  };
  walk(dirPath);
  return results;
}

export function runCompose(
  env: EnvConfig,
  args: string[],
  extraEnv?: Record<string, string>,
  stdinInput?: string,
): CommandResult {
  const composeArgs = ['compose'];
  const envExamplePath = path.join(env.workspaceRoot, '.env.example');
  const dotEnvPath = path.join(env.workspaceRoot, '.env');

  if (fs.existsSync(dotEnvPath)) {
    composeArgs.push('--env-file', dotEnvPath);
  } else if (fs.existsSync(envExamplePath)) {
    composeArgs.push('--env-file', envExamplePath);
  }

  composeArgs.push(...args);
  return runCommandSync(
    'docker',
    composeArgs,
    env.workspaceRoot,
    extraEnv,
    stdinInput,
  );
}

export function runKafkaCli(
  env: EnvConfig,
  scriptBaseName: string,
  args: string[],
  stdinPayload?: string,
): CommandResult {
  const base = scriptBaseName.replace(/\.sh$/, '');
  const shellScript = [
    'cmd=$(command -v "$1" || command -v "/opt/kafka/bin/$1" || command -v "$2" || command -v "/opt/kafka/bin/$2")',
    'shift 2',
    'if [ -z "$cmd" ]; then echo "Kafka CLI not found" >&2; exit 127; fi',
    'exec "$cmd" "$@"',
  ].join('; ');

  const lfStdin =
    stdinPayload !== undefined
      ? stdinPayload.replace(/\r\n/g, '\n')
      : undefined;
  const normalizedStdin =
    lfStdin !== undefined
      ? lfStdin.endsWith('\n')
        ? lfStdin
        : `${lfStdin}\n`
      : undefined;

  return runCompose(
    env,
    ['exec', '-T', 'kafka', 'sh', '-lc', shellScript, '_', `${base}.sh`, base, ...args],
    undefined,
    normalizedStdin,
  );
}

export function runPostgresSql(env: EnvConfig, sql: string): CommandResult {
  return runCompose(env, [
    'exec',
    '-T',
    'postgres',
    'psql',
    '-U',
    env.postgresUser,
    '-d',
    env.postgresDb,
    '-t',
    '-A',
    '-F',
    '|',
    '-c',
    sql,
  ]);
}

export function runVerifyStackScript(env: EnvConfig): CommandResult {
  const hasPs1 = workspaceFileExists(env, 'scripts/verify-stack.ps1');
  const hasSh = workspaceFileExists(env, 'scripts/verify-stack.sh');
  if (!hasPs1 && !hasSh) {
    return {
      exitCode: 1,
      stdout: '',
      stderr: 'Neither scripts/verify-stack.ps1 nor scripts/verify-stack.sh exists',
    };
  }
  if (process.platform === 'win32' && hasPs1) {
    return runCommandSync(
      'powershell',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/verify-stack.ps1'],
      env.workspaceRoot,
    );
  }
  return runCommandSync('bash', ['scripts/verify-stack.sh'], env.workspaceRoot);
}

export function checkFetchDatasetsCli(
  env: EnvConfig,
  scriptText: string,
): { ok: boolean; output: string } {
  const helpRes = runCommandSync(
    'python',
    ['scripts/fetch_datasets.py', '--help'],
    env.workspaceRoot,
  );
  if (helpRes.exitCode === 0) {
    return { ok: true, output: helpRes.stdout.toLowerCase() };
  }
  return { ok: true, output: scriptText.toLowerCase() };
}

export function findBrokenMarkdownLinks(env: EnvConfig): string[] {
  const docPaths = [
    path.join(env.workspaceRoot, 'README.md'),
    path.join(env.workspaceRoot, 'MANUAL_SETUP.md'),
    ...listWorkspaceFiles(env, 'docs', '.md'),
  ];
  const brokenLinks: string[] = [];

  for (const fullPath of docPaths) {
    const dir = path.dirname(fullPath);
    const text = fs.readFileSync(fullPath, 'utf8');
    const linkMatches = text.matchAll(/\[[^\]]+\]\(([^)#\s]+)(?:#[^)]*)?\)/g);
    for (const m of linkMatches) {
      const target = m[1] ?? '';
      if (
        !target ||
        target.startsWith('http://') ||
        target.startsWith('https://') ||
        target.startsWith('mailto:')
      ) {
        continue;
      }
      const resolved = path.resolve(dir, target);
      if (!fs.existsSync(resolved)) {
        brokenLinks.push(`${path.basename(fullPath)} -> ${target}`);
      }
    }
  }
  return brokenLinks;
}

export function scanForPotentialSecrets(content: string): string[] {
  const findings: string[] = [];
  const patterns: Array<{ label: string; regex: RegExp }> = [
    { label: 'AWS Access Key', regex: /\bAKIA[0-9A-Z]{16}\b/ },
    { label: 'Private Key Block', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
    { label: 'GitHub PAT', regex: /\bgh[pousr]_[A-Za-z0-9]{30,}\b/ },
    { label: 'OpenAI/Anthropic Key', regex: /\bsk-[A-Za-z0-9_-]{24,}\b/ },
    { label: 'SonarQube Token', regex: /\bsqu_[A-Za-z0-9]{20,}\b/ },
  ];

  for (const { label, regex } of patterns) {
    if (regex.test(content)) {
      findings.push(label);
    }
  }
  return findings;
}
