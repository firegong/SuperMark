# SuperMark

**SuperMark**는 macOS용 오픈소스 경량 마크다운 에디터 **[MarkEdit](https://github.com/MarkEdit-app/MarkEdit)** 를 모티브로, **Tauri v2 (Rust + Microsoft Edge WebView2 / WKWebView)** 를 사용해 macOS와 Windows에서 동작하도록 새로 개발한 크로스플랫폼 마크다운 에디터입니다.

SuperMark는 **SuperMark Format** — MultiMarkdown 6, Pandoc, markdown-it, Obsidian의 장점을 모은 통합 마크다운 방언 — 을 시험하고 선보이기 위해 만들어졌습니다. 전체 사양은 [SuperMark Format 저장소](https://github.com/firegong/Markdown-Super-Set-Format)를 참조하세요.

---

## v0.5.0 주요 업데이트

- **하단 상태 표시줄(Status Bar)**: 클릭 가능한 `Ln X, Col Y`(줄 이동), 실시간 `CRLF`/`LF`/`CR` 줄바꿈 전환, 인코딩 표시, 문서 언어 표시, 단어/글자 수(통계 팝오버)를 제공합니다.
- **멀티 페이지 PDF / PNG / JPG / HTML 내보내기**: 페이지 크기(`A4`/`Letter`), 방향, 페이지 범위(`1-3, 5`) 및 실시간 썸네일 미리보기를 갖춘 내보내기 모달과 `<!-- pb -->` 페이지 나누기, `only-pdf` / `only-html` 조건부 블록을 지원합니다.
- **복사 친화적 Callout 문자 심볼**: `> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]`, `> [!CAUTION]` 블록이 그래픽 `<svg>` 대신 유니코드 문자 심볼(`ⓘ`, `✦`, `‼︎`, `⚠︎`, `⊘`)로 렌더링되어 Google Docs, Word, Notion 등으로 복사·붙여넣기해도 기호가 그대로 유지됩니다.
- **SuperMark Caption Guidelines 4종 완비**: **다이어그램·표·코드 블록·그림** 4종 모두에 대해 일관된 번호·레이블 캡션 규칙을 지원합니다.
- **외부 파일 변경 3-Way Merge 및 OS 보안 저장소**: 외부에서 수정된 파일 충돌 시 청크 단위 병합(`Use Mine` / `Use Disk` / `Keep Both`), 삭제/이름 변경 보호, Windows DPAPI 및 macOS Keychain 기반 `MarkEdit.secretStorage`를 지원합니다.
- **분할/마크다운 뷰 Find 스크롤 동기화 & 소스 파일 지원**: Find 검색 이동 시 분할 미리보기/마크다운 뷰도 해당 위치로 함께 스크롤되며, `.rs`, `.py`, `.ts`, `.c` 등 텍스트·소스 코드 파일도 구문 강조 미리보기로 열 수 있습니다.

---

## 핵심 특징 (Core Highlights)

- **경량 네이티브 셸**: Electron 대신 macOS `WKWebView` / Windows `WebView2`와 Rust(`Tauri v2`) 네이티브 호스트를 결합했습니다.
- **검증된 에디터 엔진 (`CoreEditor`)**: CodeMirror 6 + Lezer 기반 마크다운 에디터 코어, 라이브 인라인 미리보기(`livePreview`), `markedit-api` 확장 런타임을 구동합니다.
- **완전한 문서 수명주기 (`DocumentManager`)**:
  - 다중 인코딩 자동 감지·보존 (`UTF-8`, `UTF-8 BOM`, `UTF-16LE`, `UTF-16BE`, `EUC-KR/CP949`) 및 줄바꿈(`CRLF`/`LF`/`CR`) 유지
  - `.textbundle` 디렉터리 및 `.textpack` 압축 아카이브 직접 열기/저장 (**File → Open TextBundle...**, 끌어다 놓기)
  - 외부 파일 변경 실시간 감시(`notify`), 자동 백업(Hot Exit), 로컬 파일 버전 히스토리(`Versions/`, 보존 정책 자동 정리), 충돌 시 3-Way Merge, 닫기 전 저장 확인 가드
- **OS 보안 확장 생태계 & 자동 업데이트**:
  - `scripts/*.js` 및 `styles/*.css` 자동 주입, Windows DPAPI / macOS Keychain으로 보호되는 `MarkEdit.secretStorage`, GitHub 레지스트리 확장 관리자, 서명된 인앱 자동 업데이트(`latest.json`)를 지원합니다.

---

## 앱 사용 설명서 (v0.5.0)

### 1. 작업 공간, 사이드바, 분할 미리보기 및 상태 표시줄

![SuperMark v0.5.0 분할 미리보기, 아웃라인 및 상태 표시줄](docs/images/01-split-preview.png)

- **파일, TextBundle 및 폴더 열기**:
  - 마크다운(`.md`), 일반 텍스트(`.txt`), 소스 코드(`.rs`, `.py`, `.ts`, `.js`, `.c`, `.cpp`, `.json`, `.yaml` 등), `.textbundle`/`.textpack` 파일을 **File → Open...**(`Cmd/Ctrl+O`), **File → Open TextBundle...** 또는 창으로 직접 끌어다 놓아(Drag & Drop) 열 수 있습니다.
  - **File → Open Folder...**로 작업 폴더 전체를 열 수 있으며, 지원하지 않는 바이너리 파일은 세션을 손상시키지 않도록 안전하게 차단됩니다.
- **액티비티 바 & 사이드바 패널**:
  - `Cmd/Ctrl+Shift+B`(에디터 내 `Cmd/Ctrl+B`)로 사이드바를 열고 닫습니다. 왼쪽 액티비티 바에서 **Explorer**(`Cmd/Ctrl+Shift+E`), **Outline**(실시간 헤딩 목차), **Search in Files**(`Cmd/Ctrl+Shift+F`), **Source Control(Git)** 패널을 전환합니다.
- **보기 모드 및 스크롤 동기화**:
  - **View** 메뉴에서 **Editor**, **Split Preview**(`Cmd/Ctrl+Shift+P`), **Markdown View**(`Cmd/Ctrl+Shift+V`)를 전환합니다.
  - 에디터와 미리보기는 양방향으로 스크롤이 동기화되며, Find 검색 이동 시에도 미리보기 화면이 해당 블록으로 맞춰 이동합니다.
- **하단 상태 표시줄(Status Bar)**:
  - 좌측에는 현재 문서 언어(`Markdown` 또는 코드 언어)를 표시합니다.
  - 우측의 **`Ln X, Col Y`**(클릭 시 줄 이동), **`LF`/`CRLF`/`CR`**(클릭 시 줄바꿈 순환 전환), **`UTF-8`** 인코딩, **`N words`**(클릭 시 문서 통계 팝오버)로 현재 상태를 즉시 확인·전환할 수 있습니다.

---

### 2. SuperMark Format: 콜아웃, 캡션, 다이어그램 및 수식

![SuperMark Format 콜아웃 심볼, 캡션, 코드 블록 및 TabSet 화면](docs/images/03-supermark-showcase.png)

- **마크다운 파서 선택**: **View** 메뉴 또는 **Settings**에서 **SuperMark Format**, **Extended**, **GFM**, **CommonMark** 중 원하는 파서를 선택할 수 있습니다.
- **복사 가능한 Callout 문자 심볼**:
  - `> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]`, `> [!CAUTION]` 및 Obsidian 별칭·접이식(`> [!tip]+` / `> [!bug]-`)을 지원합니다.
  - 헤더 아이콘을 `<svg>` 대신 유니코드 문자 심볼(`ⓘ`, `✦`, `‼︎`, `⚠︎`, `⊘`)로 렌더링해 Google Docs, Word, Notion 등에 복사해도 기호가 누락되지 않습니다.
- **SuperMark Caption Guidelines (4종 블록 지원)**:
  - **Settings → Preview → SuperMark Caption Guidelines**를 켜면 **다이어그램·표·코드 블록·그림** 4종의 캡션이 일관된 규칙으로 번호·레이블이 부여됩니다.
    - 주석 속성: `<!-- diagram/table/code/figure title="..." -->`
    - 블록 앞 줄 레이블: `Diagram:` / `Table:` / `Code:` / `Figure:` 또는 한국어 `도표:` / `표:` / `코드:` / `그림:`
    - 인라인 속성 `{title="..."}` / `{caption="..."}` 및 블록 뒤 `[Diagram: ...]` 표기 지원
- **다이어그램·수식 렌더링 및 원클릭 복사**:
  - **Mermaid**, **PlantUML**, **D2**, **Graphviz (`dot`)**, **draw.io**, **LaTeX 수식**(`$...$`, `$$...$$`)을 미리보기에서 바로 렌더링합니다.
  - 다이어그램 카드의 **`Source`** 버튼(원본 코드 확인 + 우상단 `Copy` 버튼)과 **`Copy Image`** 버튼(렌더링된 PNG 이미지를 클립보드에 즉시 복사)을 제공합니다. 일반 그림에도 마우스를 올리면 **`Copy`** 버튼이 나타나며, 프리뷰 텍스트 선택 복사 시 제목의 `#` 기호와 숨겨진 다이어그램 소스는 자동 제외됩니다.
  - **Settings → General → Diagrams**에서 로컬 도구(`plantuml`, `d2`, OpenJDK 경로)나 Kroki 서버를 지정하고 **Check Local Tools**로 동작 상태를 확인할 수 있습니다.
- **키보드 키 표기, TabSet 및 출력 조건 블록**:
  - `kbd:[Ctrl+S]` 또는 `<kbd>Ctrl</kbd>` 문법으로 일반 대괄호 `[...]`와 충돌 없이 키캡을 렌더링합니다.
  - `::::{.tabset}` / `:::{.tab title="..."}` 탭 블록, `<!-- pb -->` 페이지 나누기, PDF/HTML 분기 블록(`.only-pdf` / `.only-html`)을 지원합니다.

---

### 3. 다크 모드, VS Code형 찾기/바꾸기 및 빠른 탐색

![다크 모드 파일 탐색기 및 VS Code형 찾기/바꾸기 바](docs/images/02-dark-mode-find.png)

![목차 빠른 이동 팝오버](docs/images/04-toc-popover.png)

- **찾기 및 바꾸기 (`Cmd/Ctrl+F`, `Cmd/Ctrl+H`)**:
  - VS Code 스타일의 통합 찾기/바꾸기 바에서 **대소문자 구분(`Aa`)**, **단어 단위(`ab`)**, **정규식(`.*`, `$0`·캡처 그룹 치환 포함)**, **선택 영역 내 찾기/바꾸기**, 실시간 매치 카운터를 지원합니다.
  - 검색 결과 이동 시 분할 뷰·마크다운 뷰의 렌더링 화면도 함께 이동해 강조 표시됩니다.
- **빠른 탐색 팝오버**:
  - **목차(TOC) 필터링**(`Cmd/Ctrl+Shift+O`), **문서 통계**(`Cmd/Ctrl+Shift+I`), **줄 번호 이동**(`Cmd/Ctrl+G`)으로 긴 문서를 빠르게 오갈 수 있습니다.
- **다크 / 라이트 테마**:
  - **Settings → General** 또는 **View → Toggle Dark / Light Theme**으로 외관(`System`, `Light`, `Dark`)과 에디터·프리뷰 테마 쌍을 전환합니다.

---

### 4. 전체 파일 검색, Git 연동 및 파일 무결성 보호

![작업 폴더 전체 파일 검색 패널](docs/images/05-search-in-files.png)

![사이드바 Git 소스 제어 패널](docs/images/06-git-panel.png)

- **전체 파일 검색 (`Cmd/Ctrl+Shift+F`)**: 열린 폴더 내 지원 파일 전체를 대상으로 대소문자·단어·정규식 검색 및 일괄 바꾸기(**Replace All**)를 수행하고, 클릭한 줄로 바로 이동합니다.
- **내장 Git 소스 제어 패널**: 현재 브랜치와 push/pull 상태(`↑`/`↓`), **Staged Changes**와 **Changes** 목록, 스테이징/언스테이징/변경 취소, 인라인 Diff 비교, 커밋 작성까지 사이드바에서 처리합니다.
- **외부 변경 감지 & 3-Way Merge**:
  - 저장된 상태에서 외부 프로그램이 파일을 수정하면 자동으로 최신 내용을 다시 불러옵니다.
  - 미저장 편집 내용이 있는 상태에서 파일이 외부 변경되면 **3-Way Merge** 대화상자가 열려 충돌 구간마다 `Use Mine` / `Use Disk` / `Keep Both`를 선택할 수 있습니다.
  - 외부에서 파일이 삭제되거나 이름이 바뀐 경우에도 **Save As / Keep Open / Close** 안내를 통해 작업 유실을 막아줍니다.

---

### 5. 멀티 페이지 PDF, PNG/JPG 이미지 및 HTML 내보내기

![PDF 및 이미지 내보내기 모달](docs/images/07-pdf-export-modal.png)

- **File → Export**에서 **PDF**, **PNG**, **JPG**, **HTML**로 문서를 내보낼 수 있습니다:
  - 용지 크기(`A4` / `Letter`), 방향(`Portrait` / `Landscape`), 여백, 페이지 범위(`1-3, 5`)를 설정하고 실시간 페이지 썸네일을 미리 확인한 뒤 저장합니다.
  - `<!-- pb -->` / `<!-- pagebreak -->` 페이지 구분선과 `outputFormat`(`only-pdf` / `only-html`) 조건이 내보내기 포맷에 맞춰 자동 적용됩니다.

---

### 6. 클립보드 이미지 저장, 환경설정 및 확장 프로그램

![환경설정 Assistant 탭: 이미지 붙여넣기 폴더 및 텍스트 치환](docs/images/08-settings-assistant.png)

![환경설정 Preview 탭: SuperMark Caption Guidelines 및 테마 커스터마이저](docs/images/09-settings-preview.png)

- **클립보드 이미지 자동 저장 붙여넣기 (VS Code 방식)**:
  - 스크린샷이나 이미지 파일을 `Cmd/Ctrl+V`로 붙여넣으면 지정 폴더(기본 `assets/`, `.textbundle`은 번들 루트 `assets/`)에 `image.png`, `image-1.png`… 형태로 저장하고 `![alt](assets/image.png)` 링크를 자동 삽입합니다.
  - **Settings → Assistant → Image Paste → Image Folder**에서 `assets`, `.`, `images/${documentBaseName}` 등 상대 경로와 토큰을 지정할 수 있습니다.
- **기호 자동 치환 & 단축키 편집기**:
  - 입력 즉시 기호 치환(`->` → `→`, `!=` → `≠`), 스니펫 확장(`/date`, `/todo`, `/table`, `/puml`), VS Code 스타일 사용자 단축키 커스터마이징을 지원합니다.
- **미리보기 테마 커스터마이저 & 캡션 설정**:
  - **Settings → Preview**에서 **SuperMark Caption Guidelines**를 켜고 끌 수 있으며, 기본 **SuperMark Light / Dark**를 포함한 16개 테마별로 본문·제목·표·코드 색상을 실시간 미리보기로 조정할 수 있습니다.
- **확장 프로그램 및 인앱 업데이트**:
  - GitHub 레지스트리 확장 탐색·설치, `scripts/*.js`·`styles/*.css` 자동 주입, DPAPI/Keychain 기반 `MarkEdit.secretStorage`, 그리고 **SuperMark → Check for Updates...**를 통한 서명된 자동 업데이트를 지원합니다.

---

### 7. 주요 단축키 요약

| 기능 | 단축키 (`macOS` / `Windows`) |
| --- | --- |
| 새 파일 / 열기 / 저장 / 다른 이름으로 저장 | `Cmd/Ctrl+N`, `Cmd/Ctrl+O`, `Cmd/Ctrl+S`, `Cmd/Ctrl+Shift+S` |
| 분할 미리보기 / 마크다운 뷰 | `Cmd/Ctrl+Shift+P`, `Cmd/Ctrl+Shift+V` |
| 사이드바 토글 / 파일 탐색기 / 전체 파일 검색 | `Cmd/Ctrl+Shift+B` (`Cmd/Ctrl+B`), `Cmd/Ctrl+Shift+E`, `Cmd/Ctrl+Shift+F` |
| 찾기 / 바꾸기 / 줄 이동 | `Cmd/Ctrl+F`, `Cmd/Ctrl+H`, `Cmd/Ctrl+G` |
| 목차(TOC) / 문서 통계 | `Cmd/Ctrl+Shift+O`, `Cmd/Ctrl+Shift+I` |
| 다크 / 라이트 테마 전환 | **View → Toggle Dark / Light Theme** |
| 환경설정 | `Cmd/Ctrl+,` |
| 내보내기 (PDF / PNG / JPG / HTML) / 인쇄 | **File → Export** / `Cmd/Ctrl+P` |

---

## 저장소 폴더 구조

```text
SuperMark/
├── README.md                                 # 프로젝트 개요 및 v0.5.0 사용 설명서 (영어)
├── README.ko.md                              # 한국어 버전
├── LICENSE                                   # MIT License
├── .github/workflows/                        # CI 및 릴리즈 파이프라인 (Windows & macOS)
├── docs/                                     # 소프트웨어 공학 개발 산출물 & 스크린샷
│   ├── 01-requirements/                      # 타당성 분석 및 SRS
│   ├── 02-architecture/                      # 시스템 아키텍처 및 Native↔Web RPC 명세
│   ├── 03-design/                            # 수명주기, 파서/프리뷰, 테마, v0.6+ PKM 설계서
│   ├── 04-roadmap/                           # 구현 로드맵 및 대용량 렌더링 성능 계획
│   ├── 05-testing/                           # 테스트 및 검증 계획
│   ├── 06-release/                           # 릴리즈 및 업데이터 절차서
│   └── images/                               # v0.5.0 사용 설명서 화면 캡처
├── packages/
│   └── core-editor/                          # CoreEditor (CodeMirror 6 + Fluent Chrome UI + ts-gyb 코드 생성)
├── src-tauri/                                # 네이티브 호스트 (Rust / Tauri v2)
│   ├── src/bridge/                           # 양방향 브리지 디스패처, 생성된 DTO, SecretStorage
│   ├── src/diagrams/                         # 로컬 CLI / Kroki 다이어그램 렌더링 및 도구 탐지기
│   ├── src/document/                         # 문서 세션, 인코딩, TextBundle/TextPack, 버전 히스토리, 감시자
│   ├── src/extensions/                       # 사용자 스크립트(.js) / 스타일(.css) 로더 및 레지스트리 다운로더
│   ├── src/menu/                             # 네이티브 메뉴바 및 단축키 라우터
│   ├── src/settings/                         # EditorConfig 및 settings.json 관리자
│   ├── src/pdf.rs                            # 멀티 페이지 PDF / PNG / JPG 내보내기 백엔드
│   ├── src/git.rs                            # 사이드바 Git 연동
│   ├── src/search.rs                         # 작업 폴더 전체 파일 검색 및 바꾸기
│   └── src/updates.rs                        # 인앱 업데이터 핸들러
└── scripts/                                  # 빌드 및 자동화 스크립트
```

---

## 빌드 및 테스트 방법 (Build & Verification)

### 1. `CoreEditor` 프론트엔드 번들 빌드 및 테스트
```bash
cd packages/core-editor
yarn install
yarn test        # Jest 스위트 실행
yarn build       # ESLint + TypeScript 검사 + 단일 HTML 번들(dist/index.html) 생성
```

### 2. Tauri v2 (Rust) 네이티브 호스트 테스트 및 빌드
```bash
cd src-tauri
cargo test       # 인코딩, TextBundle/TextPack, 브리지, 버전 히스토리, 다이어그램, 검색, PDF 단위 테스트
cargo build --release
```

---

## 라이선스 및 출처

- 참고 프로젝트: [MarkEdit-app/MarkEdit](https://github.com/MarkEdit-app/MarkEdit) (MIT License, Copyright (c) cyanzhong and contributors)
- SuperMark는 MarkEdit을 모티브로 Tauri v2로 새로 개발한 프로젝트입니다.
- See `LICENSE` for the full license and third-party notices.
