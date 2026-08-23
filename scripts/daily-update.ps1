# 毎日の自動更新（タスクスケジューラから呼ばれる）
#
#   1. PostgreSQL（このPC内にDBを置いている場合のみ）を起動し、実際に接続できるまで待つ
#   2. KONAMI公式のカードリストを確認（新カード検出・画像差分取得・サムネイル生成）
#   3. Yahoo!フリマの出品を追跡（販売中の記録 → 消えた出品の確認 → 相場計算）
#
# ログは logs\daily-YYYYMMDD.log に残ります。
# ジョブが1つでも失敗したら終了コード1で終わります
# （タスクスケジューラの「前回の実行結果」で失敗に気づけるようにするため）。
#
# 手動で試すとき: .\scripts\daily-update.ps1

$ErrorActionPreference = "Continue"

# Python が UTF-8 で出力するので、PowerShell 側も UTF-8 で読み書きする
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

. (Join-Path $PSScriptRoot "_config.ps1")

if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir | Out-Null }
$LogFile = Join-Path $LogDir ("daily-" + (Get-Date -Format "yyyyMMdd") + ".log")

function Write-Log($message) {
    $line = "[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $message
    Write-Host $line
    Add-Content -Path $LogFile -Value $line -Encoding utf8
}

function Invoke-Job($name) {
    Write-Log "$name を実行します"
    & $VenvPython -m "app.jobs.$name" 2>&1 |
        ForEach-Object { Add-Content -Path $LogFile -Value $_ -Encoding utf8 }
    $code = $LASTEXITCODE
    if ($code -eq 0) { Write-Log "$name 完了" } else { Write-Log "$name が失敗しました（終了コード $code）" }
    return $code
}

Write-Log "===== 日次更新を開始します ====="

if (-not $VenvPython -or -not (Test-Path $VenvPython)) {
    Write-Log "Python仮想環境が見つかりません。scripts\setup.ps1 を実行してください"
    exit 1
}

# ---- 1. PostgreSQL ----
if ($UseLocalPostgres) {
    if (-not (Test-Port $PgPort)) {
        Write-Log "PostgreSQL を起動します"
        Start-Process -FilePath (Join-Path $PgBin "pg_ctl.exe") `
            -ArgumentList "-D", "`"$PgData`"", "-l", "`"$PgData\server.log`"", "start" `
            -WindowStyle Hidden
    }
    # 再起動直後はポートが開いていても復旧処理中で接続を拒否するため、
    # ポートではなく pg_isready で実際に接続できるまで待つ
    $ready = $false
    for ($i = 1; $i -le 60; $i++) {
        & (Join-Path $PgBin "pg_isready.exe") -h localhost -p $PgPort -U $PgUser -d $PgDb | Out-Null
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
        if ($i -eq 5) { Write-Log "PostgreSQL の起動を待っています..." }
        Start-Sleep -Seconds 2
    }
    if (-not $ready) {
        Write-Log "PostgreSQL に接続できませんでした（120秒待機）。$PgData\server.log を確認してください"
        Write-Log "===== 日次更新を中止しました ====="
        exit 1
    }
    Write-Log "PostgreSQL 接続OK"
} else {
    Write-Log "DBはクラウドを使用します"
}

Set-Location $Backend
$env:PYTHONIOENCODING = "utf-8"
$env:PYTHONDONTWRITEBYTECODE = "1"

# ---- 2. KONAMI公式 / 3. Yahoo!フリマ ----
$failed = 0
if ((Invoke-Job "crawl_konami") -ne 0) { $failed++ }
if ((Invoke-Job "track_yahoo_flea") -ne 0) { $failed++ }

# 古いログを整理（30日より前を削除）
Get-ChildItem $LogDir -Filter "daily-*.log" -ErrorAction SilentlyContinue |
    Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-30) } |
    Remove-Item -Force -ErrorAction SilentlyContinue

if ($failed -gt 0) {
    Write-Log "===== 日次更新を終了しました（$failed 件のジョブが失敗） ====="
    exit 1
}

Write-Log "===== 日次更新を正常に終了しました ====="
exit 0
