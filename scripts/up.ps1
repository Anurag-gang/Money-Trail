[CmdletBinding()]
param(
    [string]$Profiles = "",
    [switch]$SkipPortCheck
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $RepoRoot

function Read-DotEnv {
    param([string]$Path)
    $map = @{}
    if (-not (Test-Path $Path)) { return $map }
    foreach ($rawLine in Get-Content -Path $Path -Encoding UTF8) {
        $line = $rawLine.Trim()
        if ([string]::IsNullOrWhiteSpace($line) -or $line.StartsWith("#")) { continue }
        $idx = $line.IndexOf("=")
        if ($idx -lt 1) { continue }
        $key = $line.Substring(0, $idx).Trim()
        $val = $line.Substring($idx + 1).Trim()
        if (($val.StartsWith('"') -and $val.EndsWith('"')) -or ($val.StartsWith("'") -and $val.EndsWith("'"))) {
            $val = $val.Substring(1, $val.Length - 2)
        }
        $map[$key] = $val
    }
    return $map
}

function Get-EnvOrDefault {
    param([hashtable]$Map, [string]$Key, [string]$DefaultValue)
    if ($Map.ContainsKey($Key) -and -not [string]::IsNullOrWhiteSpace($Map[$Key])) {
        return $Map[$Key]
    }
    return $DefaultValue
}

function Invoke-DockerQuiet {
    param([string[]]$DockerArgs)
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        $out = & docker @DockerArgs 2>$null
        $code = $LASTEXITCODE
        return [pscustomobject]@{
            ExitCode = $code
            Output   = if ($null -eq $out) { "" } else { ($out -join "`n").Trim() }
            Lines    = if ($null -eq $out) { @() } else { @($out) }
        }
    } finally {
        $ErrorActionPreference = $prevEap
    }
}

$EnvFile = Join-Path $RepoRoot ".env"
$EnvExample = Join-Path $RepoRoot ".env.example"

if (-not (Test-Path $EnvFile)) {
    if (-not (Test-Path $EnvExample)) {
        throw "Missing both .env and .env.example in $RepoRoot"
    }
    Copy-Item -Path $EnvExample -Destination $EnvFile
    Write-Host "[INFO] Created .env from .env.example (local dev defaults only)." -ForegroundColor Cyan
}

$envMap = Read-DotEnv -Path $EnvFile

$activeProfilesRaw = if (-not [string]::IsNullOrWhiteSpace($Profiles)) {
    $Profiles
} else {
    Get-EnvOrDefault $envMap "COMPOSE_PROFILES" "core,intelligence,observability,ai"
}
$activeProfiles = @($activeProfilesRaw.Split(",") | ForEach-Object { $_.Trim() } | Where-Object { $_ -ne "" })
$env:COMPOSE_PROFILES = ($activeProfiles -join ",")
Write-Host "[INFO] Active Compose profiles: $($env:COMPOSE_PROFILES)" -ForegroundColor Cyan

# Check Docker daemon & VM memory
try {
    $memRes = Invoke-DockerQuiet @("info", "--format", "{{.MemTotal}}")
    $memTotalRaw = $memRes.Output
    if ($memRes.ExitCode -ne 0 -or [string]::IsNullOrWhiteSpace($memTotalRaw)) {
        throw "Docker daemon is not reachable."
    }
    $memBytes = [double]$memTotalRaw
    $memGiB = [math]::Round($memBytes / 1GB, 2)
    if ($memBytes -lt 8589934592) {
        Write-Host "[WARN] Docker VM memory is $memGiB GiB (< 8 GiB recommended for full stack). Container limits are bounded; if OOM occurs, raise memory in %USERPROFILE%\.wslconfig or run subset profiles." -ForegroundColor Yellow
    } else {
        Write-Host "[INFO] Docker VM memory: $memGiB GiB" -ForegroundColor Green
    }
} catch {
    Write-Error "Docker check failed: $_"
    exit 1
}

$hasCoreApi = Test-Path (Join-Path $RepoRoot "services/core-api/Dockerfile")
$hasWeb = Test-Path (Join-Path $RepoRoot "apps/web/Dockerfile")

$servicesToStart = New-Object System.Collections.Generic.List[string]
$portChecks = New-Object System.Collections.Generic.List[object]

if ($activeProfiles -contains "core") {
    $servicesToStart.Add("postgres")
    $servicesToStart.Add("redis")
    $servicesToStart.Add("kafka")
    $portChecks.Add(@{ Service = "postgres"; Var = "POSTGRES_PORT"; Port = [int](Get-EnvOrDefault $envMap "POSTGRES_PORT" "5433") })
    $portChecks.Add(@{ Service = "redis"; Var = "REDIS_PORT"; Port = [int](Get-EnvOrDefault $envMap "REDIS_PORT" "6380") })
    $portChecks.Add(@{ Service = "kafka"; Var = "KAFKA_EXTERNAL_PORT"; Port = [int](Get-EnvOrDefault $envMap "KAFKA_EXTERNAL_PORT" "9092") })

    if ($hasCoreApi) {
        $servicesToStart.Add("core-api")
        $portChecks.Add(@{ Service = "core-api"; Var = "CORE_API_PORT"; Port = [int](Get-EnvOrDefault $envMap "CORE_API_PORT" "8081") })
    } else {
        Write-Host "[INFO] Deferring core-api (services/core-api/Dockerfile not yet present -- M1.2)." -ForegroundColor Yellow
    }

    if ($hasWeb) {
        $servicesToStart.Add("web")
        $portChecks.Add(@{ Service = "web"; Var = "WEB_PORT"; Port = [int](Get-EnvOrDefault $envMap "WEB_PORT" "3001") })
    } else {
        Write-Host "[INFO] Deferring web (apps/web/Dockerfile not yet present -- M1.3)." -ForegroundColor Yellow
    }
}

if ($activeProfiles -contains "intelligence") {
    $servicesToStart.Add("neo4j")
    $servicesToStart.Add("intelligence-api")
    $portChecks.Add(@{ Service = "neo4j"; Var = "NEO4J_HTTP_PORT"; Port = [int](Get-EnvOrDefault $envMap "NEO4J_HTTP_PORT" "7474") })
    $portChecks.Add(@{ Service = "neo4j"; Var = "NEO4J_BOLT_PORT"; Port = [int](Get-EnvOrDefault $envMap "NEO4J_BOLT_PORT" "7687") })
    $portChecks.Add(@{ Service = "intelligence-api"; Var = "INTELLIGENCE_API_PORT"; Port = [int](Get-EnvOrDefault $envMap "INTELLIGENCE_API_PORT" "8002") })
}

if ($activeProfiles -contains "ai") {
    $servicesToStart.Add("ollama")
    $servicesToStart.Add("ollama-init")
    $portChecks.Add(@{ Service = "ollama"; Var = "OLLAMA_PORT"; Port = [int](Get-EnvOrDefault $envMap "OLLAMA_PORT" "11434") })
}

if ($activeProfiles -contains "observability") {
    $servicesToStart.Add("otel-collector")
    $servicesToStart.Add("prometheus")
    $servicesToStart.Add("grafana")
    $servicesToStart.Add("sonarqube")
    $portChecks.Add(@{ Service = "otel-collector"; Var = "OTEL_GRPC_PORT"; Port = [int](Get-EnvOrDefault $envMap "OTEL_GRPC_PORT" "4317") })
    $portChecks.Add(@{ Service = "otel-collector"; Var = "OTEL_HTTP_PORT"; Port = [int](Get-EnvOrDefault $envMap "OTEL_HTTP_PORT" "4318") })
    $portChecks.Add(@{ Service = "otel-collector"; Var = "OTEL_HEALTH_PORT"; Port = 13133 })
    $portChecks.Add(@{ Service = "prometheus"; Var = "PROMETHEUS_PORT"; Port = [int](Get-EnvOrDefault $envMap "PROMETHEUS_PORT" "9090") })
    $portChecks.Add(@{ Service = "grafana"; Var = "GRAFANA_PORT"; Port = [int](Get-EnvOrDefault $envMap "GRAFANA_PORT" "3002") })
    $portChecks.Add(@{ Service = "sonarqube"; Var = "SONARQUBE_PORT"; Port = [int](Get-EnvOrDefault $envMap "SONARQUBE_PORT" "9000") })
}

if (-not $SkipPortCheck) {
    $psRes = Invoke-DockerQuiet @("compose", "ps", "--services", "--status", "running")
    $runningServices = $psRes.Lines
    $collisions = New-Object System.Collections.Generic.List[string]
    foreach ($chk in $portChecks) {
        if ($runningServices -contains $chk.Service) { continue }
        $listener = Get-NetTCPConnection -State Listen -LocalPort $chk.Port -ErrorAction SilentlyContinue
        if ($null -ne $listener) {
            $collisions.Add("$($chk.Var)=$($chk.Port) (needed by $($chk.Service))")
        }
    }
    if ($collisions.Count -gt 0) {
        Write-Error ("Host port collision(s) detected: " + ($collisions -join "; ") + ". Override in .env or stop conflicting services.")
        exit 1
    }
    Write-Host "[INFO] Host port pre-check passed ($($portChecks.Count) ports clear)." -ForegroundColor Green
}

if ($servicesToStart.Count -eq 0) {
    Write-Error "No services selected for profiles: $($env:COMPOSE_PROFILES)"
    exit 1
}

if ($hasCoreApi -and $hasWeb) {
    Write-Host "[INFO] Building and starting full MONEY TRAIL stack..." -ForegroundColor Cyan
    & docker compose up -d --build
    exit $LASTEXITCODE
}

if ($servicesToStart -contains "intelligence-api") {
    Write-Host "[INFO] Building intelligence-api..." -ForegroundColor Cyan
    & docker compose build intelligence-api
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

Write-Host "[INFO] Starting available services: $($servicesToStart -join ', ')" -ForegroundColor Cyan
& docker compose up -d @($servicesToStart.ToArray())
exit $LASTEXITCODE
