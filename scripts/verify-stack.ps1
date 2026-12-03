[CmdletBinding()]
param(
    [int]$TimeoutSeconds = 90,
    [int]$SonarTimeoutSeconds = 150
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
        }
    } finally {
        $ErrorActionPreference = $prevEap
    }
}

function Invoke-HttpRaw {
    param(
        [string]$Uri,
        [hashtable]$Headers = @{},
        [int]$RequestTimeoutSec = 5
    )
    $req = [System.Net.HttpWebRequest]::Create($Uri)
    $req.Method = "GET"
    $req.Timeout = $RequestTimeoutSec * 1000
    $req.ReadWriteTimeout = $RequestTimeoutSec * 1000
    foreach ($k in $Headers.Keys) {
        $req.Headers.Add($k, $Headers[$k])
    }
    try {
        $resp = [System.Net.HttpWebResponse]$req.GetResponse()
        $reader = New-Object System.IO.StreamReader($resp.GetResponseStream())
        $body = $reader.ReadToEnd()
        $code = [int]$resp.StatusCode
        $resp.Close()
        return @{ StatusCode = $code; Body = $body }
    } catch [System.Net.WebException] {
        if ($null -ne $_.Exception.Response) {
            $resp = [System.Net.HttpWebResponse]$_.Exception.Response
            $reader = New-Object System.IO.StreamReader($resp.GetResponseStream())
            $body = $reader.ReadToEnd()
            $code = [int]$resp.StatusCode
            $resp.Close()
            return @{ StatusCode = $code; Body = $body }
        }
        return @{ StatusCode = 0; Body = $_.Exception.Message }
    } catch {
        return @{ StatusCode = 0; Body = $_.Exception.Message }
    }
}

function Wait-Until {
    param(
        [string]$Label,
        [int]$MaxSeconds,
        [scriptblock]$CheckFn
    )
    $deadline = (Get-Date).AddSeconds($MaxSeconds)
    $lastErr = ""
    while ((Get-Date) -lt $deadline) {
        try {
            $res = & $CheckFn
            if ($res -eq $true) {
                Write-Host "[PASS] $Label" -ForegroundColor Green
                return $true
            }
            if ($res -is [string]) { $lastErr = $res }
        } catch {
            $lastErr = $_.Exception.Message
        }
        Start-Sleep -Seconds 3
    }
    Write-Host "[FAIL] $Label (timeout ${MaxSeconds}s: $lastErr)" -ForegroundColor Red
    return $false
}

$envMap = Read-DotEnv -Path (Join-Path $RepoRoot ".env")
$activeProfiles = @(
    (Get-EnvOrDefault $envMap "COMPOSE_PROFILES" "core,intelligence,observability,ai").Split(",") |
    ForEach-Object { $_.Trim() } | Where-Object { $_ -ne "" }
)

$pgUser = Get-EnvOrDefault $envMap "POSTGRES_USER" "moneytrail"
$pgDb = Get-EnvOrDefault $envMap "POSTGRES_DB" "moneytrail"
$sonarDb = Get-EnvOrDefault $envMap "SONARQUBE_DB" "sonarqube"
$neo4jUser = Get-EnvOrDefault $envMap "NEO4J_USER" "neo4j"
$neo4jPass = Get-EnvOrDefault $envMap "NEO4J_PASSWORD" "dev_neo4j_change_me"
$neo4jHttpPort = Get-EnvOrDefault $envMap "NEO4J_HTTP_PORT" "7474"
$intelPort = Get-EnvOrDefault $envMap "INTELLIGENCE_API_PORT" "8002"
$internalToken = Get-EnvOrDefault $envMap "INTERNAL_SERVICE_TOKEN" "dev-only-internal-service-token-change-in-prod"
$ollamaPort = Get-EnvOrDefault $envMap "OLLAMA_PORT" "11434"
$promPort = Get-EnvOrDefault $envMap "PROMETHEUS_PORT" "9090"
$grafanaPort = Get-EnvOrDefault $envMap "GRAFANA_PORT" "3002"
$sonarPort = Get-EnvOrDefault $envMap "SONARQUBE_PORT" "9000"
$corePort = Get-EnvOrDefault $envMap "CORE_API_PORT" "8081"
$webPort = Get-EnvOrDefault $envMap "WEB_PORT" "3001"

$failures = 0

if ($activeProfiles -contains "core") {
    if (-not (Wait-Until "PostgreSQL ready + '$pgDb' and '$sonarDb' databases exist" $TimeoutSeconds {
        $r1 = Invoke-DockerQuiet @("compose", "exec", "-T", "postgres", "pg_isready", "-U", $pgUser, "-d", $pgDb)
        if ($r1.ExitCode -ne 0) { return "pg_isready exited $($r1.ExitCode)" }
        $r2 = Invoke-DockerQuiet @("compose", "exec", "-T", "postgres", "psql", "-U", $pgUser, "-d", $pgDb, "-Atqc", "SELECT 1 FROM pg_database WHERE datname='$sonarDb'")
        if ($r2.ExitCode -ne 0 -or $r2.Output -ne "1") { return "Database '$sonarDb' not found yet" }
        return $true
    })) { $failures++ }

    if (-not (Wait-Until "Redis PING -> PONG" $TimeoutSeconds {
        $r = Invoke-DockerQuiet @("compose", "exec", "-T", "redis", "redis-cli", "ping")
        if ($r.ExitCode -ne 0 -or $r.Output -ne "PONG") { return "redis-cli ping returned '$($r.Output)'" }
        return $true
    })) { $failures++ }

    if (-not (Wait-Until "Kafka KRaft broker API versions" $TimeoutSeconds {
        $r = Invoke-DockerQuiet @("compose", "exec", "-T", "kafka", "/opt/kafka/bin/kafka-broker-api-versions.sh", "--bootstrap-server", "localhost:29092")
        if ($r.ExitCode -ne 0) { return "kafka-broker-api-versions exited $($r.ExitCode)" }
        return $true
    })) { $failures++ }

    if (Test-Path (Join-Path $RepoRoot "services/core-api/Dockerfile")) {
        if (-not (Wait-Until "core-api GET /api/v1/health -> 200" $TimeoutSeconds {
            $r = Invoke-HttpRaw "http://localhost:$corePort/api/v1/health"
            if ($r.StatusCode -eq 200) { return $true }
            return "HTTP $($r.StatusCode)"
        })) { $failures++ }
    } else {
        Write-Host "[SKIP] core-api not yet implemented (M1.2)" -ForegroundColor Yellow
    }

    if (Test-Path (Join-Path $RepoRoot "apps/web/Dockerfile")) {
        if (-not (Wait-Until "web GET /api/health -> 200" $TimeoutSeconds {
            $r = Invoke-HttpRaw "http://localhost:$webPort/api/health"
            if ($r.StatusCode -eq 200) { return $true }
            return "HTTP $($r.StatusCode)"
        })) { $failures++ }
    } else {
        Write-Host "[SKIP] web not yet implemented (M1.3)" -ForegroundColor Yellow
    }
}

if ($activeProfiles -contains "intelligence") {
    if (-not (Wait-Until "Neo4j HTTP (:${neo4jHttpPort}) + Bolt RETURN 1" $TimeoutSeconds {
        $r = Invoke-HttpRaw "http://localhost:$neo4jHttpPort/"
        if ($r.StatusCode -ne 200) { return "HTTP $($r.StatusCode)" }
        $c = Invoke-DockerQuiet @("compose", "exec", "-T", "neo4j", "cypher-shell", "-a", "bolt://localhost:7687", "-u", $neo4jUser, "-p", $neo4jPass, "RETURN 1")
        if ($c.ExitCode -ne 0) { return "cypher-shell exited $($c.ExitCode)" }
        return $true
    })) { $failures++ }

    if (-not (Wait-Until "intelligence-api /health (200) & /internal/v1/status (401/403/200)" $TimeoutSeconds {
        $h = Invoke-HttpRaw "http://localhost:$intelPort/health"
        if ($h.StatusCode -ne 200) { return "/health HTTP $($h.StatusCode)" }
        $hJson = $h.Body | ConvertFrom-Json
        if ($hJson.status -ne "UP") { return "/health status=$($hJson.status)" }

        $unauth = Invoke-HttpRaw "http://localhost:$intelPort/internal/v1/status"
        if ($unauth.StatusCode -ne 401) { return "unauthenticated /internal/v1/status returned $($unauth.StatusCode)" }

        $forbid = Invoke-HttpRaw "http://localhost:$intelPort/internal/v1/status" @{ "X-Internal-Token" = "wrong-token-value" }
        if ($forbid.StatusCode -ne 403) { return "invalid-token /internal/v1/status returned $($forbid.StatusCode)" }

        $auth = Invoke-HttpRaw "http://localhost:$intelPort/internal/v1/status" @{ "X-Internal-Token" = $internalToken }
        if ($auth.StatusCode -ne 200) { return "valid-token /internal/v1/status returned $($auth.StatusCode)" }
        return $true
    })) { $failures++ }
}

if ($activeProfiles -contains "ai") {
    if (-not (Wait-Until "Ollama GET /api/tags -> 200" $TimeoutSeconds {
        $r = Invoke-HttpRaw "http://localhost:$ollamaPort/api/tags"
        if ($r.StatusCode -eq 200) { return $true }
        return "HTTP $($r.StatusCode)"
    })) { $failures++ }

    $initRes = Invoke-DockerQuiet @("compose", "ps", "-a", "--format", "{{.State}}", "ollama-init")
    $initState = $initRes.Output
    Write-Host "[INFO] ollama-init state (non-blocking): $initState" -ForegroundColor Cyan
}

if ($activeProfiles -contains "observability") {
    if (-not (Wait-Until "OTel Collector health_check (:13133/) -> 200" $TimeoutSeconds {
        $r = Invoke-HttpRaw "http://127.0.0.1:13133/"
        if ($r.StatusCode -eq 200) { return $true }
        return "HTTP $($r.StatusCode)"
    })) { $failures++ }

    if (-not (Wait-Until "Prometheus /-/healthy -> 200" $TimeoutSeconds {
        $r = Invoke-HttpRaw "http://localhost:$promPort/-/healthy"
        if ($r.StatusCode -eq 200) { return $true }
        return "HTTP $($r.StatusCode)"
    })) { $failures++ }

    if (-not (Wait-Until "Grafana /api/health -> 200" $TimeoutSeconds {
        $r = Invoke-HttpRaw "http://localhost:$grafanaPort/api/health"
        if ($r.StatusCode -eq 200) { return $true }
        return "HTTP $($r.StatusCode)"
    })) { $failures++ }

    $sonarDeadline = (Get-Date).AddSeconds($SonarTimeoutSeconds)
    $sonarOk = $false
    $lastSonarStatus = "UNREACHABLE"
    while ((Get-Date) -lt $sonarDeadline) {
        $sr = Invoke-HttpRaw "http://localhost:$sonarPort/api/system/status"
        if ($sr.StatusCode -eq 200) {
            try {
                $sj = $sr.Body | ConvertFrom-Json
                $lastSonarStatus = "$($sj.status)"
                if ($lastSonarStatus -eq "UP") {
                    Write-Host "[PASS] SonarQube /api/system/status -> UP" -ForegroundColor Green
                    $sonarOk = $true
                    break
                }
            } catch {
                $lastSonarStatus = "INVALID_JSON"
            }
        } else {
            $lastSonarStatus = "HTTP $($sr.StatusCode)"
        }
        Start-Sleep -Seconds 5
    }
    if (-not $sonarOk) {
        if ($lastSonarStatus -in @("STARTING", "DB_MIGRATION_NEEDED", "DB_MIGRATION_RUNNING")) {
            Write-Host "[WARN] SonarQube still initializing after ${SonarTimeoutSeconds}s (status=$lastSonarStatus); container is booting cleanly." -ForegroundColor Yellow
        } else {
            Write-Host "[FAIL] SonarQube /api/system/status (status=$lastSonarStatus)" -ForegroundColor Red
            $failures++
        }
    }
}

if ($failures -gt 0) {
    Write-Host "[SUMMARY] Verification FAILED with $failures failure(s)." -ForegroundColor Red
    exit 1
}

Write-Host "[SUMMARY] All required stack checks PASSED." -ForegroundColor Green
exit 0
