[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
$Host.UI.RawUI.WindowTitle = "하얀감염 공식 웹 설명서 & 내장 미니게임 로컬 미리보기 서버"

$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $RepoRoot

Write-Host "======================================================================" -ForegroundColor Cyan
Write-Host "  [하얀감염 공식 HTML 설명서 & 플래시풍 웹 미니게임 미리보기]" -ForegroundColor Green
Write-Host "  브라우저에서 http://127.0.0.1:8787 주소를 자동으로 엽니다."
Write-Host "  종료하시려면 이 창을 닫거나 Ctrl+C 를 누르세요."
Write-Host "======================================================================" -ForegroundColor Cyan

Start-Process "http://127.0.0.1:8787/"
python -m http.server 8787 --bind 127.0.0.1