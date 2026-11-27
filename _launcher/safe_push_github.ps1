[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
$Host.UI.RawUI.WindowTitle = "하얀감염 GitHub 보안 검증 후 안전 업로드 도우미"

$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $RepoRoot

Write-Host "======================================================================" -ForegroundColor Cyan
Write-Host "  [1/3] 업로드 전 API Key · Steam 계정 · 개인경로 전수 보안 검사 실행..." -ForegroundColor Yellow
Write-Host "======================================================================" -ForegroundColor Cyan

python scripts/verify_git_security.py
if ($LASTEXITCODE -ne 0) {
    Write-Host "[차단됨] 보안 검사에서 민감 항목이 발견되어 GitHub 업로드를 중단했습니다." -ForegroundColor Red
    Read-Host "엔터(Enter) 키를 누르면 닫힙니다"
    exit 1
}

Write-Host ""
$ExistingRemote = git remote get-url origin 2>$null
if (-not $ExistingRemote) {
    Write-Host "[2/3] 업로드할 GitHub 빈 저장소 주소를 입력해 주세요" -ForegroundColor Cyan
    Write-Host "      예시: https://github.com/계정명/white-infection.git" -ForegroundColor DarkGray
    $RepoUrl = Read-Host "GitHub 저장소 URL"
    if ([string]::IsNullOrWhiteSpace($RepoUrl)) {
        Write-Host "주소가 입력되지 않아 종료합니다." -ForegroundColor Yellow
        exit 0
    }
    git remote add origin $RepoUrl.Trim()
} else {
    Write-Host "[2/3] 연결된 원격 저장소: $ExistingRemote" -ForegroundColor Green
}

Write-Host ""
Write-Host "[3/3] main 브랜치를 GitHub 원격 저장소로 푸시합니다..." -ForegroundColor Yellow
git add -A
python scripts/verify_git_security.py
if ($LASTEXITCODE -ne 0) { exit 1 }
git status --short
$HasDiff = git status --porcelain
if ($HasDiff) {
    git commit -m "Update White Infection official web manual and standalone release"
}
git push -u origin main
if ($LASTEXITCODE -eq 0) {
    Write-Host ""
    Write-Host "[완료] GitHub 업로드가 성공했습니다!" -ForegroundColor Green
    Write-Host "GitHub 저장소 Settings -> Pages -> Deploy from branch (main / root) 를 켜시면 웹페이지가 즉시 공개됩니다." -ForegroundColor Cyan
} else {
    Write-Host "[안내] GitHub 로그인 창 또는 권한을 확인한 뒤 다시 실행해 주세요." -ForegroundColor Yellow
}
Read-Host "엔터(Enter) 키를 누르면 닫힙니다"