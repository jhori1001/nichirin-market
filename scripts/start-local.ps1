# Docker を使わないローカル起動スクリプト
#
# 起動するもの:
#   1. PostgreSQL 16 (D:\pgsql の ZIP 版 / データは D:\pgdata / port 5433 / localhost 限定)
#   2. FastAPI      (http://localhost:8000)
#   3. Next.js      (http://localhost:3000)
#
# 使い方:  PowerShell で   .\scripts\start-local.ps1
# 止めるとき:              .\scripts\stop-local.ps1
#
# Windowsログオン時に自動実行させることもできます（タスク NichirinMarket-StartSite）。

$ErrorActionPreference = "Continue"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$PgBin   = "D:\pgsql\bin"
$PgData  = "D:\pgdata"
$Venv    = "D:\nichirin-venv\Scripts\python.exe"
$PgPort  = 5433
$PgUser  = "nichirin"
$PgDb    = "nichirin"
$Root    = Split-Path -Parent $PSScriptRoot
$Backend = Join-Path $Root "backend"
$Front   = Join-Path $Root "frontend"

function Test-Port($port) {
    $null -ne (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
}

function Find-Npm {
    $cmd = Get-Command npm.cmd -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    foreach ($p in @("$env:ProgramFiles\nodejs\npm.cmd", "$env:ProgramFiles(x86)\nodejs\npm.cmd")) {
        if (Test-Path $p) { return $p }
    }
    return $null
}

Write-Host "=== 1. PostgreSQL ===" -ForegroundColor Cyan
if (-not (Test-Port $PgPort)) {
    Start-Process -FilePath (Join-Path $PgBin "pg_ctl.exe") `
        -ArgumentList "-D", "`"$PgData`"", "-l", "`"$PgData\server.log`"", "start" `
        -WindowStyle Hidden
}
# 起動直後はポートが開いていても復旧処理中で接続を拒否されるため、
# ポートではなく pg_isready で実際に接続できるまで待つ
$ready = $false
for ($i = 1; $i -le 60; $i++) {
    & (Join-Path $PgBin "pg_isready.exe") -h localhost -p $PgPort -U $PgUser -d $PgDb | Out-Null
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    Start-Sleep -Seconds 2
}
if ($ready) {
    Write-Host "  接続できました" -ForegroundColor Green
} else {
    Write-Host "  接続できませんでした。$PgData\server.log を確認してください" -ForegroundColor Red
    exit 1
}

Write-Host "=== 2. API (FastAPI) ===" -ForegroundColor Cyan
if (Test-Port 8000) {
    Write-Host "  既に起動しています"
} else {
    Start-Process -FilePath $Venv `
        -ArgumentList "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000" `
        -WorkingDirectory $Backend -WindowStyle Hidden
    for ($i = 1; $i -le 20; $i++) {
        Start-Sleep -Seconds 1
        if (Test-Port 8000) { break }
    }
    if (Test-Port 8000) { Write-Host "  起動しました" -ForegroundColor Green }
    else { Write-Host "  起動に失敗しました" -ForegroundColor Red }
}

Write-Host "=== 3. 画面 (Next.js) ===" -ForegroundColor Cyan
if (Test-Port 3000) {
    Write-Host "  既に起動しています"
} else {
    $npm = Find-Npm
    if (-not $npm) {
        Write-Host "  npm が見つかりません（Node.js のインストールを確認してください）" -ForegroundColor Red
    } else {
        $env:API_BASE_URL = "http://127.0.0.1:8000"
        $env:NEXT_PUBLIC_API_BASE = "http://localhost:8000"
        $env:NEXT_TELEMETRY_DISABLED = "1"
        Start-Process -FilePath $npm -ArgumentList "run", "start" `
            -WorkingDirectory $Front -WindowStyle Hidden
        for ($i = 1; $i -le 30; $i++) {
            Start-Sleep -Seconds 1
            if (Test-Port 3000) { break }
        }
        if (Test-Port 3000) { Write-Host "  起動しました" -ForegroundColor Green }
        else { Write-Host "  起動に失敗しました。frontend で npm run build を実行してください" -ForegroundColor Red }
    }
}

Write-Host ""
Write-Host "画面      : http://localhost:3000" -ForegroundColor Yellow
Write-Host "API仕様   : http://localhost:8000/docs"
Write-Host "止めるとき: .\scripts\stop-local.ps1"
