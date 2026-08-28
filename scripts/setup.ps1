# 新しいPCで最初に1回だけ実行するセットアップ
#
#   .\scripts\setup.ps1                  … クラウドDB（Neon等）を使う場合
#   .\scripts\setup.ps1 -LocalPostgres   … このPC内にPostgreSQLを置く場合
#
# やること:
#   1. Python / Node.js があるか確認
#   2. Python仮想環境を作って依存パッケージを入れる
#   3. （-LocalPostgres のとき）PostgreSQL のZIP版を落として初期化する
#   4. backend\.env を作る
#   5. フロントエンドの依存を入れてビルド
#   6. DBのテーブルを作り、カードマスタを取り込む
#
# 事前に必要なもの: Git / Python 3.12以上 / Node.js 20以上

[CmdletBinding()]
param(
    [switch]$LocalPostgres,
    [string]$PgInstallDir = "C:\pgsql",
    [string]$PgDataDir = "C:\pgdata",
    [int]$PgPortParam = 5433
)

$ErrorActionPreference = "Continue"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$Root     = Split-Path -Parent $PSScriptRoot
$Backend  = Join-Path $Root "backend"
$Frontend = Join-Path $Root "frontend"

function Step($n, $msg) { Write-Host "`n=== $n. $msg ===" -ForegroundColor Cyan }
function Ok($msg)   { Write-Host "  $msg" -ForegroundColor Green }
function Warn($msg) { Write-Host "  $msg" -ForegroundColor Yellow }
function Fail($msg) { Write-Host "  $msg" -ForegroundColor Red }

# ---------------------------------------------------------------- 1. 前提
Step 1 "必要なものを確認します"

$python = $null
foreach ($c in @("py -3.12", "py -3", "python")) {
    $parts = $c -split " "
    $exe = Get-Command $parts[0] -ErrorAction SilentlyContinue
    if (-not $exe) { continue }
    $v = & $parts[0] $parts[1..($parts.Length-1)] --version 2>&1
    if ($v -match "Python 3\.(1[2-9]|[2-9]\d)") { $python = $c; Ok "Python: $v ($c)"; break }
}
if (-not $python) {
    Fail "Python 3.12以上が見つかりません。https://www.python.org/downloads/ から入れてください"
    exit 1
}

$npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $npm) { Fail "Node.js が見つかりません。https://nodejs.org/ から入れてください"; exit 1 }
Ok "Node.js: $(& node --version)"

# ---------------------------------------------------------------- 2. Python環境
Step 2 "Python仮想環境を作ります"
$venvDir = Join-Path $Root ".venv"
$venvPython = Join-Path $venvDir "Scripts\python.exe"
if (-not (Test-Path $venvPython)) {
    $parts = $python -split " "
    & $parts[0] $parts[1..($parts.Length-1)] -m venv $venvDir
}
if (-not (Test-Path $venvPython)) { Fail "仮想環境の作成に失敗しました"; exit 1 }
& $venvPython -m pip install --quiet --disable-pip-version-check --upgrade pip
& $venvPython -m pip install --quiet --disable-pip-version-check -r (Join-Path $Backend "requirements.txt")
if ($LASTEXITCODE -ne 0) { Fail "依存パッケージのインストールに失敗しました"; exit 1 }
Ok "$venvDir に作成しました"

# ---------------------------------------------------------------- 3. PostgreSQL
$pgBin = ""
if ($LocalPostgres) {
    Step 3 "PostgreSQL を用意します（インストーラは使いません）"
    $pgBin = Join-Path $PgInstallDir "bin"
    if (-not (Test-Path (Join-Path $pgBin "pg_ctl.exe"))) {
        $zip = Join-Path $env:TEMP "postgresql-binaries.zip"
        Write-Host "  ZIP版をダウンロードしています（約320MB）..."
        curl.exe -L --silent --show-error -o $zip "https://sbp.enterprisedb.com/getfile.jsp?fileid=1260422"
        Expand-Archive -Path $zip -DestinationPath (Split-Path -Parent $PgInstallDir) -Force
        Remove-Item $zip -Force -ErrorAction SilentlyContinue
    }
    if (-not (Test-Path (Join-Path $pgBin "pg_ctl.exe"))) { Fail "PostgreSQL の展開に失敗しました"; exit 1 }
    Ok "$PgInstallDir に用意しました"

    if (-not (Test-Path (Join-Path $PgDataDir "PG_VERSION"))) {
        $pw = Read-Host "ローカルDBに設定するパスワードを決めてください" -AsSecureString
        $plain = [Runtime.InteropServices.Marshal]::PtrToStringAuto(
            [Runtime.InteropServices.Marshal]::SecureStringToBSTR($pw))
        $pwFile = Join-Path $env:TEMP "pgpw.txt"
        Set-Content -Path $pwFile -Value $plain -NoNewline -Encoding ascii
        & (Join-Path $pgBin "initdb.exe") -D $PgDataDir -U nichirin -A scram-sha-256 --pwfile=$pwFile -E UTF8 --locale=C | Out-Null
        Remove-Item $pwFile -Force
        Add-Content -Path (Join-Path $PgDataDir "postgresql.conf") -Encoding utf8 -Value @"

# nichirin-market 用
port = $PgPortParam
listen_addresses = 'localhost'
timezone = 'Asia/Tokyo'
"@
        Ok "$PgDataDir を初期化しました"
        $script:NewDbPassword = $plain
    }

    Start-Process -FilePath (Join-Path $pgBin "pg_ctl.exe") `
        -ArgumentList "-D", "`"$PgDataDir`"", "-l", "`"$PgDataDir\server.log`"", "start" -WindowStyle Hidden
    for ($i = 1; $i -le 60; $i++) {
        & (Join-Path $pgBin "pg_isready.exe") -h localhost -p $PgPortParam -U nichirin | Out-Null
        if ($LASTEXITCODE -eq 0) { break }
        Start-Sleep -Seconds 2
    }
    if ($script:NewDbPassword) {
        $env:PGPASSWORD = $script:NewDbPassword
        & (Join-Path $pgBin "createdb.exe") -h localhost -p $PgPortParam -U nichirin -E UTF8 -T template0 --locale=C nichirin 2>$null
    }
    Ok "起動しました (port $PgPortParam)"
} else {
    Step 3 "PostgreSQL はクラウドのものを使います（このPCには入れません）"
}

# ---------------------------------------------------------------- 4. .env
Step 4 "backend\.env を作ります"
$envFile = Join-Path $Backend ".env"
if (Test-Path $envFile) {
    Warn "既にあるので変更しません: $envFile"
} else {
    if ($LocalPostgres) {
        $dbUrl = "postgresql+psycopg://nichirin:$($script:NewDbPassword)@localhost:$PgPortParam/nichirin"
    } else {
        Write-Host "  クラウドDBの接続文字列を貼り付けてください"
        Write-Host "  （Neonの Connect でコピーしたもの。postgresql:// で始まる形）"
        $raw = Read-Host "  接続文字列"
        if (-not $raw) { Fail "接続文字列が空です"; exit 1 }
        # このアプリのドライバ指定に合わせる
        $dbUrl = $raw -replace "^postgresql://", "postgresql+psycopg://"
    }
    @"
# このファイルは git に含まれません（パスワードが入るため）
DATABASE_URL=$dbUrl
STORAGE_DIR=../storage
CRAWLER_USER_AGENT=NichirinMarketBot/0.1 (personal card price tracker)
CRAWLER_CONTACT=
KONAMI_INTERVAL_SEC=3.0
KONAMI_IMAGE_INTERVAL_SEC=1.0
YAHOO_FLEA_INTERVAL_SEC=3.0
TZ=Asia/Tokyo
LOG_LEVEL=INFO
"@ | Set-Content -Path $envFile -Encoding utf8
    Ok "作成しました"
}

# ---------------------------------------------------------------- 5. マシン設定
Step 5 "このPC用の設定を保存します"
$cfg = Join-Path $PSScriptRoot "local.config.ps1"
@"
# このPC固有の設定（git に含まれません）
`$VenvPython      = "$venvPython"
`$UseLocalPostgres = `$$($LocalPostgres.IsPresent.ToString().ToLower())
`$PgBin           = "$pgBin"
`$PgData          = "$PgDataDir"
`$PgPort          = $PgPortParam
`$PgUser          = "nichirin"
`$PgDb            = "nichirin"
"@ | Set-Content -Path $cfg -Encoding utf8
Ok "$cfg"

# ---------------------------------------------------------------- 6. DB初期化
Step 6 "データベースのテーブルを作ります"
Push-Location $Backend
$env:PYTHONIOENCODING = "utf-8"
& $venvPython -m alembic upgrade head 2>&1 | Select-Object -Last 2
if ($LASTEXITCODE -ne 0) { Fail "マイグレーションに失敗しました。接続文字列を確認してください"; Pop-Location; exit 1 }
Ok "完了"

Step 7 "カードマスタを取り込みます（60枚）"
& $venvPython -m app.jobs.master_csv import 2>&1 | Select-Object -Last 2

Step 8 "カード画像を取得します（数分かかります）"
& $venvPython -m app.jobs.crawl_konami 2>&1 | Select-Object -Last 6
Pop-Location

# ---------------------------------------------------------------- 9. フロント
Step 9 "画面をビルドします"
Push-Location $Frontend
& $npm.Source install --no-audit --no-fund 2>&1 | Select-Object -Last 2
$env:NEXT_TELEMETRY_DISABLED = "1"
& $npm.Source run build 2>&1 | Select-String "Compiled successfully|Failed"
Pop-Location

. (Join-Path $PSScriptRoot "_config.ps1")

Write-Host "`n=== セットアップ完了 ===" -ForegroundColor Green
Write-Host "起動する : .\scripts\start-local.ps1" -ForegroundColor Yellow
Write-Host "画面     : http://localhost:$WebPort"
