<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="SuperMark app icon" width="96" height="96">
</p>

# SuperMark

[English](README.md) · **한국어** · [日本語](README.ja.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md)

**SuperMark**는 **Tauri v2 (Rust + Microsoft Edge WebView2)** 로 구동되는 **Windows 11**용 마크다운 에디터입니다.

경량 네이티브 셸 위에 **CoreEditor (CodeMirror 6)**, **SuperMark Format**, Git 소스 제어, 지식 그래프, BibTeX/CSL 인용, 읽기 북마크, Pandoc·PDF/이미지 출판, 내장 PDF 뷰어, 다이어그램 및 코드 청크 실행까지 하나의 데스크톱 앱에서 제공합니다.

영문 사용 설명서는 [README.md](README.md)를, 전체 마크업 사양은 [SuperMark Format 저장소](https://github.com/firegong/Markdown-Super-Set-Format)를 참조하세요.

---

## v1.0.0 주요 기능 요약

- **SuperBook 스타일 상단 툴바 & 자동 숨김/고정 사이드바**: 44px 상단 툴바 좌측 빠른 실행(`사이드바 토글` — **450ms 길게 누르면 고정/해제 전환**, `파일 열기`, `폴더 열기`, `Git에서 열기`, `Quick Open`, `환경설정`), 중앙 `Edit / Preview / Split` 세그먼트 전환기, 우측 보조 도구(`줄 번호`, `문서 속성`, `북마크`, `Hybrid`, `Tools`)를 제공합니다. 6개 가로 세그먼트 탭(`Files`, `Outline`, `Search`, `Git`, `Links`, `Bookmarks`) 사이드바는 고정하지 않으면 에디터 입력/외부 클릭 시 자동으로 접힙니다.
- **내장 PDF·이미지 뷰어 & 확장형 다중 포맷 내보내기**: `.pdf` 문서(텍스트 선택·자동 새로고침)뿐 아니라 그림 파일(`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.bmp`, `.ico`, `.avif`, `.tiff`)도 에디터 탭의 전용 뷰어(`Fit`/`100%`/확대·축소/`Reload`/`Open Externally`)로 바로 열 수 있습니다. 기본 내장 **PDF / PNG / JPG / HTML** 내보내기(6슬롯 머리글·바닥글 텍스트·PNG/JPG 포함)에 더해, **Extensions → Manage Exporters...**(`firegong/SuperMark-extensions`)에서 **HWPX (`.hwpx`)**, **Word (`.docx`)**, **EPUB (`.epub`)**, **Standalone HTML (Pandoc)**, **Obsidian Markdown**, **Interactive Slides**, **Styled Web Article**, **AsciiDoc** 확장을 필요 시 설치해 사용할 수 있습니다.
- **완전한 Git 관리, 자동 Pull, 탐색기 Git 배지, Git Graph & Diff Gutter**: 툴바 아이콘이나 **File → Open from Git Server...** 로 저장소를 바로 복제하고, Git 폴더 열기 시 깨끗한 브랜치는 원격 변경 사항을 **자동 Pull(`git_auto_pull_on_open`)** 하며 탐색기에 **`A`/`M`/`D`/`!`** 수정 표시를 띄워 줍니다. 에디터 좌측 **Git Diff Gutter**, 스테이징/커밋/Amend/되돌리기/브랜치/Stash/Sync/충돌 해결/토큰 관리 및 VS Code 스타일 **Git Graph**까지 통합 지원합니다.
- **작업 폴더 북마크 & JSON 태그 설정 (`.supermark/bookmark.json`)**: 문서당 1개 추적되는 **다음 읽을 곳(`reading`)** 과 다중 위치 태그(`revisit`, `important`, `todo`, 사용자 정의 태그)를 저장하고, 본문 편집 후에도 앵커 텍스트 매칭으로 줄 위치를 자동 보정합니다. 프리뷰 텍스트 선택 서식(`Highlight`, `Bold`, `Italic`)·북마크 추가와 `<폴더>/.supermark/bookmark.json` 태그 커스터마이징을 지원합니다.
- **목차 구조 편집, PKM & 학술 출판**: **Outline** 패널에서 헤딩·섹션 순서 이동 및 레벨 승격/강등, **Backlinks**, **중첩 태그(`#parent/child`)**, 인터랙티브 **지식 그래프**, 좌우 **Reference Note 패널**, **링크·첨부 리소스 진단기**, `.bib`/CSL-JSON `@citekey` 자동완성, 요소별 세밀 제어가 가능한 **Hybrid View**, 옵트인 코드 실행 청크(`.cache/<label>`), **About SuperMark** / **Help → Licenses...** 를 완비했습니다.

---

## 핵심 아키텍처 특징

- **경량 네이티브 셸 (Tauri v2 / Rust)**: Electron 대신 Windows 11 `WebView2`와 Rust 호스트를 결합하고, 비동기 네이티브 파일/알림 다이얼로그(`AsyncFileDialog` / `AsyncMessageDialog`), 검색, Git, 지식 그래프, 인용, Pandoc, PDF, 다이어그램 CLI 실행을 처리합니다.
- **검증된 에디터 코어 (`CoreEditor`)**: CodeMirror 6 + Lezer 마크다운 엔진, 요소별 토글 가능한 `Hybrid View`, Git Diff Gutter, `MarkEdit` 확장 API 런타임을 단일 HTML 번들(`dist/index.html`) 및 온디맨드 정적 리소스(`dist/vendor/`, `dist/fonts/`, `dist/assets/`)로 구동합니다.
- **완전한 문서 수명주기 (`DocumentManager`)**:
  - 다중 인코딩(`UTF-8`, `UTF-8 BOM`, `UTF-16LE`, `UTF-16BE`, `EUC-KR/CP949`)과 줄바꿈(`CRLF`/`LF`/`CR`) 자동 감지·보존
  - `.textbundle` / `.textpack` 아카이브(**File → Open TextBundle...**) 및 `.pdf` 내장 뷰어 탭
  - 외부 파일·작업 폴더·`settings.json` 실시간 변경 감시(`notify`), Hot Exit 백업 복구, 로컬 버전 히스토리(`Versions/`), 충돌 시 **3-Way Merge** 대화상자
- **OS 통합, 확장 프로그램 & 자동 업데이트**: Windows 11 탐색기 컨텍스트 메뉴 연동, 기본 **SuperMark** Light/Dark 테마 쌍 + 사용자/GitHub 테마 확장(`scripts/*.js`, `styles/*.css`, 라이트·다크 겸용 샘플 생성기), OS 보안 `MarkEdit.secretStorage`(Windows DPAPI), 서명된 인앱 자동 업데이트(`latest.json`)를 지원합니다.

---

## 상세 사용 설명서 (v1.0.0)

### 1. 상단 툴바, 세그먼트 사이드바, 문서 탭 및 상태 표시줄

- **상단 툴바 (`44px`)**:
  - **좌측 그룹**: **Toggle Sidebar**(짧게 클릭 시 토글, **약 450ms 길게 누르면 고정(Pin)/해제 전환**), **Open File**, **Open Folder**, **Quick Open**, **Settings**.
  - **중앙 보기 모드 전환기**: **Edit**, **Preview**, **Split** 모드를 즉시 전환합니다.
  - **우측 그룹**: **줄 번호 토글**(Edit/Split에서 표시), **문서 속성(Properties)**, **북마크 팝오버**, **Hybrid View 토글**, **Tools 드롭다운**(속성, Hybrid View, 읽는 위치 표시, 지식 그래프, 참조 노트 패널, 명령 팔레트, Git 클론, Manage Theme, PDF 내보내기, 환경설정).
- **6개 가로 탭 세그먼트 사이드바**:
  - 상단 세그먼트 바에서 **Files**, **Outline**, **Search**, **Git**, **Links**, **Bookmarks** 패널을 전환합니다.
  - 고정(Pin)하지 않은 상태에서는 외부 클릭이나 에디터 타이핑 시 사이드바가 자동으로 접혀 편집 공간을 넓혀 줍니다.
- **탐색기 & 폴더 관리**:
  - 마크다운(`.md`), 일반 텍스트(`.txt`), 소스 코드(`.rs`, `.py`, `.ts`, `.js`, `.c`, `.cpp`, `.json`, `.yaml` 등), `.textbundle`/`.textpack`, `.pdf` 문서 및 그림 파일(`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.bmp`, `.ico`, `.avif`, `.tiff`)을 **File → Open...**(`Ctrl+O`), **File → Open TextBundle...**, 탐색기 클릭 또는 Drag & Drop으로 열 수 있습니다.
  - **File → Open Folder...** 로 폴더를 열면 `.supermark`·`.github` 등 점(`.`)으로 시작하는 숨김 폴더까지 표시되고 Git 자동 Pull 및 **`A`/`M`/`D`/`!`** 수정 배지·폴더 점이 표시되며 외부 파일 변경이 실시간 반영됩니다. 열린 폴더는 **File → Fold Close** 메뉴로 언제든 닫을 수 있습니다.
  - 탐색기 우클릭 메뉴에서 **New File**, **New Folder**, **Rename**, **Delete**, **Open as Reference Note**, **Reveal in File Manager** 를 실행합니다.
- **둥근 문서 탭 & 세션 복원**:
  - `Ctrl+T`(새 탭), `Ctrl+Alt+W`(닫기), `Ctrl+Shift+T`(닫은 탭 다시 열기), `Ctrl+Tab` / `Ctrl+PageDown` / `Ctrl+PageUp`(탭 전환), 탭 우클릭(고정/다른 탭 닫기)을 지원합니다. **Settings → General → Startup Behavior → Last Session** 설정 시 마지막 열린 탭과 작업 폴더를 복원합니다.
- **하단 상태 표시줄**: 문서 언어, 클릭 가능한 **`Ln X, Col Y`**(줄 이동), **`LF`/`CRLF`/`CR`**(줄바꿈 전환), 인코딩, 예상 읽기 시간(`~N min read`), 단어 수·목표 진행률을 표시합니다.

---

### 2. 편집 모드, Hybrid View, 목차 편집기 및 생산성 도구

- **4가지 편집/보기 조합**:
  - **Edit**: 순수 CodeMirror 6 소스 에디터(전체 너비 현재 줄 강조 및 오버레이 스크롤바 지원).
  - **Hybrid View**(**Settings → Editor → Hybrid View** 또는 상단 툴바 **Hybrid** 버튼): 비활성 줄의 마크다운 기호를 숨기고 인터랙티브 표(`+ Row`, `+ Col`, `Align`, `Edit`), 그림, 다이어그램, `![[note]]` 임베드, 수식, 콜아웃, 체크박스를 인라인 렌더링합니다. `livePreviewElements` 옵션으로 요소별 인라인 렌더링 여부를 개별 설정할 수 있으며, **Split View**에서는 중복 표시를 막기 위해 인라인 위젯이 일시 중지됩니다.
  - **Preview** (`Ctrl+Shift+V`) & **Split View** (`Ctrl+Shift+P`): 양방향 스크롤 동기화(**View → Sync Preview Scroll**) 및 Find 하이라이트 동기화를 지원합니다.
- **목차 구조 편집 (Outline Editor)**:
  - **Outline** 탭에서 문서 헤딩으로 점프할 뿐 아니라 섹션 순서를 위/아래로 이동하거나 헤딩 레벨을 한 단계 승격/강등할 수 있습니다.
- **Quick Open (`Ctrl+Alt+P`), Command Palette (`F1`) & 슬래시 커맨드 (`/`)**:
  - `Ctrl+Alt+P`로 작업 폴더 파일을 빠르게 열고(`@제목`으로 헤딩 이동, `:줄번호`로 줄 이동), `F1`(또는 `>`)으로 모든 명령과 현재 단축키를 검색 실행합니다.
  - 줄 시작/공백 뒤 `/` 입력으로 헤딩, 콜아웃, 다이어그램, 수식, 표, `TabSet`, 캡션, 페이지 나누기를 즉시 삽입합니다.
- **단어 자동완성, 선택 툴바, 속성 카드 & 표 편집기**:
  - **Suggest While Typing**으로 한글·유니코드·영문 단어를 자동완성하고, 텍스트 선택 시 플로팅 서식 툴바를 제공합니다. YAML 프런트매터는 **Properties 카드**로 편집하며, 표 셀 `Tab`/`Enter` 정렬(한글 폭 정렬, `^^`/`<<` 병합 보존) 및 Excel/TSV 자동 표 변환 붙여넣기를 지원합니다.

---

### 3. 북마크 및 읽기 태그 (`.supermark/bookmark.json`)

- **위치 저장 & 프리뷰 선택 메뉴**:
  - 상단 툴바 **Bookmarks** 버튼, 사이드바 **Bookmarks** 탭, 에디터/프리뷰 우클릭(**Bookmark / Tag…**) 또는 **Preview** 텍스트 선택 메뉴(**Highlight / Bold / Italic / Bookmark / Tag…**)로 위치를 기록할 수 있습니다.
  - **다음 읽을 곳(`reading`)** 은 문서당 1개만 유지되어 마지막 읽은 지점을 추적하며, **`revisit`**, **`important`**, **`todo`** 및 사용자 정의 태그는 여러 위치에 메모와 함께 누적 저장됩니다. 본문이 수정되어 줄 번호가 밀려도 저장된 앵커 텍스트로 정확한 줄을 찾아갑니다.
- **폴더 내 JSON 저장 & 태그 커스터마이징 (`.supermark/bookmark.json`)**:
  - 작업 폴더를 열면 `<폴더>/.supermark/bookmark.json` 파일이 자동 생성되며(기존 `.supermark/bookmarks.json`이 있는 폴더는 자동 마이그레이션), 다음과 같이 태그 정의(`tags`)와 북마크(`bookmarks`)가 함께 저장됩니다:
    ```json
    {
      "version": 1,
      "tags": [
        { "id": "reading", "label": "다음 읽을 곳", "icon": "📍", "mode": "single", "color": "#2563eb" },
        { "id": "revisit", "label": "다시 보기", "icon": "🔖", "mode": "multi", "color": "#d97706" },
        { "id": "important", "label": "중요", "icon": "⭐", "mode": "multi", "color": "#dc2626" },
        { "id": "todo", "label": "확인 필요", "icon": "❓", "mode": "multi", "color": "#7c3aed" }
      ],
      "bookmarks": []
    }
    ```
  - 북마크 패널 상단의 **`⚙️ bookmark.json`** 버튼을 클릭하면 해당 JSON 파일을 에디터 탭으로 바로 열어 태그 이름·아이콘·색상·단일/다중 모드를 수정할 수 있으며, 저장 즉시 패널에 반영됩니다.

---

### 4. SuperMark Format: 콜아웃, 캡션, 다이어그램, 코드 실행 & 학술 인용

- **파서 선택**: **SuperMark Format**(`super`, Rust 네이티브 고속 파서 내장)이 기본으로 포함되며, 추가 파서(**Extended Markdown**, **GFM**, **CommonMark**, **micromark**, **gMarkdown**)는 **Extensions → Manage Parsers...**(`firegong/SuperMark-extensions`)에서 필요 시 설치해 **View → Markdown Parser** 또는 **Settings**에서 전환할 수 있습니다.
- **복사 가능한 콜아웃 & 인용 블록 색상 통일**:
  - `> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]`, `> [!CAUTION]` 및 접이식(`> [!tip]+` / `-`) 콜아웃에 유니코드 문자 심볼(`ⓘ`, `✦`, `‼︎`, `⚠︎`, `⊘`)을 사용해 Word·Google Docs·Notion 복사를 지원하며, 인용 블록 안의 표·볼드·이탤릭 폰트 색상을 테마에 맞춰 통일합니다.
- **SuperMark Caption Guidelines (4종 블록 지원)**:
  - **다이어그램·표·코드 블록·그림** 4종에 일관된 캡션 번호와 제목을 부여합니다(`<!-- diagram/table/code/figure title="..." -->`, `Diagram:`/`Table:`/`Code:`/`Figure:`, `도표:`/`표:`/`코드:`/`그림:`, `[Diagram: ...]`, `{title="..."}` / `{caption="..."}`).
- **다이어그램 (`SVG` / `format: png`) & LaTeX 수식**:
  - **Mermaid**, **PlantUML**, **D2**, **Graphviz (`dot`)**, **draw.io**, **LaTeX**(`$...$`, `$$...$$` 및 `$$...$$ (8.1)` 한 줄 수식)를 렌더링합니다. 다이어그램 카드에서 **`Source`**(코드 복사 포함)와 **`Copy Image`**(PNG 클립보드 복사)를 지원하며 `#| format: png` 또는 `{plantuml format=png}`으로 PNG 직접 렌더링도 가능합니다.
- **실행 코드 청크 (§13) & `.cache/<label>` 캐싱 (§13.5, §14.4)**:
  - `{python run}`, `{node run}`, `{sh run}`, `{pwsh run}` 청크는 **프런트매터 `execute: true` + Settings → Preview → Execute Code Chunks** 두 조건이 모두 켜진 경우에만 실행되며(타임아웃 1–60초, 256 KB 제한), `#| label: ...` 지정 시 `<문서폴더>/.cache/<label>.json`에 결과를 캐싱합니다.
- **학술 인용 (`@citekey`) & 임베드**: `.bib`/CSL-JSON 기반 `@` 인용 키 자동완성 및 `# References` 생성, `![[note]]` / `![[note#Heading]]`, `::::{.tabset}`, `kbd:[...]`, `<!-- pb -->`, `.only-pdf` / `.only-html` 지원.

---

### 5. 지식 그래프, 백링크, 중첩 태그, 참조 노트 & 진단

- **Links 패널**: 현재 문서의 **Backlinks**, **Unlinked Mentions**, 계층형 **중첩 태그(`#parent/child`) 트리** 조회 및 작업 폴더 전체 **Rename Tag**.
- **인터랙티브 지식 그래프 (`View → Knowledge Graph...`)**: **Workspace / Local (1-hop) / Local (2-hop)** 보기 전환, 노드 검색, 드래그·확대/축소, 클릭 이동.
- **참조 노트 패널 (`View → Toggle Reference Note Pane`)**: 읽기 전용 **Rendered / Source** 분할 패널로 참고 문서를 고정해 두고 편집.
- **링크 자동 리팩토링 & 진단기**: 탐색기에서 `.md` 파일 이름 변경 시 관련 링크를 자동 갱신하고, **View → Workspace Link & Asset Check...** 로 깨진 링크·누락 이미지·고아 첨부 파일을 검사/정리합니다.

---

### 6. 전체 파일 검색, Git 소스 제어, Git Graph & 파일 무결성

- **찾기/바꾸기 (`Ctrl+F`, `Ctrl+H`) & 전체 파일 검색 (`Ctrl+Shift+F`)**: 대소문자(`Aa`), 단어(`ab`), 정규식(`.*`, `$0`/`$1`), 선택 영역 내 검색, Split/Preview 스크롤 동기화, **Replace All** 일괄 치환을 지원합니다.
- **내장 Git & Git Graph (`Git` 탭)**:
  - **File → Open from Git Server...** 로 원격 저장소 클론.
  - **Staged / Changes**, 인라인 Diff, **Commit / Amend / Undo Last Commit**, 브랜치 생성/전환/병합/삭제, Stash, Fetch/Pull/Push/Sync, 리모트·Git 설정·액세스 토큰 관리, 3-Way 충돌 해결 도우미, 에디터 **Git Diff Gutter**, VS Code 스타일 **Git Graph** 시각화 지원.
- **외부 변경 감시 & 3-Way Merge**: 미수정 문서는 자동 리로드, 수정 중인 문서가 외부에서 변경되면 **3-Way Merge**(`Use Mine` / `Use Disk` / `Keep Both`) 창을 제공합니다.

---

### 7. 내장 PDF·이미지 뷰어, Export 확장, 슬라이드 & 인쇄

- **내장 PDF & 이미지 뷰어 탭**:
  - `.pdf` 파일을 열면 선택 가능한 텍스트 레이어가 포함된 뷰어 탭으로 열리며, 파일이 재생성되면 자동으로 최신 내용을 반영합니다.
  - 그림 파일(`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.bmp`, `.ico`, `.avif`, `.tiff`)을 열면 전용 이미지 뷰어 탭(`IMG` 배지)에서 확대/축소(`−`, `+`, `Fit`, `100%`), 원본 해상도 확인, `Reload`, `Open Externally`를 사용할 수 있습니다.
- **기본 내보내기 (`File → Export → PDF / PNG / JPG / HTML`)**: 용지 크기(`A4`/`Letter`), 방향, 페이지 범위, 6슬롯 좌/중/우 머리글·바닥글(텍스트 토큰 + `PNG`/`JPG` 그림) 및 본문 사이 옅은 구분선, 워터마크, 썸네일 미리보기를 지원합니다.
- **확장형 Export 포맷 (`Extensions → Manage Exporters...`)**:
  - **`firegong/SuperMark-extensions`** 저장소에서 **HWPX (`.hwpx`)**, **Word (`.docx`)**, **EPUB (`.epub`)**, **Standalone HTML (Pandoc)**, **Obsidian Markdown (`.md`)**, **Interactive Slides (`.html`)**, **Styled Web Article (`.html`)**, **AsciiDoc (`.adoc`)** 확장을 설치하면 `File → Export` 메뉴와 Command Palette에 자동으로 추가됩니다.
- **외부 앱 경로 연동 (`Settings → General / Diagrams`)**: `pandoc`, `java`, `plantuml`, `d2`, `graphviz` (`dot`), `git` 실행 파일을 자동 탐색·연결하고 연결 상태와 수동 경로 지정을 지원합니다.
- **슬라이드 미리보기 (`View → Slide Preview`) & 무잘림 인쇄 (`Ctrl+P`)**.

---

### 8. 테마, 타이포그래피, 템플릿, 확장 프로그램 & About / Licenses

- **테마 쌍 & UI/사이드바 글꼴**: 기본 내장 **SuperMark** 라이트/다크 테마 쌍만 기본 제공하며, **Extensions → Manage Theme...** 에서는 Light/Dark 모드를 모두 지원하는 테마 확장(`supermark-theme-sample.js` 샘플 생성기 포함)만 필터링해 설치·관리합니다. **Settings**에서 UI/사이드바 폰트 크기·서체(`uiFontSize/Family`, `sidebarFontSize/Family`)와 프리뷰 테마별 스타일을 세부 조정할 수 있습니다.
- **이미지 붙여넣기, 템플릿, 기호 치환 & 단축키**: 클립보드 이미지 자동 저장(`assets/`, `.textbundle`), `.md` 템플릿(`File → New from Template...`), 기호 치환(`->`→`→` 등) 및 사용자 정의 `editor.keybindings`를 제공합니다.
- **모듈형 확장 시스템 (`Manage Theme` / `Manage Parsers` / `Manage Exporters`) & 개발 API**:
  - 테마·파서·Export 확장을 통합 저장소 `firegong/SuperMark-extensions`(`https://github.com/firegong/SuperMark-extensions.git`)에서 일괄 관리하며, 개발자는 `MarkEdit.registerTheme`, `MarkEdit.registerMarkdownRenderer`, `MarkEdit.registerExporter`, `MarkEdit.secretStorage` API로 직접 확장을 작성할 수 있습니다. (`MarkEdit-app/extensions` 및 기존 `SuperMark-export-extensions` URL은 시작 시 자동 마이그레이션)
  - **SuperMark → About SuperMark**(아트워크 및 `firegong` 저작자 표시), **Help → Licenses...**(MIT·폰트·서드파티 오픈소스 라이선스 전문)를 제공합니다.

---

### 9. 주요 단축키 요약

| 기능 | 단축키 (`Windows 11`) |
| --- | --- |
| 새 파일 / 열기 / 저장 / 다른 이름으로 저장 | `Ctrl+N`, `Ctrl+O`, `Ctrl+S`, `Ctrl+Shift+S` |
| 새 탭 / 현재 탭 닫기 / 닫은 탭 다시 열기 | `Ctrl+T`, `Ctrl+Alt+W`, `Ctrl+Shift+T` |
| 탭 전환 | `Ctrl+Tab`, `Ctrl+PageDown`, `Ctrl+PageUp` |
| Quick Open (`파일`, `@헤딩`, `:줄`) / Command Palette | `Ctrl+Alt+P`, `F1` |
| 분할 보기 / 전체 미리보기 | `Ctrl+Shift+P`, `Ctrl+Shift+V` |
| 사이드바 / 탐색기 / 전체 파일 검색 | `Ctrl+Shift+B` (`Ctrl+B`), `Ctrl+Shift+E`, `Ctrl+Shift+F` |
| 찾기 / 바꾸기 / 줄 번호 이동 | `Ctrl+F`, `Ctrl+H`, `Ctrl+G` |
| 목차(TOC) / 문서 통계 | `Ctrl+Shift+O`, `Ctrl+Shift+I` |
| 환경설정 | `Ctrl+,` |
| 내보내기 / 인쇄 | **File → Export** / `Ctrl+P` |

---

## 저장소 폴더 구조

```text
SuperMark/
├── README.md                                 # 프로젝트 개요 및 v1.0.0 사용 설명서 (영어)
├── README.ko.md                              # 프로젝트 개요 및 v1.0.0 사용 설명서 (한국어)
├── README.ja.md, README.zh-CN.md, README.zh-TW.md, README.es.md, README.fr.md, README.de.md
│                                             # 번역 (일본어, 중국어, 스페인어, 프랑스어, 독일어)
├── LICENSE                                   # MIT License
├── .github/workflows/                        # CI 및 릴리즈 워크플로우 (Windows 11)
├── packages/
│   └── core-editor/                          # CoreEditor (CodeMirror 6, Hybrid View, Chrome UI, ts-gyb)
│       ├── src/chrome/                       # 상단 툴바, 탭, 사이드바, 북마크, Git Graph, 그래프, 설정, About
│       └── src/modules/                      # 마크다운/SuperMark 렌더러, 다이어그램 플러그인, 자동완성
├── src-tauri/                                # 네이티브 호스트 (Rust / Tauri v2)
│   ├── src/bridge/                           # 양방향 브리지 디스패처, 생성 DTO, SecretStorage
│   ├── src/citations.rs                      # BibTeX (.bib) & CSL-JSON 인덱서
│   ├── src/code_exec.rs                      # 옵트인 코드 청크 실행기 & .cache/<label> 디스크 캐시
│   ├── src/diagrams/                         # 로컬 CLI / Kroki 다이어그램 렌더링 및 Java/도구 탐지기
│   ├── src/document/                         # 문서 세션, 인코딩, TextBundle/TextPack, 버전 히스토리, 감시자
│   ├── src/extensions/                       # 사용자 JS/CSS 확장 로더 및 레지스트리 다운로더
│   ├── src/git.rs                            # Git 상태, Diff, 커밋, 브랜치, Stash, 원격 동기화, 클론, 그래프
│   ├── src/hwpx.rs                           # 네이티브 OWPML (.hwpx) 생성기
│   ├── src/knowledge.rs                      # 백링크, 중첩 태그, 지식 그래프, 링크 리팩토링, 진단
│   ├── src/licenses.rs                       # SuperMark 및 서드파티 오픈소스 라이선스 고지
│   ├── src/markdown.rs                       # 고속 Rust 네이티브 SuperMark Format 파서
│   ├── src/menu/                             # 네이티브 메뉴바 및 동적 파서/Exporter 라우터
│   ├── src/pages.rs                          # 선택형 .pages 내보내기 모듈
│   ├── src/pandoc.rs                         # Pandoc 내보내기 (DOCX/EPUB/HTML + --citeproc)
│   ├── src/pdf.rs                            # 멀티 페이지 PDF / PNG / JPG 내보내기 백엔드
│   ├── src/platform_integration.rs           # Windows 11 탐색기 컨텍스트 연동
│   ├── src/search.rs                         # 작업 폴더 전체 파일 검색 및 바꾸기
│   ├── src/settings/                         # UserSettings 및 실시간 settings.json 동기화
│   ├── src/templates.rs                      # 문서 템플릿 백엔드
│   └── src/updates.rs                        # 인앱 업데이터 핸들러
└── scripts/                                  # 빌드 및 자동화 스크립트
```

---

## 빌드 및 테스트 방법 (Build & Verification)

### 1. `CoreEditor` 프론트엔드 번들 빌드 및 테스트
```bash
cd packages/core-editor
yarn install
yarn build         # ESLint + TypeScript 검사 + 번들(dist/) 생성
yarn test:features # 기능 회귀 테스트 스위트 실행 (test/frontend 및 코어 기능 스위트)
yarn test          # 전체 CoreEditor Jest 스위트 실행
```

### 2. Tauri v2 (Rust) 네이티브 호스트 테스트 및 빌드
```bash
cargo test --manifest-path src-tauri/Cargo.toml      # Rust 단위 테스트 (173 tests)
cargo build --release --features tauri/custom-protocol --manifest-path src-tauri/Cargo.toml
```

---

## 라이선스 및 출처

- 저작자: **firegong** (MIT License)
- 기반 프로젝트: [MarkEdit-app/MarkEdit](https://github.com/MarkEdit-app/MarkEdit) (MIT License, Copyright (c) 2023 cyanzhong and contributors)
- 전체 라이선스 및 서드파티 고지는 `LICENSE`, `THIRD_PARTY_NOTICES.md` 파일 또는 앱 내 **Help → Licenses...** 메뉴에서 확인할 수 있습니다.
