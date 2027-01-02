[English](../en/07-viewers-publishing-and-external-tools.md) · **한국어** · [日本語](../ja/07-viewers-publishing-and-external-tools.md) · [简体中文](../zh-CN/07-viewers-publishing-and-external-tools.md) · [繁體中文](../zh-TW/07-viewers-publishing-and-external-tools.md) · [Español](../es/07-viewers-publishing-and-external-tools.md) · [Français](../fr/07-viewers-publishing-and-external-tools.md) · [Deutsch](../de/07-viewers-publishing-and-external-tools.md) · [매뉴얼 홈](README.md)

# 07. 뷰어, 다중 포맷 출판 및 외부 도구 연동

SuperMark는 내장 **PDF·이미지 뷰어**, 인쇄 수준의 **PDF·PNG·JPG·HTML 내보내기**, 모듈형 **확장 내보내기**, 그리고 **외부 CLI 도구 자동 탐색** 기능을 하나로 통합했습니다.

![실시간 미리보기와 6슬롯 머리글·바닥글 설정을 지원하는 PDF 내보내기 모달](../images/12-pdf-export-modal.png)

---

## 1. 내장 PDF 뷰어 및 이미지 뷰어

### PDF 뷰어 (`.pdf`)
**파일 → 열기...**, **파일** 사이드바 클릭, 또는 드래그 앤 드롭으로 `.pdf` 파일을 바로 엽니다:
- **텍스트 선택·복사 레이어**를 지원해 열람 중인 PDF 문장을 드래그해 바로 인용·복사할 수 있습니다.
- 확대/축소, 페이지 탐색, 외부에서 동일 PDF가 다시 생성되었을 때 자동 새로고침을 지원합니다.

### 이미지 뷰어
`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.bmp`, `.ico`, `.avif`, `.tiff` 파일을 탭에서 바로 열어 확인합니다:
- **`Fit`**: 탭 창 크기에 맞춰 이미지 전체 맞춤 보기
- **`100%` 및 줌 조절**: 픽셀 원본 배율 확인 및 확대/축소
- **`Reload`**: 디스크에서 이미지가 수정되었을 때 즉시 새로고침
- **`Open Externally`**: Windows 11 기본 이미지 뷰어로 열기

---

## 2. 내장 내보내기 (`PDF`, `PNG`, `JPG`, `HTML`) 및 인쇄

**파일 → 내보내기** 또는 상단 툴바 **도구** 메뉴에서 실행합니다.

### PDF 내보내기 (`파일 → 내보내기 → PDF…`)
1. **실시간 페이지 썸네일 및 선택**: 페이지별 체크박스, **Select All** / **Deselect All**, **Pages** 범위(`All pages` 또는 `1-3, 5`)를 지정합니다.
2. **수동 페이지 나누기**: 마크다운 본문 어디든 `<!-- pb -->` (또는 **서식 → 블록 → 페이지 나누기**)를 삽입하면 해당 지점에서 새 페이지로 넘어갑니다.
3. **레이아웃**: 용지 크기(`A4`, `Letter`, `Legal`, `A5` 등), 방향(**세로 / 가로**), 여백을 설정합니다.
4. **6슬롯 머리글·바닥글 (텍스트 + PNG/JPG 이미지)**:
   - **머리글(Header)**과 **바닥글(Footer)** 각각 **Left · Center · Right** 3개 영역(총 6슬롯)을 독립적으로 입력합니다.
   - 각 슬롯에 **텍스트**(`{{title}}`, `{{date}}`, `Company / {{date}}` 등 토큰 포함)를 적거나 **`PNG/JPG` 버튼**으로 회사 로고·인증 마크 이미지를 넣을 수 있습니다.
   - 머리글과 본문 사이, 본문과 바닥글 사이에는 문서 양쪽 가장자리에서 살짝 안쪽으로 들어온 **옅은 가로 구분선**이 깔끔하게 표시됩니다.
5. **워터마크**: 내보낸 PDF 전체 페이지에 워터마크 텍스트를 추가할 수 있습니다.

### PNG, JPG, HTML, 미리보기 HTML 복사 & 슬라이드 미리보기
- **PNG… / JPG…**: 스타일이 적용된 페이지를 고해상도 래스터 이미지로 내보냅니다.
- **HTML…**: 현재 테마 및 미리보기 타이포그래피가 반영된 단독 HTML로 저장합니다.
- **보기 → 미리보기 HTML 복사**: 서식이 살아 있는 렌더링 HTML을 클립보드에 복사합니다.
- **보기 → 슬라이드 미리보기**: 제목/구분선 기준으로 문서를 인터랙티브 프레젠테이션 슬라이드로 전환합니다.
- **파일 → 인쇄… (`Ctrl+P`)**: 현재 스크롤 영역만이 아니라 **전체 문서를 페이지 레이아웃에 맞춰** 인쇄합니다.

---

## 3. 모듈형 확장 내보내기 (`확장 → 내보내기 도구 관리…`)

앱 기본 설치 용량을 가볍게 유지하면서 필요한 포맷만 [`https://github.com/firegong/SuperMark-extensions.git`](https://github.com/firegong/SuperMark-extensions.git)에서 설치해 사용합니다:

1. **확장 → 내보내기 도구 관리…**를 엽니다.
2. 원하는 확장 포맷을 설치합니다:
   - **HWPX (`.hwpx`)** — 한글 오피스 문서 내보내기
   - **Word (`.docx`)** — Pandoc 기반 Word 문서
   - **EPUB (`.epub`)** — Pandoc 기반 전자책
   - **Standalone HTML (Pandoc)** — Pandoc 단독 HTML
   - **Obsidian Markdown (`.md`)** — 임베드/콜아웃/강조/페이지 나누기를 Obsidian 문법으로 변환
   - **Interactive Slides**, **Styled Web Article**, **AsciiDoc**
3. 설치된 확장은 **파일 → 내보내기** 하위 메뉴에 즉시 추가되며, **확장 → 업데이트 확인…**으로 업데이트합니다.
4. **파일 → Pandoc 명령 복사**를 이용하면 터미널용 Pandoc 명령어를 바로 복사할 수 있습니다.

---

## 4. 외부 애플리케이션 자동 탐색 및 수동 경로 연결

![설정 일반 탭의 외부 애플리케이션 Connected 상태 화면](../images/13-settings-general-tools.png)

앱에 내장되지 않은 CLI 도구는 Windows 11 시스템에서 **자동으로 경로를 찾아 연결**하며, **설정 → 일반 → 외부 애플리케이션**의 각 입력 필드 바로 아래에 통일된 **`✓ Connected`** 상태를 표시합니다:

| 외부 앱 | 설정 키 | 용도 |
| --- | --- | --- |
| **Pandoc** | `pandocCommand` | Word (`.docx`), EPUB (`.epub`), Pandoc 단독 HTML 내보내기 |
| **OpenJDK 경로 (Java)** | `javaHome` | 로컬 PlantUML 다이어그램 렌더링 |
| **PlantUML 명령** | `plantumlCommand` | 로컬 PlantUML 실행 파일 또는 `plantuml.jar` |
| **D2 명령** | `d2Command` | 로컬 `d2` 다이어그램 렌더링 |
| **Graphviz (`dot`)** | `graphvizCommand` | 로컬 DOT / Graphviz 다이어그램 렌더링 |
| **Git** | `gitCommand` | 소스 제어 사이드바, 클론, Pull/Push, Diff Gutter, Git Graph |

비표준 폴더에 설치되어 자동 감지되지 않은 경우:
1. **설정 → 일반 → 외부 애플리케이션**으로 이동합니다.
2. 실행 파일 경로를 직접 입력하거나 **Browse…** (`Browse OpenJDK…`)로 연결합니다.
3. 입력란 아래에 **`✓ Connected`** 배지와 버전 정보가 표시되는지 확인합니다.

---

[← 06. Git 소스 제어, 파일 검색 및 안정성](06-git-search-and-reliability.md) · **챕터 07** · [08. 설정, 테마, 확장 프로그램 및 단축키 →](08-settings-themes-extensions-and-shortcuts.md)
