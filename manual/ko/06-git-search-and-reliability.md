[English](../en/06-git-search-and-reliability.md) · **한국어** · [日本語](../ja/06-git-search-and-reliability.md) · [简体中文](../zh-CN/06-git-search-and-reliability.md) · [繁體中文](../zh-TW/06-git-search-and-reliability.md) · [Español](../es/06-git-search-and-reliability.md) · [Français](../fr/06-git-search-and-reliability.md) · [Deutsch](../de/06-git-search-and-reliability.md) · [매뉴얼 홈](README.md)

# 06. Git 소스 제어, 파일 검색 및 안정성

SuperMark는 터미널 창을 따로 열지 않고도 네이티브 Git 소스 제어, 작업 폴더 전체 검색·바꾸기, 그리고 데이터 유실을 방지하는 문서 보호 시스템을 바로 사용할 수 있습니다.

![Git 사이드바와 VS Code 스타일 Git Graph 모달](../images/10-git-panel-graph.png)

---

## 1. Git 저장소에서 열기 및 클린 상태 자동 Pull

- **Git 서버에서 열기…**: 상단 툴바의 Git 아이콘(또는 **파일 → Git 서버에서 열기…** / **도구 → Git 서버에서 열기…**)을 누르면 GitHub, GitLab, Bitbucket, Codeberg 및 일반 Git 서버의 HTTPS/SSH 저장소를 로컬 폴더에 클론하고 즉시 작업 폴더로 엽니다.
- **폴더 열기 시 자동 Pull**: Git 저장소가 연결된 폴더를 열었을 때 로컬 작업 트리가 깨끗(미저장 수정·충돌 없음)하고 `origin`보다 뒤처져 있다면 Fast-Forward 방식으로 자동 `git pull` (`git_auto_pull_on_open`)을 수행해 최신 원격 파일을 바로 동기화합니다.

---

## 2. 탐색기 실시간 Git 배지 및 Diff Gutter

- **탐색기 Git 배지**: 사이드바 **파일** 트리의 각 파일과 상위 폴더에 실시간 Git 상태가 표시됩니다:
  - **`A`** — 새로 추가 / 스테이지됨
  - **`M`** — `HEAD` 대비 수정됨
  - **`D`** — 삭제됨
  - **`!`** — 충돌 / 주의 상태
  - **폴더 수정 점(Dot) 표시** — 하위 파일에 커밋되지 않은 로컬 Git 변경이 있음을 알립니다.
- **Git Diff Gutter**: CodeMirror 6 에디터 왼쪽 여백에 `HEAD` 기준 **추가·수정·삭제** 줄이 색상 막대로 실시간 표시됩니다.

---

## 3. Git 사이드바 패널 및 VS Code 스타일 Git Graph

세그먼트 사이드바의 **Git** 탭에서 전체 Git 워크플로우를 처리합니다:

| 섹션 | 제공 기능 및 버튼 |
| --- | --- |
| **브랜치 및 원격 동기화** | 현재 브랜치 + Ahead/Behind(`main ↑1`), 원클릭 **Fetch**, **Pull**, **Push**, **Sync**, 브랜치 전환/생성/삭제, 원격 저장소(**Remotes**) 및 사용자 정보(`user.name` / `user.email`) 설정 |
| **보안 토큰 배지** | HTTPS 개인 액세스 토큰을 **Windows DPAPI**(`MarkEdit.secretStorage`)로 암호화 저장합니다. 사이드바 폭을 좁혀도 글자가 깨지지 않는 고정 높이 **`Token Saved`** 배지로 상태를 표시합니다 |
| **커밋 영역** | 커밋 메시지 입력, **Amend** 토글, **Undo**(직전 커밋 취소), **Commit & Push**, **Commit** (`Staged` / `Unstaged` 건수 표시) |
| **스테이지 및 변경 파일** | 인라인 Diff 미리보기, **Stage (`+`)**, **Unstage (`-`)**, **변경 내용 버리기(Discard)**, 일괄 **Stage All (`+ All`)** / **Unstage All (`- All`)** |
| **스태시 (`Stashes`)** | 작업 중인 변경 사항 **Stash (`+ Stash`)**, **Pop**, **Apply**, **Drop** |
| **Git Graph (`All` · `↻` · `⤢`)** | 색상 브랜치 레인, `HEAD`/브랜치/원격/태그 배지, 작성자·시각, 클릭 시 커밋 상세·변경 파일 통계 조회. **`⤢`** 버튼을 누르면 대형 **Git Graph** 모달이 열립니다 |
| **3-Way 병합 충돌 해결기** | 병합 충돌 발생 시 Current / Incoming / Resolved 내용을 비교해 에디터 안에서 바로 해결합니다 |

> [!NOTE]
> `git`이 시스템 기본 `PATH`에 없다면 **설정 → 일반 → 외부 애플리케이션 → Git**에서 실행 경로를 직접 지정할 수 있습니다.

---

## 4. 파일에서 찾기 및 바꾸기 (`Ctrl+Shift+F`)

![파일에서 찾기 및 바꾸기 사이드바](../images/11-search-in-files.png)

사이드바 **검색(`Search`)** 탭(또는 `Ctrl+Shift+F`)을 엽니다:

- Rust 기반 멀티파일 고속 검색으로 마크다운, 텍스트, 소스 파일 전체를 즉시 조회합니다.
- **대소문자 구분(`Aa`)**, **단어 단위 일치(`ab`)**, **정규 표현식(`.*`)** 토글 지원.
- 파일별 접기/펼치기 목록에서 일치 줄 번호와 강조된 문맥을 확인하고 클릭해 바로 점프하거나, 개별/전체 **모두 바꾸기(`Replace All`)**를 수행할 수 있습니다.

---

## 5. 인코딩, 외부 감시, 3-Way 병합, 버전 이력 및 핫 엑시트

- **인코딩 및 줄 끝 문자 보존**: **`UTF-8`**, **`UTF-8 BOM`**, **`UTF-16LE`**, **`UTF-16BE`**, **`EUC-KR / CP949`** 및 **`CRLF` / `LF` / `CR`**을 자동 감지해 보존합니다. **파일 → 인코딩으로 다시 열기**, **보기 → 줄 끝 문자**, 또는 하단 상태 표시줄 클릭으로 언제든 변환할 수 있습니다.
- **실시간 파일·설정 감시 (`notify`)**: 열린 파일, 작업 폴더, `settings.json`의 외부 변경을 실시간 반영합니다.
- **대화형 3-Way 병합**: SuperMark에서 저장하지 않은 편집 내용이 있는 상태에서 디스크 파일이 외부 수정되면 덮어쓰지 않고 **자동 병합 및 적용(Auto-Merge & Apply)** / **디스크 다시 불러오기(내 편집 백업)** / **내 편집 유지**를 선택할 수 있습니다.
- **로컬 버전 이력**: **파일 → 버전 이력 → 로컬 버전 찾아보기… / 로컬 버전 삭제…**에서 자동 저장 스냅샷을 탐색하고 복원합니다.
- **핫 엑시트(Hot Exit) 복구**: 저장하지 않은 탭 상태도 비정상 종료나 재실행 시 안전하게 복원됩니다.

---

[← 05. PKM, 백링크 및 지식 그래프](05-pkm-and-knowledge-graph.md) · **챕터 06** · [07. 뷰어, 다중 포맷 출판 및 외부 도구 연동 →](07-viewers-publishing-and-external-tools.md)
