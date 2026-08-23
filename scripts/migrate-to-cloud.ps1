# ローカルの PostgreSQL の中身を、クラウドDB（Neon など）へ移す
#
# 使い方:
#   1. クラウドDBの接続文字列を環境変数に入れる（この画面にだけ貼る。ファイルには保存しない）
#        $env:CLOUD_DB = "postgresql://ユーザー:パスワード@ホスト/データベース?sslmode=require"
#   2. 実行
#        .\scripts\migrate-to-cloud.ps1
#
# 何をするか:
#   - ローカルDBを丸ごとダンプする（D:\nichirin-backup\ に保存）
#   - クラウドDBへ流し込む
#   - 件数を突き合わせて、移行できたか確認する
#
# 注意: クラウド側に既にデータがある場合は上書きされます（--clean）。

# ネイティブコマンド(psql/pg_dump)は警告を stderr に出すので、
# Stop にすると警告だけで中断してしまう。終了コードで判定する。
$ErrorActionPreference = "Continue"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$PgBin     = "D:\pgsql\bin"
$LocalHost = "localhost"
$LocalPort = 5433
$LocalUser = "nichirin"
$LocalDb   = "nichirin"
$BackupDir = "D:\nichirin-backup"

if (-not $env:CLOUD_DB) {
    Write-Host "環境変数 CLOUD_DB が設定されていません。" -ForegroundColor Red
    Write-Host '  $env:CLOUD_DB = "postgresql://ユーザー:パスワード@ホスト/DB名?sslmode=require"'
    exit 1
}

if (-not (Test-Path $BackupDir)) { New-Item -ItemType Directory -Path $BackupDir | Out-Null }
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$dump  = Join-Path $BackupDir "nichirin-$stamp.sql"

# ローカルDBのパスワードは backend\.env の DATABASE_URL から読み取る（コードに書かない）
$envFile = Join-Path (Split-Path -Parent $PSScriptRoot) "backend\.env"
if (-not (Test-Path $envFile)) { Write-Host "backend\.env が見つかりません" -ForegroundColor Red; exit 1 }
$dbUrl = (Get-Content $envFile | Select-String "^DATABASE_URL=").ToString() -replace "^DATABASE_URL=", ""
if ($dbUrl -notmatch "://[^:]+:([^@]+)@") { Write-Host "DATABASE_URL を解釈できません" -ForegroundColor Red; exit 1 }
$env:PGPASSWORD = $Matches[1]

# 企業ネットワークでは外向きの 5432 が塞がれていることがあるので先に確認する
if ($env:CLOUD_DB -match '@([^/:]+)') {
    $cloudHost = $Matches[1]
    Write-Host "=== 0. クラウドDBへの到達性を確認します ===" -ForegroundColor Cyan
    $reach = Test-NetConnection -ComputerName $cloudHost -Port 5432 -WarningAction SilentlyContinue
    if (-not $reach.TcpTestSucceeded) {
        Write-Host "  $cloudHost の 5432番ポートに到達できません" -ForegroundColor Red
        Write-Host "  ネットワークがDBポートを遮断している可能性が高いです（会社のファイアウォール等）"
        Write-Host "  docs/01_cloud_setup.md の「ポートが塞がれている場合」を参照してください"
        exit 1
    }
    Write-Host "  到達できました" -ForegroundColor Green
}

Write-Host "=== 1. ローカルDBをダンプします ===" -ForegroundColor Cyan
& (Join-Path $PgBin "pg_dump.exe") `
    -h $LocalHost -p $LocalPort -U $LocalUser -d $LocalDb `
    --no-owner --no-privileges --clean --if-exists `
    -f $dump
if ($LASTEXITCODE -ne 0) { Write-Host "ダンプに失敗しました" -ForegroundColor Red; exit 1 }
$sizeMb = [math]::Round((Get-Item $dump).Length / 1MB, 2)
Write-Host "  $dump ($sizeMb MB)" -ForegroundColor Green

Write-Host "=== 2. クラウドDBへ流し込みます ===" -ForegroundColor Cyan
# 接続文字列にパスワードが入っているので、画面には出さない
# Windows版psqlはオプションを接続文字列より前に置かないと無視する
& (Join-Path $PgBin "psql.exe") "-vON_ERROR_STOP=1" -q -f $dump -d $env:CLOUD_DB
if ($LASTEXITCODE -ne 0) { Write-Host "流し込みに失敗しました（終了コード $LASTEXITCODE）" -ForegroundColor Red; exit 1 }
Write-Host "  完了" -ForegroundColor Green

Write-Host "=== 3. 件数を突き合わせます ===" -ForegroundColor Cyan
$sql = "select (select count(*) from cards) || ' / ' || (select count(*) from sale_listings) || ' / ' || (select count(*) from daily_prices)"
$local = (& (Join-Path $PgBin "psql.exe") -h $LocalHost -p $LocalPort -U $LocalUser -d $LocalDb -t -A -c $sql).Trim()
$cloud = (& (Join-Path $PgBin "psql.exe") -t -A -c $sql -d $env:CLOUD_DB).Trim()

Write-Host "  cards / sale_listings / daily_prices"
Write-Host "  ローカル : $local"
Write-Host "  クラウド : $cloud"
if ($local -eq $cloud) {
    Write-Host "  一致しました。移行成功です" -ForegroundColor Green
} else {
    Write-Host "  一致しません。内容を確認してください" -ForegroundColor Red
    exit 1
}

Write-Host ""
Write-Host "次の手順:" -ForegroundColor Yellow
Write-Host "  1. backend\.env の DATABASE_URL をクラウドのものに書き換える"
Write-Host "     （形式: postgresql+psycopg://ユーザー:パスワード@ホスト/DB名?sslmode=require）"
Write-Host "  2. GitHub の Secrets に同じ値を DATABASE_URL として登録する"
Write-Host "  3. ローカルの日次タスクを止める（二重にアクセスしないため）"
Write-Host '     Unregister-ScheduledTask -TaskName "NichirinMarket-DailyUpdate" -Confirm:$false'
