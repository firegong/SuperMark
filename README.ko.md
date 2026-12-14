# SuperMark

**SuperMark**는 macOS용 오픈소스 경량 마크다운 에디터 **[MarkEdit](https://github.com/MarkEdit-app/MarkEdit)** 를 모티브로, **Tauri v2 (Rust + Microsoft Edge WebView2)** 를 사용해 macOS와 Windows에서 동작하도록 새로 개발한 마크다운 에디터입니다.

SuperMark는 **SuperMark Format** — MultiMarkdown 6, Pandoc, markdown-it, Obsidian의 장점을 모은 통합 마크다운 방언 — 을 시험하고 선보이기 위해 만들어졌습니다. 전체 사양은 [SuperMark Format 저장소](https://github.com/firegong/Markdown-Super-Set-Format)를 참조하세요.

## 핵심 특징 (Core Highlights)

- **경량 네이티브 셸**: Electron 대신 macOS `WKWebView` / Windows `WebView2`와 Rust(`Tauri v2`) 네이티브 호스트를 결합했습니다.
- **검증된 에디터 엔진 (`CoreEditor`)**: CodeMirror 6 + Lezer 기반의 GitHub Flavored Markdown 에디터 코어 및 `markedit-api` 확장 런타임을 그대로 구동합니다.
- **크로스플랫폼 Fluent Chrome UI**:
  - 상단 검색 및 바꾸기 바 (`Cmd/Ctrl+F`, `Cmd/Ctrl+H` — 정규식, 대소문자, 단어 단위, 매치 카운터)
  - 실시간 필터링 목차(TOC) 팝오버 (`Cmd/Ctrl+Shift+O`) 및 문서/선택 영역 통계(CJK 단어 수 지원) 팝오버 (`Cmd/Ctrl+Shift+I`)
  - 줄 번호 이동 (`Cmd/Ctrl+G`), 확장 플러그인용 프롬프트 모달(`showTextBox`) 및 플로팅 컨텍스트 메뉴(`showContextMenu`)
- **폴더 사이드바**: 폴더를 열면 하위 폴더까지 재귀적으로 탐색하여 마크다운 파일만 트리로 표시하고, 현재 문서의 헤딩 아웃라인을 탭으로 전환해 보여줍니다.
- **완전한 문서 수명주기 (`DocumentManager`)**:
  - 다중 인코딩 자동 감지·보존 (`UTF-8`, `UTF-8 BOM`, `UTF-16LE`, `UTF-16BE`, `EUC-KR/CP949`) 및 줄바꿈(`CRLF`/`LF`) 유지
  - `.textbundle` 디렉터리 및 `.textpack` 압축 아카이브 직접 열기/저장
  - 외부 파일 변경 실시간 감시(`notify`), 자동 저장, 미저장 자동 백업(Hot Exit), 로컬 파일 버전 히스토리(`Versions/`), 닫기 전 저장 확인 가드
- **로컬 이미지 렌더링**: 마크다운 미리보기에서 문서 폴더 기준 상대 경로 이미지를 렌더링합니다.
- **확장 생태계 호환 (`%APPDATA%/SuperMark/` 또는 `~/Library/Application Support/SuperMark/`)**:
  - `scripts/*.js` 및 `styles/*.css` 자동 주입 (`__prepareScriptContexts__` / `__runScriptWithContext__`)
  - `MarkEdit.secretStorage` 영속 저장소 및 시스템 클립보드(`arboard`) 연동
- **확장 프로그램 시스템 (Extensions, 업스트림 호환)**:
  - `Extensions` 메뉴: 확장 탐색(GitHub 레지스트리), 업데이트 확인, URL에서 설치, 확장 폴더 열기, 확장 다시 로드
  - `extensions.json` 설정 (`$schema`, `registry.url`, `registry.updateBehavior`: quiet/notify/automatic/never)
  - 레지스트리 인덱스 조건부 GET(`If-None-Match` ETag, 1시간 TTL), sha256 무결성 검증, `minAppVersion` 호환성 검사
  - `Notify`: 하루 1회 업데이트 알림 대화상자 / `Automatic`: 자동 설치 후 에디터 재주입(reload)

---

## 앱 사용 설명서 (User Guide)

### 1. 작업 공간, 사이드바 및 분할 미리보기

![SuperMark 분할 미리보기 및 아웃라인](docs/images/01-split-preview.png)

- **파일 및 폴더 열기**: `.md`, `.txt`, `.textbundle`, `.textpack` 문서를 직접 열거나(`Cmd/Ctrl+O`), **File → Open Folder...**로 작업 폴더 전체를 엽니다.
- **사이드바 패널**: `Cmd/Ctrl+Shift+B`(에디터 내 `Cmd/Ctrl+B`)로 사이드바를 열고 닫을 수 있습니다. 왼쪽 액티비티 바에서 **Explorer**(`Cmd/Ctrl+Shift+E`), **Outline**(문서 제목 트리), **Search in Files**(`Cmd/Ctrl+Shift+F`), **Git** 패널을 전환합니다.
- **보기 모드 및 파서 선택**: **View** 메뉴에서 **Editor**, **Split Preview**(`Cmd/Ctrl+Shift+P`), **Markdown View**(`Cmd/Ctrl+Shift+V`)를 전환하고, 파서(**Extended**, **SuperMark Format**, **GFM**, **CommonMark**)를 선택할 수 있습니다.

### 2. 다이어그램·수식 렌더링 및 원클릭 그림 복사

- **다이어그램 및 수식 지원**: **Mermaid**, **PlantUML**, **D2**, **Graphviz (`dot`)**, **draw.io**, **LaTeX 수식**(`$...$`, `$$...$$`)을 미리보기에서 바로 렌더링합니다.
- **다이어그램·이미지 복사**: 렌더링된 다이어그램 카드 하단의 **`Source`**(원본 코드 확인)와 **`Copy Image`** 버튼으로 렌더링된 PNG 이미지를 클립보드에 바로 복사할 수 있습니다(Google Docs, Word, Notion 등 붙여넣기 지원). 일반 이미지에도 마우스를 올리면 우상단에 **`Copy`** 버튼이 나타나며, 프리뷰 텍스트 선택 복사 시 제목의 `#` 앵커와 숨겨진 다이어그램 소스는 자동으로 제외됩니다.
- **로컬 CLI 및 Kroki 서버 설정**: **Settings → General → Diagrams**에서 로컬 도구(`plantuml`, `d2`, OpenJDK 경로) 또는 Kroki 서버를 지정하고 **Check Local Tools**로 동작을 점검할 수 있습니다.

### 3. 검색·바꾸기, 다크 모드 및 빠른 탐색

![다크 모드 파일 탐색기 및 찾기/바꾸기](docs/images/02-dark-mode-find.png)

![목차 빠른 이동 팝오버](docs/images/03-toc-popover.png)

- **찾기 및 바꾸기**: `Cmd/Ctrl+F`(찾기) / `Cmd/Ctrl+H`(찾기 및 바꾸기)에서 대소문자 구분, 단어 단위, 정규식, 선택 영역 내 바꾸기를 지원합니다.
- **빠른 팝오버**: **목차 필터링**(`Cmd/Ctrl+Shift+O`), **문서 통계**(`Cmd/Ctrl+Shift+I`), **줄 번호 이동**(`Cmd/Ctrl+G`)으로 긴 문서를 빠르게 탐색합니다.
- **다크 / 라이트 테마**: **Settings → General** 또는 **View → Toggle Dark / Light Theme**로 화면 테마(`System`, `Light`, `Dark`)와 에디터·프리뷰 테마를 전환합니다.

### 4. 클립보드 이미지 붙여넣기 저장, 키 표기 및 설정

![SuperMark 설정 Assistant 탭](docs/images/04-settings-modal.png)

- **클립보드 이미지 자동 저장 붙여넣기 (VS Code 방식)**: 에디터에서 스크린샷이나 이미지 파일을 `Cmd/Ctrl+V`로 붙여넣으면 지정된 폴더(기본값: 문서 폴더 내 `assets/`, `.textbundle`은 번들 루트 `assets/`)에 `image.png`, `image-1.png`… 형태로 저장하고 `![alt](assets/image.png)` 링크를 자동 삽입합니다.
  - **Settings → Assistant → Image Paste → Image Folder**에서 `assets`, `.`, `images/${documentBaseName}` 등 VS Code 스타일 상대 경로와 토큰을 설정할 수 있습니다.
- **키보드 키 표기 (`kbd:[...]`)**: **SuperMark Format**에서 `kbd:[Ctrl+S]`, `kbd:[Esc]` 또는 HTML `<kbd>Ctrl</kbd>` 태그로 키보드 키를 표시할 수 있어 일반 대괄호 `[...]`와 충돌하지 않습니다.
- **SuperMark Caption Guidelines**: **Settings → Preview → SuperMark Caption Guidelines**에서 활성화하여 **다이어그램·표·코드·그림** 4종의 캡션을 일관되게 렌더링합니다(`<!-- diagram/table/code/figure title="..." -->`, 블록 앞 줄 `Diagram:`/`Table:`/`Code:`/`Figure:` 또는 `도표:`/`표:`/`코드:`/`그림:`, 속성 `{title="..."}`/`{caption="..."}`, 블록 뒤 `[Diagram: ...]` 등 지원).
- **기호 자동 치환 및 사용자 단축키**: **Settings → Assistant**에서 입력 자동 치환(`->` → `→`), 스니펫(`/date`, `/todo`, `/table`, `/puml`), 사용자 지정 단축키를 설정할 수 있습니다.

### 5. 주요 단축키 요약

| 기능 | 단축키 (`macOS` / `Windows`) |
| --- | --- |
| 새 파일 / 열기 / 저장 / 다른 이름으로 저장 | `Cmd/Ctrl+N`, `Cmd/Ctrl+O`, `Cmd/Ctrl+S`, `Cmd/Ctrl+Shift+S` |
| 분할 미리보기 / 마크다운 뷰 | `Cmd/Ctrl+Shift+P`, `Cmd/Ctrl+Shift+V` |
| 사이드바 토글 / 파일 탐색기 / 전체 파일 검색 | `Cmd/Ctrl+Shift+B` (`Cmd/Ctrl+B`), `Cmd/Ctrl+Shift+E`, `Cmd/Ctrl+Shift+F` |
| 찾기 / 바꾸기 / 줄 이동 | `Cmd/Ctrl+F`, `Cmd/Ctrl+H`, `Cmd/Ctrl+G` |
| 목차(TOC) / 문서 통계 | `Cmd/Ctrl+Shift+O`, `Cmd/Ctrl+Shift+I` |
| 환경설정 | `Cmd/Ctrl+,` |
| 내보내기 (PDF / PNG / JPG / HTML) / 인쇄 | **File → Export** / `Cmd/Ctrl+P` |

---

## 저장소 폴더 구조

```text
SuperMark/
├── README.md                                 # 프로젝트 개요 및 빌드 안내 (영어)
├── README.ko.md                              # 한국어 버전
├── LICENSE                                    # MIT License
├── .github/workflows/                        # CI 빌드 및 테스트 파이프라인
├── docs/                                     # 소프트웨어 공학 개발 산출물 (SDLC Artifacts)
├── packages/
│   └── core-editor/                          # MarkEdit CoreEditor (CodeMirror 6 + Fluent Chrome UI)
├── src-tauri/                                # 네이티브 호스트 (Rust / Tauri v2)
└── scripts/                                  # 코드 생성 및 빌드 자동화 스크립트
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
cargo test       # 인코딩, TextBundle/TextPack, 브리지, 버전 히스토리, 확장 로더 단위 테스트
cargo build --release
```

---

## 라이선스 및 출처

- 참고 프로젝트: [MarkEdit-app/MarkEdit](https://github.com/MarkEdit-app/MarkEdit) (MIT License, Copyright (c) cyanzhong and contributors)
- SuperMark는 MarkEdit을 모티브로 Tauri v2로 새로 개발한 프로젝트입니다.
- See `LICENSE` for the full license and third-party notices.
