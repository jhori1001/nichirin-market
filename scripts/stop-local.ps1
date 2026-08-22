# ローカル起動したものを止める
#
# 使い方: PowerShell で  .\scripts\stop-local.ps1
#
# PostgreSQL は pg_ctl で正しく停止させる（プロセスを強制終了するとデータ破損の恐れがあるため）。

$PgBin  = "D:\pgsql\bin"
$PgData = "D:\pgdata"

function Stop-Port($port, $label) {
    $conns = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
    if (-not $conns) { Write-Host "$label : 起動していません"; return }
    foreach ($c in $conns) {
        Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue
    }
    Write-Host "$label : 停止しました" -ForegroundColor Green
}

Stop-Port 3000 "画面 (Next.js)"
Stop-Port 8000 "API  (FastAPI)"

Write-Host "PostgreSQL : 停止中..."
& (Join-Path $PgBin "pg_ctl.exe") -D $PgData -m fast stop 2>&1 | Out-Null
Start-Sleep -Seconds 2
if (Get-NetTCPConnection -LocalPort 5433 -State Listen -ErrorAction SilentlyContinue) {
    Write-Host "PostgreSQL : 停止できませんでした" -ForegroundColor Red
} else {
    Write-Host "PostgreSQL : 停止しました" -ForegroundColor Green
}
