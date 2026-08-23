# マシンごとの設定を読み込む共通ファイル。他のスクリプトから dot-source して使う。
#
#   . (Join-Path $PSScriptRoot "_config.ps1")
#
# 実際の値は scripts\local.config.ps1 に置く（gitignore 済み・PCごとに違うため）。
# 無ければ、その場で見つかるものから自動で決める。

$Root     = Split-Path -Parent $PSScriptRoot
$Backend  = Join-Path $Root "backend"
$Frontend = Join-Path $Root "frontend"
$LogDir   = Join-Path $Root "logs"

# ---- PCごとの設定（あれば読む）----
$localConfig = Join-Path $PSScriptRoot "local.config.ps1"
if (Test-Path $localConfig) { . $localConfig }

# ---- 未設定なら自動で決める ----

# Python（仮想環境）
if (-not $VenvPython) {
    $candidates = @(
        (Join-Path $Root ".venv\Scripts\python.exe"),
        "D:\nichirin-venv\Scripts\python.exe"
    )
    $VenvPython = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
}

# ローカルPostgreSQL を使うかどうか
# （クラウドDBを使う場合は不要。backend\.env の接続先で判断する）
if ($null -eq $UseLocalPostgres) {
    $envFile = Join-Path $Backend ".env"
    if (Test-Path $envFile) {
        $line = Get-Content $envFile | Select-String "^DATABASE_URL=" | Select-Object -First 1
        $UseLocalPostgres = [bool]($line -match "localhost|127\.0\.0\.1")
    } else {
        $UseLocalPostgres = $true
    }
}

if ($UseLocalPostgres) {
    if (-not $PgBin) {
        $candidates = @("D:\pgsql\bin", "C:\pgsql\bin", "$env:ProgramFiles\PostgreSQL\16\bin")
        $PgBin = $candidates | Where-Object { Test-Path (Join-Path $_ "pg_ctl.exe") } | Select-Object -First 1
    }
    if (-not $PgData) {
        $candidates = @("D:\pgdata", "C:\pgdata")
        $PgData = $candidates | Where-Object { Test-Path (Join-Path $_ "PG_VERSION") } | Select-Object -First 1
    }
    if (-not $PgPort) { $PgPort = 5433 }
    if (-not $PgUser) { $PgUser = "nichirin" }
    if (-not $PgDb)   { $PgDb   = "nichirin" }
}

if (-not $ApiPort) { $ApiPort = 8000 }
if (-not $WebPort) { $WebPort = 3000 }

function Test-Port($port) {
    $null -ne (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
}

function Find-Npm {
    $cmd = Get-Command npm.cmd -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    foreach ($p in @("$env:ProgramFiles\nodejs\npm.cmd", "${env:ProgramFiles(x86)}\nodejs\npm.cmd")) {
        if (Test-Path $p) { return $p }
    }
    return $null
}

function Assert-Setup {
    $missing = @()
    if (-not $VenvPython -or -not (Test-Path $VenvPython)) { $missing += "Python仮想環境（scripts\setup.ps1 を実行してください）" }
    if ($UseLocalPostgres -and (-not $PgBin)) { $missing += "PostgreSQL（scripts\setup.ps1 を実行してください）" }
    if ($missing) {
        Write-Host "セットアップが未完了です:" -ForegroundColor Red
        $missing | ForEach-Object { Write-Host "  - $_" -ForegroundColor Red }
        exit 1
    }
}
