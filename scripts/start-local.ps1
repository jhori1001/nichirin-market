# サイトを起動する
#
#   .\scripts\start-local.ps1
#
# 起動するもの:
#   1. PostgreSQL（このPC内にDBを置いている場合のみ。クラウドDBなら飛ばします）
#   2. FastAPI  (http://localhost:8000)
#   3. Next.js  (http://localhost:3000)
#
# 止めるとき: .\scripts\stop-local.ps1

$ErrorActionPreference = "Continue"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

. (Join-Path $PSScriptRoot "_config.ps1")
Assert-Setup

# ---- 1. PostgreSQL ----
if ($UseLocalPostgres) {
    Write-Host "=== 1. PostgreSQL ===" -ForegroundColor Cyan
    if (-not (Test-Port $PgPort)) {
        Start-Process -FilePath (Join-Path $PgBin "pg_ctl.exe") `
            -ArgumentList "-D", "`"$PgData`"", "-l", "`"$PgData\server.log`"", "start" `
            -WindowStyle Hidden
    }
    # 起動直後はポートが開いていても復旧処理中で接続を拒否するため、
    # ポートではなく pg_isready で実際に接続できるまで待つ
    $ready = $false
    for ($i = 1; $i -le 60; $i++) {
        & (Join-Path $PgBin "pg_isready.exe") -h localhost -p $PgPort -U $PgUser -d $PgDb | Out-Null
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
        Start-Sleep -Seconds 2
    }
    if ($ready) { Write-Host "  接続できました" -ForegroundColor Green }
    else { Write-Host "  接続できません。$PgData\server.log を確認してください" -ForegroundColor Red; exit 1 }
} else {
    Write-Host "=== 1. PostgreSQL（クラウド）===" -ForegroundColor Cyan
    Write-Host "  このPCでは起動しません"
}

# ---- 2. API ----
Write-Host "=== 2. API (FastAPI) ===" -ForegroundColor Cyan
if (Test-Port $ApiPort) {
    Write-Host "  既に起動しています"
} else {
    Start-Process -FilePath $VenvPython `
        -ArgumentList "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "$ApiPort" `
        -WorkingDirectory $Backend -WindowStyle Hidden
    for ($i = 1; $i -le 20; $i++) { Start-Sleep -Seconds 1; if (Test-Port $ApiPort) { break } }
    if (Test-Port $ApiPort) { Write-Host "  起動しました" -ForegroundColor Green }
    else { Write-Host "  起動に失敗しました" -ForegroundColor Red }
}

# ---- 3. 画面 ----
Write-Host "=== 3. 画面 (Next.js) ===" -ForegroundColor Cyan
if (Test-Port $WebPort) {
    Write-Host "  既に起動しています"
} else {
    $npm = Find-Npm
    if (-not $npm) {
        Write-Host "  npm が見つかりません（Node.js を確認してください）" -ForegroundColor Red
    } else {
        # 画面は FastAPI を経由せず Neon を直接読む（Vercel が Python を動かせないため）。
        # 接続先は backend\.env の DATABASE_URL をそのまま渡す。
        # -Encoding UTF8 は必須。既定のANSIで読むと、日本語コメントのバイト列が
        # 改行を飲み込んでしまい、次の行の DATABASE_URL= を見つけられなくなる
        $envLine = Get-Content (Join-Path $Backend ".env") -Encoding UTF8 |
            Where-Object { $_ -like "DATABASE_URL=*" } | Select-Object -First 1
        if (-not $envLine) {
            Write-Host "  backend\.env に DATABASE_URL がありません" -ForegroundColor Red
            exit 1
        }
        $env:DATABASE_URL = $envLine.Substring("DATABASE_URL=".Length).Trim()
        $env:NEXT_TELEMETRY_DISABLED = "1"
        Start-Process -FilePath $npm -ArgumentList "run", "start" `
            -WorkingDirectory $Frontend -WindowStyle Hidden
        for ($i = 1; $i -le 30; $i++) { Start-Sleep -Seconds 1; if (Test-Port $WebPort) { break } }
        if (Test-Port $WebPort) { Write-Host "  起動しました" -ForegroundColor Green }
        else { Write-Host "  起動に失敗しました（frontend で npm run build を実行してください）" -ForegroundColor Red }
    }
}

Write-Host ""
Write-Host "画面      : http://localhost:$WebPort" -ForegroundColor Yellow
Write-Host "API仕様   : http://localhost:$ApiPort/docs"
Write-Host "止めるとき: .\scripts\stop-local.ps1"
