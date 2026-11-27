# -*- coding: utf-8 -*-
"""
하얀감염 (White Infection) Git 보안 게이트키퍼 (verify_git_security.py)
- API Key / GitHub PAT / Cloud Secret / Private Key 정규식 정밀 탐지
- Steam 계정·세션 파일(steam_api*.dll, steam_appid.txt, *.vdf, ssfn*) 혼입 차단
- Godot 서명 자격증명(export_credentials.cfg, *.keystore) 및 로컬 사용자 경로 차단
- Git pre-commit 훅 자동 설치 지원 (--install-hook)
"""

import os
import re
import subprocess
import sys
import zipfile
from pathlib import Path

FORBIDDEN_FILENAMES_RE = re.compile(
    r"(?i)^(?:"
    r"\.env(?:\..+)?|"
    r"site\.env|"
    r"steam_appid\.txt|"
    r"steam_api(?:64)?\.dll|"
    r"libsteam_api\.(?:so|dylib)|"
    r"loginusers\.vdf|config\.vdf|.*steam_autocloud\.vdf|"
    r"ssfn.*|"
    r"export_credentials\.cfg|"
    r".*\.(?:pem|key|p12|pfx|jks|keystore|wisave|wal|db|sqlite|sqlite3)|"
    r"_mcp 열쇠\.txt|_mcp 문\.json|mcp 열쇠\.json"
    r")$"
)

ALLOWED_ENV_EXAMPLE = {".env.example"}

SECRET_REGEXES = [
    ("AWS Access Key", re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b")),
    ("GitHub Token (PAT)", re.compile(r"\b(?:ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b")),
    ("Google/Gemini API Key", re.compile(r"\bAIza[0-9A-Za-z\-_]{35}\b")),
    ("OpenAI/Anthropic Key", re.compile(r"\bsk-(?:proj-|ant-)?[A-Za-z0-9\-_]{24,}\b")),
    ("Slack/Discord Webhook or Token", re.compile(r"\bxox[baprs]-[A-Za-z0-9\-]{10,}\b")),
    ("Private Key PEM Header", re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----")),
    ("MCP Secret Key", re.compile(r"\bgbk_[A-Za-z0-9_\-]{8,}\b")),
    (
        "Hardcoded Secret/Steam/API Assignment",
        re.compile(
            r"""(?i)\b(?:api[_-]?key|secret[_-]?key|access[_-]?token|auth[_-]?token|steam[_-]?web[_-]?api[_-]?key|steam[_-]?password|passwd|password)\b\s*[:=]\s*["'](?!(?:YOUR_|CHANGE_ME|PLACEHOLDER|<|\$\{|example|dummy|none|null|""))[A-Za-z0-9_\-\.~+/]{12,}["']"""
        ),
    ),
]

USER_HOME_RE = re.compile(r"(?i)[C-Z]:[\\/]+Users[\\/]+(?!(?:Public|Default)\b)[A-Za-z0-9_.\-]+")

TEXT_EXTS = {
    ".html", ".css", ".js", ".mjs", ".json", ".md", ".txt",
    ".toml", ".rs", ".ron", ".json5", ".godot", ".gdextension",
    ".cfg", ".bat", ".ps1", ".py", ".yml", ".yaml", ".svg",
}

SKIP_DIRS = {".git", "target", "node_modules", "__pycache__", "_비밀(깃 제외)"}


def scan_repository(repo_root: Path) -> list[str]:
    errors: list[str] = []
    self_file = Path(__file__).resolve()

    gi = repo_root / ".gitignore"
    if not gi.exists():
        errors.append("[CRITICAL] .gitignore 파일이 누락되었습니다.")
    else:
        gi_text = gi.read_text(encoding="utf-8", errors="replace")
        for must_have in ("steam_api64.dll", "steam_appid.txt", "export_credentials.cfg", ".env", "*apikey*", "*secret*"):
            if must_have not in gi_text:
                errors.append(f"[CRITICAL] .gitignore 필수 차단 규칙 누락: {must_have}")

    for dirpath, dirnames, filenames in os.walk(repo_root):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        for fname in filenames:
            fpath = (Path(dirpath) / fname).resolve()
            if fpath == self_file:
                continue
            rel = fpath.relative_to(repo_root).as_posix()

            if fname.lower() not in ALLOWED_ENV_EXAMPLE and FORBIDDEN_FILENAMES_RE.match(fname):
                errors.append(f"[FORBIDDEN_FILE] 민감/계정/세션 의심 파일 발견: {rel}")
                continue

            # ZIP 릴리즈 아카이브 내부에도 steam_api*.dll, export_credentials.cfg 등 민감 파일이 들어가지 않았는지 검사!
            if fpath.suffix.lower() == ".zip":
                try:
                    with zipfile.ZipFile(fpath, "r") as zf:
                        for zname in zf.namelist():
                            base = Path(zname).name
                            if base and FORBIDDEN_FILENAMES_RE.match(base):
                                errors.append(f"[ZIP_FORBIDDEN_ENTRY] {rel} 내부 금지 파일 혼입: {zname}")
                except zipfile.BadZipFile:
                    errors.append(f"[CORRUPT_ZIP] 손상된 압축 파일: {rel}")
                continue

            if fpath.suffix.lower() in TEXT_EXTS:
                try:
                    content = fpath.read_text(encoding="utf-8", errors="replace")
                except OSError:
                    continue
                for line_no, line in enumerate(content.splitlines(), start=1):
                    for label, rgx in SECRET_REGEXES:
                        if rgx.search(line):
                            errors.append(f"[SECRET_LEAK:{label}] {rel}:{line_no}")
                    if USER_HOME_RE.search(line):
                        errors.append(f"[USER_PATH_LEAK] 로컬 사용자 계정 경로 노출: {rel}:{line_no}")

    # Git 저장소가 초기화된 경우 추적 목록에 금지 파일이 올라갔는지 2차 검증
    if (repo_root / ".git").exists():
        proc = subprocess.run(
            ["git", "-C", str(repo_root), "ls-files"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
        )
        if proc.returncode == 0:
            for tracked in proc.stdout.splitlines():
                tname = Path(tracked).name
                if tname.lower() not in ALLOWED_ENV_EXAMPLE and FORBIDDEN_FILENAMES_RE.match(tname):
                    errors.append(f"[GIT_TRACKED_FORBIDDEN] Git 인덱스 추적 금지 파일: {tracked}")
                if "zero sievert" in tracked.lower():
                    errors.append(f"[CLEANROOM_VIOLATION] 레퍼런스 폴더 Git 추적 감지: {tracked}")

    return errors


def install_pre_commit_hook(repo_root: Path) -> None:
    hooks_dir = repo_root / ".git" / "hooks"
    if not hooks_dir.exists():
        return
    hook_path = hooks_dir / "pre-commit"
    hook_body = (
        "#!/bin/sh\n"
        "# Auto-generated security gatekeeper for White Infection\n"
        "python scripts/verify_git_security.py\n"
        "if [ $? -ne 0 ]; then\n"
        "  echo '[BLOCKED] Security gatekeeper detected sensitive data or forbidden files. Commit aborted.'\n"
        "  exit 1\n"
        "fi\n"
    )
    hook_path.write_text(hook_body, encoding="utf-8", newline="\n")


def main() -> int:
    repo_root = Path(__file__).resolve().parent.parent
    if "--install-hook" in sys.argv:
        install_pre_commit_hook(repo_root)

    errs = scan_repository(repo_root)
    if errs:
        print(f"[SECURITY_FAIL] {len(errs)}개의 보안 위반 항목이 탐지되었습니다:")
        for e in errs:
            print(f"  - {e}")
        return 1

    print("[SECURITY_PASS] 0 leaks, 0 Steam/API credentials, 0 personal paths, 0 forbidden files tracked.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
