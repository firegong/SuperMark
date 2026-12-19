# SuperMark

**SuperMark**는 macOS용 오픈소스 경량 마크다운 에디터 **[MarkEdit](https://github.com/MarkEdit-app/MarkEdit)** 를 모티브로, **Tauri v2 (Rust + Microsoft Edge WebView2 / WKWebView)** 를 사용해 macOS와 Windows에서 동작하도록 새로 개발한 크로스플랫폼 마크다운 에디터입니다.

경량 네이티브 셸 위에 **CoreEditor (CodeMirror 6)**, **SuperMark Format**, 로컬 우선 PKM·학술 인용·출판 워크플로우를 결합해 다중 탭 편집, 라이브 **Hybrid View**, 지식 그래프, BibTeX/CSL 인용, Pandoc 내보내기, 다이어그램 및 코드 청크 실행까지 하나의 데스크톱 앱에서 제공합니다.

영문 사용 설명서는 [README.md](README.md)를, 전체 마크업 사양은 [SuperMark Format 저장소](https://github.com/firegong/Markdown-Super-Set-Format)를 참조하세요.

---

## v0.8.0 주요 기능 요약

- **4가지 통합 보기 모드 (`View` 메뉴)**: **Edit**, **Hybrid View**(Typora/Obsidian 스타일 인라인 WYSIWYG — 비활성 줄 마크다운 기호 숨김, 인터랙티브 표 편집, 그림·다이어그램·`![[note]]` 임베드·수식·콜아웃·체크박스 렌더링), **Preview**, **Split View**(양방향 스크롤 + Find 하이라이트 동기화)를 자유롭게 전환합니다.
- **PKM & 지식 그래프**: 작업 폴더 기반 **백링크(Backlinks)** 및 **중첩 태그(`#parent/child`)** 트리(태그 일괄 이름 변경 포함), 인터랙티브 **지식 그래프(Workspace / Local 1-hop & 2-hop)**, **일간 노트(Daily Notes) & 캘린더**, `.md` 파일 이름 변경 시 링크 자동 리팩토링, 좌우 분할 **Reference Note 패널**, **링크·첨부 리소스 진단기**를 제공합니다.
- **학술 인용 & 원클릭 출판**: `.bib` / CSL-JSON 기반 `@citekey` 자동완성, 본문 인용·참고문헌 자동 렌더링, **Pandoc** 내보내기(`DOCX`, `EPUB`, `HWPX`, Standalone HTML + `--citeproc`), **슬라이드 프레젠테이션 오버레이**, 멀티 페이지 **PDF / PNG / JPG / HTML** 내보내기를 지원합니다.
- **빠른 편집 & 생산성 도구**: 세션 복원이 가능한 **문서 탭**, **Quick Open (`Ctrl+Alt+P`)**, **Command Palette (`F1`)**, **슬래시 커맨드 (`/`)**, 입력 중 **단어 자동완성(`suggestWhileTyping`)**, 선택 **서식 툴바**, **YAML 프런트매터 속성 카드**, **시각적 표 편집기** + Excel/TSV 표 붙여넣기, 줄/문장/단락 **Focus Mode**를 지원합니다.
- **SuperMark Format 실행 청크 & 성능**: 프런트매터 `execute: true` 및 설정 토글이 모두 활성화된 경우에만 동작하는 옵트인 **코드 청크 실행**(`python`, `node`, `sh`, `bash`, `pwsh`), `.cache/<label>` 해시 캐싱, 다이어그램 **`format: png`** 출력, 대용량 문서 CSS 뷰포트 가상화(`PERF-001`), 에디터 모드 무잘림 인쇄, `settings.json` 수동 편집 실시간 감시를 완비했습니다.

---

## 핵심 아키텍처 특징

- **경량 네이티브 셸 (Tauri v2 / Rust)**: Electron 대신 macOS `WKWebView` / Windows `WebView2`와 Rust 호스트를 결합하고, 파일 세션·전체 검색·Git·지식 그래프·인용·Pandoc·PDF·다이어그램 CLI 실행을 Rust 네이티브로 처리합니다.
- **검증된 에디터 코어 (`CoreEditor`)**: CodeMirror 6 + Lezer 마크다운 엔진, `Hybrid View`(`livePreview`), `MarkEdit` 확장 API 런타임을 단일 HTML 번들(`dist/index.html`)로 구동합니다.
- **완전한 문서 수명주기 (`DocumentManager`)**:
  - 다중 인코딩(`UTF-8`, `UTF-8 BOM`, `UTF-16LE`, `UTF-16BE`, `EUC-KR/CP949`)과 줄바꿈(`CRLF`/`LF`/`CR`) 자동 감지·보존
  - `.textbundle` 디렉터리 및 `.textpack` 압축 아카이브 직접 열기·저장(**File → Open TextBundle...**, 끌어다 놓기)
  - 외부 파일 및 `settings.json` 실시간 변경 감시(`notify`), 비정상 종료 백업(Hot Exit), 로컬 버전 히스토리(`Versions/`, 보존 정책 자동 정리), 충돌 시 **3-Way Merge** 대화상자
- **OS 보안 확장 생태계 & 자동 업데이트**: `scripts/*.js`·`styles/*.css` 자동 주입, Windows DPAPI / macOS Keychain 기반 `MarkEdit.secretStorage`, GitHub 레지스트리 확장 관리자, 서명된 인앱 자동 업데이트(`latest.json`)를 제공합니다.

---

## 상세 사용 설명서 (v0.8.0)

### 1. 작업 공간, 문서 탭, 4가지 보기 모드 및 상태 표시줄

![SuperMark Split View, Outline Sidebar 및 상태 표시줄](docs/images/01-split-preview.png)

- **파일, 폴더, TextBundle, 템플릿 및 일간 노트 열기**:
  - 마크다운(`.md`), 일반 텍스트(`.txt`), 소스 코드(`.rs`, `.py`, `.ts`, `.js`, `.c`, `.cpp`, `.json`, `.yaml` 등), `.textbundle`/`.textpack` 파일을 **File → Open...**(`Cmd/Ctrl+O`), **File → Open TextBundle...** 또는 창으로 직접 끌어다 놓아(Drag & Drop) 열 수 있습니다.
  - **File → Open Folder...**로 작업 폴더 전체를 열면 `.obsidian`·`.github` 등 점(`.`)으로 시작하는 숨김 폴더까지 탐색기에 표시되며, 지원하지 않는 바이너리 파일은 세션을 손상시키지 않도록 안전하게 차단됩니다.
  - 파일 트리에서 항목을 **우클릭**하면 VS Code 방식 컨텍스트 메뉴(**New File**, **New Folder**, **Rename**, **Delete**, **Open as Reference Note**, **Reveal in File Manager**)를 사용할 수 있습니다.
- **문서 탭 & 세션 복원**:
  - 여러 문서를 브라우저 스타일 상단 탭으로 동시에 열어 편집하며, 탭별 스크롤 위치·Undo 히스토리·수정 상태가 그대로 유지됩니다.
  - `Cmd/Ctrl+T`(새 탭), `Ctrl+Alt+W`(현재 탭 닫기), `Cmd/Ctrl+Shift+T`(닫은 탭 다시 열기), `Ctrl+Tab` / `Ctrl+PageDown` / `Ctrl+PageUp`(탭 전환), 탭 우클릭(고정/다른 탭 닫기)을 지원하며, **Settings → General → Startup Behavior → Last Session** 선택 시 열어 둔 탭들이 다음 실행 때 복원됩니다.
- **액티비티 바 & 사이드바 패널**:
  - `Cmd/Ctrl+Shift+B`(또는 `Cmd/Ctrl+B`)로 사이드바를 토글합니다. 좌측 아이콘 바에서 **Explorer**(`Cmd/Ctrl+Shift+E`), **Outline**(헤딩 목차), **Links & Tags**(백링크·중첩 태그), **Search in Files**(`Cmd/Ctrl+Shift+F`), **Source Control (Git)**을 전환합니다.
- **4가지 보기 모드 (`View` 메뉴)**:
  - **Edit**: 순수 CodeMirror 6 마크다운 소스 편집 모드입니다.
  - **Hybrid View**: 에디터 안에서 바로 렌더링을 보고 편집하는 모드입니다. 커서가 없는 줄의 문법 기호(`#`, `**`, `*`, `~~`, `` ` ``, 링크 URL)를 숨기고 인용 바, hover 제어 버튼(`+ Row`, `+ Col`, `Align`, `Edit`)이 포함된 인터랙티브 표, 그림, 다이어그램, `![[note]]` 임베드, 수식, 콜아웃, 클릭 가능한 체크박스를 표시합니다.
  - **Preview** (`Cmd/Ctrl+Shift+V`): 전체 창 마크다운 미리보기 모드입니다.
  - **Split View** (`Cmd/Ctrl+Shift+P`): 좌측 에디터·우측 미리보기를 나란히 띄우고 양방향 스크롤 동기화(**View → Sync Preview Scroll**) 및 Find 검색 결과 화면 동기화를 제공합니다.
- **하단 상태 표시줄(Status Bar)**:
  - 좌측에 현재 문서 언어(`Markdown` 또는 코드 언어)가 표시됩니다.
  - 우측의 **`Ln X, Col Y`**(클릭 시 줄 이동), **`LF`/`CRLF`/`CR`**(클릭 시 줄바꿈 형식 전환), **인코딩**, **예상 읽기 시간(`~N min read`)**, **단어 수/목표 진행률**(클릭 시 문서 통계 및 목표 단어 수 설정)을 바로 조작할 수 있습니다.

---

### 2. 키보드 생산성 도구, 슬래시 커맨드, 표 편집기 및 자동완성

- **Quick Open (`Ctrl+Alt+P`) & Command Palette (`F1`)**:
  - `Ctrl+Alt+P`를 눌러 작업 폴더 내 파일을 퍼지 검색으로 즉시 열 수 있습니다. `@제목` 입력 시 현재 문서 헤딩으로, `:줄번호` 입력 시 특정 줄로 바로 이동합니다.
  - `F1`(또는 Quick Open에서 `>` 입력)으로 편집·보기·PKM·탭·내보내기 명령을 현재 단축키 배지와 함께 검색·실행할 수 있습니다.
- **슬래시 커맨드 (`/`) & 입력 중 단어 자동완성**:
  - 줄 시작 또는 공백 뒤 `/`를 입력하면 헤딩, 콜아웃, Mermaid/PlantUML/D2/Graphviz 다이어그램, 수식, 표, `TabSet`, 캡션, 페이지 나누기 템플릿을 즉시 삽입할 수 있습니다.
  - **Settings → Assistant → Suggest While Typing**을 켜면 현재 문서에서 쓰인 단어(한글·유니코드·영문 포함)를 입력 중에 자동 제안하며, 꺼져 있어도 명시적 자동완성 단축키로 언제든 호출할 수 있습니다.
- **선택 영역 서식 툴바 & 프런트매터 속성 카드**:
  - 텍스트를 드래그해 선택하면 **Bold / Italic / Code / Link / Strikethrough / Quote** 플로팅 툴바가 나타납니다(**Settings → Assistant → Selection Toolbar**에서 켜고 끌 수 있습니다).
  - YAML 프런트매터(`--- ... ---`)는 에디터 상단에 접기/펼치기 가능한 **Properties 카드**(`title`, `author`, `date`, `tags`, `execute` 등)로 정리되어 표시되며, 사용자 정의 키도 안전하게 유지됩니다.
- **시각적 표 편집기 & Excel/TSV 표 붙여넣기**:
  - 마크다운 표 안에서 `Tab`, `Shift+Tab`, `Enter`로 셀 사이를 이동하고 한글/전각 폭을 계산해 열을 자동 정렬하며, SuperMark 병합 표기(`^^`, `<<`)도 유지됩니다.
  - Excel·웹·Notion 등에서 복사한 표(`<table>` HTML 또는 탭 구분 TSV)를 `Cmd/Ctrl+V`로 붙여넣으면 자동으로 마크다운 표로 변환됩니다(`Cmd/Ctrl+Shift+V`는 일반 텍스트로 붙여넣기).

---

### 3. SuperMark Format: 콜아웃, 캡션, 다이어그램, 코드 실행 & 학술 인용

![SuperMark Format 콜아웃 심볼, 캡션, 코드 블록 및 TabSet 화면](docs/images/03-supermark-showcase.png)

- **파서 선택**: **View** 메뉴 또는 **Settings**에서 **SuperMark Format**, **Extended**, **GFM**, **CommonMark**를 선택할 수 있습니다.
- **복사 가능한 Callout 문자 심볼**:
  - `> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]`, `> [!CAUTION]` 및 Obsidian 별칭·접이식(`> [!tip]+` / `> [!bug]-`)을 지원합니다.
  - 아이콘을 SVG 대신 유니코드 문자 심볼(`ⓘ`, `✦`, `‼︎`, `⚠︎`, `⊘`)로 렌더링해 Google Docs, Word, Notion 등으로 복사해도 기호가 유지되며, 인용 블록 안의 표·굵은 글씨·기울임 글씨 색상도 테마에 맞춰 통일됩니다.
- **SuperMark Caption Guidelines (4종 블록 지원)**:
  - **Settings → Preview → SuperMark Caption Guidelines**를 켜면 **다이어그램·표·코드 블록·그림** 4종 모두에 일관된 번호·레이블이 부여됩니다.
    - 주석 속성(`<!-- diagram/table/code/figure title="..." -->`), 블록 앞 줄(`Diagram:`/`Table:`/`Code:`/`Figure:`, `도표:`/`표:`/`코드:`/`그림:`), 인라인 `{title="..."}`/`{caption="..."}`, 블록 뒤 `[Diagram: ...]` 표기를 모두 지원합니다.
- **다이어그램 (`SVG` / `format: png`) 및 LaTeX 수식**:
  - **Mermaid**, **PlantUML**, **D2**, **Graphviz (`dot`)**, **draw.io**, **LaTeX 수식**(`$...$`, `$$...$$`)을 렌더링합니다. 한 줄 수식 뒤 주석이나 번호(`$$...$$ (8.1)`)가 이어져도 이후 블록 렌더링에 영향을 주지 않습니다.
  - 다이어그램 카드의 **`Source`** 버튼(우상단 `Copy` 버튼 포함)과 **`Copy Image`** 버튼(PNG 이미지 클립보드 복사)을 제공하며, 일반 그림에도 hover **`Copy`** 버튼이 표시됩니다. 프리뷰 텍스트 선택 복사 시 제목 `#` 기호는 자동 제외됩니다.
  - 청크 옵션 `#| format: png` 또는 펜스 속성 `{plantuml format=png}`을 지정하면 PNG 이미지(`plantuml -tpng`, `dot -Tpng`, Kroki `/png/`, Canvas SVG→PNG 래스터화)로 직접 렌더링됩니다.
  - **Settings → General → Diagrams**에서 로컬 도구(`plantuml`, `d2`, OpenJDK `javaHome`)와 Kroki 서버를 설정하고 **Check Local Tools**로 상태를 확인할 수 있습니다.
- **실행 코드 청크 (§13) 및 `.cache/<label>` 캐싱 (§13.5, §14.4)**:
  - ```` ```{python run} ````, ```` ```{node run} ````, ```` ```{sh run} ````, ```` ```{pwsh run} ```` 같은 실행 청크는 **두 가지 안전 조건이 모두 충족될 때만** 실행됩니다:
    1. 문서 YAML 프런트매터에 `execute: true` 명시
    2. **Settings → Preview → Execute Code Chunks** 활성화 (기본값: 꺼짐)
  - **Code Execution Timeout (s)** (1–60초, 기본 5초)와 256 KB 출력 상한이 적용됩니다.
  - `#| label: sim_1`(기본 `cache: true`, 다이어그램에도 `#| cache: true` + `label` 사용 가능)을 지정하면 `<문서폴더>/.cache/<label>.json`에 해시 기반 캐시가 저장되며, 코드나 다이어그램 소스를 수정하면 자동으로 무효화되어 재실행됩니다.
- **학술 인용 (`@citekey`)**:
  - 작업 폴더에 `.bib`(BibTeX) 또는 `.json`(CSL-JSON) 참고문헌 파일을 두면, `@` 입력 시 인용 키 자동완성이 제공되고 미리보기에 `(Author, Year)` 인라인 인용 및 문서 하단 `# References` 목록이 자동 생성됩니다.
- **키캡, TabSet, 페이지 나누기 & 노트 임베드**:
  - `kbd:[Ctrl+S]` / `<kbd>Ctrl</kbd>` 키캡(일반 `[대괄호]` 이스케이프 불필요), `::::{.tabset}` / `:::{.tab title="..."}`, `<!-- pb -->` 페이지 나누기, `.only-pdf` / `.only-html` 조건부 블록, `![[note]]` / `![[note#Heading]]` 노트 섹션 임베드를 지원합니다.

---

### 4. 지식 그래프, 백링크, 중첩 태그, 일간 노트 & 작업 공간 진단

- **백링크 및 중첩 태그 패널**:
  - 사이드바 **Links** 탭에서 현재 문서로 연결된 **Backlinks**(`[[wikilink]]`·마크다운 링크), **Unlinked Mentions**, 계층형 **중첩 태그(`#parent/child`) 트리**를 확인하고 태그 필터링 및 작업 폴더 전체 **태그 이름 바꾸기(Rename Tag)** 를 수행할 수 있습니다.
- **인터랙티브 지식 그래프 (`View → Knowledge Graph...`)**:
  - 작업 폴더 전체 문서·링크·태그 관계를 시각화하며 **Workspace**, **Local (1-hop)**, **Local (2-hop)** 보기 전환, 태그/고립 노트 토글, 노드 검색, 드래그·확대/축소, 클릭으로 문서 열기를 지원합니다.
- **일간 노트 & 캘린더 (`Ctrl+Alt+D` / `File → Open Today's Daily Note`)**:
  - 설정된 `dailyNotesFolder`와 `dailyNotesTemplate`을 이용해 오늘 날짜 노트(`YYYY-MM-DD.md`)를 바로 생성하거나 열고, 캘린더 모달 및 Command Palette의 이전/다음 날 명령으로 기록을 탐색합니다.
- **좌우 분할 참조 노트 (`View → Toggle Reference Note Pane`)**:
  - 현재 노트를 편집하면서 다른 참고 노트를 읽기 전용 **Reference Pane**(`Rendered` / `Source` 전환 가능)에 나란히 띄워둘 수 있습니다(탐색기 우클릭 → **Open as Reference Note**).
- **링크 자동 리팩토링 & 링크/리소스 진단**:
  - 탐색기에서 `.md` 파일 이름을 변경하면 작업 폴더 내 `[[wikilink]]`와 상대 마크다운 링크가 자동으로 새 경로로 업데이트됩니다.
  - **View → Workspace Link & Asset Check...** 모달에서 깨진 링크, 누락된 이미지, 어느 문서에서도 참조하지 않는 고아(orphan) 첨부 파일을 검사하고 안전하게 정리할 수 있습니다.

---

### 5. VS Code형 찾기/바꾸기, 빠른 탐색, Focus Mode & 테마

![다크 모드 파일 탐색기 및 VS Code형 찾기/바꾸기 바](docs/images/02-dark-mode-find.png)

![목차 빠른 이동 팝오버](docs/images/04-toc-popover.png)

- **찾기 및 바꾸기 (`Cmd/Ctrl+F`, `Cmd/Ctrl+H`)**:
  - VS Code와 동일한 너비·아이콘 구성의 찾기/바꾸기 바에서 **대소문자 구분(`Aa`)**, **단어 단위(`ab`)**, **정규식(`.*`, `$0`·캡처 그룹 치환 포함)**, **선택 영역 내 찾기/바꾸기**, 매치 카운터를 제공하며 **Split View**와 **Preview** 스크롤·강조도 함께 연동됩니다.
- **빠른 팝오버**: **목차(TOC)**(`Cmd/Ctrl+Shift+O`), **문서 통계**(`Cmd/Ctrl+Shift+I`), **줄 번호 이동**(`Cmd/Ctrl+G`).
- **Focus Mode 범위 선택**: **View → Toggle Focus Mode**는 **Settings → Editor → Focus Mode Scope**에 따라 **줄(Line)**, **문장(Sentence)**, **단락(Paragraph)** 단위로 포커스 영역만 선명하게 유지합니다.
- **Light/Dark 테마 쌍 & `settings.json` 실시간 반영**:
  - **Settings**에서 테마 패밀리(**SuperMark**, GitHub, Xcode, Winter is Coming, Minimal, Rosé Pine 등)를 선택하고 **View → Light Mode / Dark Mode**로 라이트·다크를 전환합니다.
  - 사용자가 텍스트 편집기로 `settings.json`을 직접 수정해 저장해도 `ExternalFileWatcher`가 즉시 감지해 앱 재시작 없이 열려 있는 모든 창에 반영합니다.

---

### 6. 전체 파일 검색, Git 연동 및 파일 무결성 보호

![작업 폴더 전체 파일 검색 패널](docs/images/05-search-in-files.png)

![사이드바 Git 소스 제어 패널](docs/images/06-git-panel.png)

- **전체 파일 검색 (`Cmd/Ctrl+Shift+F`)**: 열린 폴더 전체에서 대소문자·단어·정규식 검색, 줄 클릭 이동, **Replace All** 일괄 치환을 수행합니다.
- **내장 Git 소스 제어**: 현재 브랜치·ahead/behind 상태, **Staged Changes / Changes**, 스테이징/언스테이징/변경 취소, 인라인 Diff 확인, 커밋까지 사이드바에서 처리합니다.
- **외부 변경 감지 & 3-Way Merge**: 수정되지 않은 열린 문서는 외부 변경 시 자동 새로고침되며, 편집 중인 문서가 외부에서 바뀌면 **3-Way Merge**(`Use Mine` / `Use Disk` / `Keep Both`), 삭제·이동 시에는 **Save As / Keep Open / Close** 복구 창을 띄워 작업 유실을 방지합니다.

---

### 7. PDF/이미지/HTML & Pandoc 내보내기, 슬라이드 & 인쇄

![PDF 및 이미지 내보내기 모달](docs/images/07-pdf-export-modal.png)

- **PDF / PNG / JPG / HTML 내보내기 (`File → Export`)**: 용지 크기(`A4`/`Letter`), 방향(`Portrait`/`Landscape`), 페이지 범위(`1-3, 5`), `<!-- pb -->` 페이지 나누기, 실시간 썸네일 미리보기를 제공합니다.
- **원클릭 Pandoc 내보내기 (`File → Export → Word / EPUB / HWPX / Standalone HTML`)**: 로컬 이미지와 다이어그램(PNG 래스터화), 콜아웃을 자동 전처리하며 `@citekey`와 `.bib`/`.json`이 있으면 `--citeproc --bibliography=...` 옵션을 자동 전달합니다.
- **슬라이드 미리보기 (`View → Slide Preview`)**: `---` 구분선이나 `h1`/`h2` 기준으로 문서를 슬라이드로 분할해 전체 화면/키보드로 발표할 수 있습니다.
- **무잘림 인쇄 (`Cmd/Ctrl+P`)**: **Preview**/**Split View**에서는 렌더링 문서를, **Edit**/**Hybrid View**에서는 CodeMirror 뷰포트 제한 없이 전체 문서 텍스트를 페이지 흐름에 맞춰 깔끔하게 인쇄합니다.

---

### 8. 이미지 붙여넣기, 템플릿, 단축키 및 확장 프로그램

![환경설정 Assistant 탭: 이미지 붙여넣기 폴더 및 텍스트 치환](docs/images/08-settings-assistant.png)

![환경설정 Preview 탭: SuperMark Caption Guidelines 및 테마 커스터마이저](docs/images/09-settings-preview.png)

- **VS Code 방식 클립보드 이미지 저장**: `Cmd/Ctrl+V`로 이미지를 붙여넣으면 설정된 폴더(기본 `assets/`, `.textbundle`은 번들 루트)에 `image.png`, `image-1.png`… 로 저장하고 `![alt](assets/image.png)`를 삽입합니다(`images/${documentBaseName}` 등 토큰 지원).
- **문서 템플릿 (`File → New from Template...`)**: 작업 폴더/사용자/기본 템플릿(`.md`)에서 `{{date}}`, `{{time}}`, `{{datetime}}`, `{{title}}`, `{{filename}}`, `{{cursor}}` 변수를 치환해 새 문서를 만듭니다.
- **단축키 & 기호 치환 & 테마 커스터마이저**: `->`→`→` 등 즉시 치환, **Settings → Editor**의 사용자 정의 `editor.keybindings`, **Settings → Preview**의 테마별 본문/제목/표/코드 스타일 실시간 조정을 지원합니다.
- **확장 프로그램 & 자동 업데이트**: `scripts/*.js`·`styles/*.css` 자동 주입, GitHub 레지스트리 확장 관리, DPAPI/Keychain 기반 `MarkEdit.secretStorage`, **SuperMark → Check for Updates...** 서명 자동 업데이트를 지원합니다.

---

### 9. 주요 단축키 요약

| 기능 | 단축키 (`macOS` / `Windows`) |
| --- | --- |
| 새 파일 / 열기 / 저장 / 다른 이름으로 저장 | `Cmd/Ctrl+N`, `Cmd/Ctrl+O`, `Cmd/Ctrl+S`, `Cmd/Ctrl+Shift+S` |
| 새 탭 / 현재 탭 닫기 / 닫은 탭 다시 열기 | `Cmd/Ctrl+T`, `Ctrl+Alt+W`, `Cmd/Ctrl+Shift+T` |
| 탭 전환 | `Ctrl+Tab`, `Ctrl+PageDown`, `Ctrl+PageUp` |
| Quick Open (`파일`, `@헤딩`, `:줄`) / Command Palette | `Ctrl+Alt+P`, `F1` |
| 오늘 일간 노트 열기 | `Ctrl+Alt+D` |
| 분할 보기 / 전체 미리보기 | `Cmd/Ctrl+Shift+P`, `Cmd/Ctrl+Shift+V` |
| 사이드바 / 탐색기 / 전체 파일 검색 | `Cmd/Ctrl+Shift+B` (`Cmd/Ctrl+B`), `Cmd/Ctrl+Shift+E`, `Cmd/Ctrl+Shift+F` |
| 찾기 / 바꾸기 / 줄 번호 이동 | `Cmd/Ctrl+F`, `Cmd/Ctrl+H`, `Cmd/Ctrl+G` |
| 목차(TOC) / 문서 통계 | `Cmd/Ctrl+Shift+O`, `Cmd/Ctrl+Shift+I` |
| 환경설정 | `Cmd/Ctrl+,` |
| 내보내기 / 인쇄 | **File → Export** / `Cmd/Ctrl+P` |

---

## 저장소 폴더 구조

```text
SuperMark/
├── README.md                                 # 프로젝트 개요 및 v0.8.0 사용 설명서 (영어)
├── README.ko.md                              # 프로젝트 개요 및 v0.8.0 사용 설명서 (한국어)
├── LICENSE                                   # MIT License
├── .github/workflows/                        # CI 및 릴리즈 워크플로우 (Windows & macOS)
├── docs/                                     # SDLC 산출물 & 사용 설명서 스크린샷
│   ├── 01-requirements/                      # 타당성 분석 및 SRS
│   ├── 02-architecture/                      # 시스템 아키텍처 및 Native↔Web RPC 명세
│   ├── 03-design/                            # 수명주기, 파서/프리뷰, 테마, PKM·Phase 10 설계서
│   ├── 04-roadmap/                           # 구현 로드맵 및 대용량 렌더링 성능 계획 (PERF-001)
│   ├── 05-testing/                           # 테스트 및 검증 계획
│   ├── 06-release/                           # 릴리즈 및 업데이터 절차서
│   └── images/                               # 사용 설명서 화면 캡처
├── packages/
│   └── core-editor/                          # CoreEditor (CodeMirror 6, Hybrid View, Chrome UI, ts-gyb)
│       ├── src/chrome/                       # 탭, 사이드바, 지식 그래프, 일간 노트, 진단, 참조 패널, 설정
│       └── src/modules/                      # 마크다운/SuperMark 렌더러, 다이어그램 플러그인, 자동완성
├── src-tauri/                                # 네이티브 호스트 (Rust / Tauri v2)
│   ├── src/bridge/                           # 양방향 브리지 디스패처, 생성 DTO, SecretStorage
│   ├── src/citations.rs                      # BibTeX (.bib) & CSL-JSON 인덱서
│   ├── src/code_exec.rs                      # 옵트인 코드 청크 실행기 & .cache/<label> 디스크 캐시
│   ├── src/diagrams/                         # 로컬 CLI / Kroki 다이어그램 렌더링 및 Java/도구 탐지기
│   ├── src/document/                         # 문서 세션, 인코딩, TextBundle/TextPack, 버전 히스토리, 감시자
│   ├── src/extensions/                       # 사용자 JS/CSS 확장 로더 및 레지스트리 다운로더
│   ├── src/git.rs                            # 사이드바 Git 연동
│   ├── src/knowledge.rs                      # 백링크, 중첩 태그, 지식 그래프, 링크 리팩토링, 진단
│   ├── src/menu/                             # 네이티브 메뉴바 및 단축키 라우터
│   ├── src/pandoc.rs                         # Pandoc 내보내기 (DOCX/EPUB/HWPX/HTML + --citeproc)
│   ├── src/pdf.rs                            # 멀티 페이지 PDF / PNG / JPG 내보내기 백엔드
│   ├── src/search.rs                         # 작업 폴더 전체 파일 검색 및 바꾸기
│   ├── src/settings/                         # UserSettings 및 실시간 settings.json 동기화
│   ├── src/templates.rs                      # 문서 템플릿 및 일간 노트 백엔드
│   └── src/updates.rs                        # 인앱 업데이터 핸들러
└── scripts/                                  # 빌드 및 자동화 스크립트
```

---

## 빌드 및 테스트 방법 (Build & Verification)

### 1. `CoreEditor` 프론트엔드 번들 빌드 및 테스트
```bash
cd packages/core-editor
yarn install
yarn test        # Jest 스위트 실행 (76 suites / 941 tests)
yarn build       # ESLint + TypeScript 검사 + 단일 HTML 번들(dist/index.html) 생성
```

### 2. Tauri v2 (Rust) 네이티브 호스트 테스트 및 빌드
```bash
cd src-tauri
cargo test       # Rust 단위 테스트 (118 tests)
cargo build --release
```

---

## 라이선스 및 출처

- 참고 프로젝트: [MarkEdit-app/MarkEdit](https://github.com/MarkEdit-app/MarkEdit) (MIT License, Copyright (c) cyanzhong and contributors)
- SuperMark는 MarkEdit을 모티브로 Tauri v2로 새로 개발한 프로젝트입니다.
- See `LICENSE` for the full license and third-party notices.
