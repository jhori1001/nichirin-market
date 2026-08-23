# 起動したものを止める
#
#   .\scripts\stop-local.ps1
#
# PostgreSQL は pg_ctl で正しく停止させる
# （プロセスを強制終了するとデータが壊れることがあるため）。

$ErrorActionPreference = "Continue"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

. (Join-Path $PSScriptRoot "_config.ps1")

function Stop-Port($port, $label) {
    $conns = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
    if (-not $conns) { Write-Host "$label : 起動していません"; return }
    foreach ($c in $conns) { Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue }
    Write-Host "$label : 停止しました" -ForegroundColor Green
}

Stop-Port $WebPort "画面 (Next.js)"
Stop-Port $ApiPort "API  (FastAPI)"

if ($UseLocalPostgres -and $PgBin) {
    Write-Host "PostgreSQL : 停止中..."
    & (Join-Path $PgBin "pg_ctl.exe") -D $PgData -m fast stop 2>&1 | Out-Null
    Start-Sleep -Seconds 2
    if (Test-Port $PgPort) {
        Write-Host "PostgreSQL : 停止できませんでした" -ForegroundColor Red
    } else {
        Write-Host "PostgreSQL : 停止しました" -ForegroundColor Green
    }
} else {
    Write-Host "PostgreSQL : クラウドのため何もしません"
}
