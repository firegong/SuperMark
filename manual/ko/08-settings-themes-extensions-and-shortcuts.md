[English](../en/08-settings-themes-extensions-and-shortcuts.md) · **한국어** · [日本語](../ja/08-settings-themes-extensions-and-shortcuts.md) · [简体中文](../zh-CN/08-settings-themes-extensions-and-shortcuts.md) · [繁體中文](../zh-TW/08-settings-themes-extensions-and-shortcuts.md) · [Español](../es/08-settings-themes-extensions-and-shortcuts.md) · [Français](../fr/08-settings-themes-extensions-and-shortcuts.md) · [Deutsch](../de/08-settings-themes-extensions-and-shortcuts.md) · [매뉴얼 홈](README.md)

# 08. 설정, 테마, 확장 프로그램 및 단축키

---

## 1. 설정 창 전체 레퍼런스 (5개 탭)

상단 툴바의 톱니바퀴 버튼, **SuperMark → 설정…**, 또는 `Ctrl+,`로 엽니다.
설정 창은 기본적으로 **일반(`General`)** 탭으로 열리며, 모든 변경 사항은 `settings.json`(**`settings.json` 열기** 버튼으로 직접 편집 가능)과 실시간 동기화됩니다.

| 탭 | 주요 설정 항목 |
| --- | --- |
| **일반 (`General`)** *(기본 탭)* | `시작 시` (`새 문서` / `이전 세션`), `자동으로 업데이트 확인`, `화면 모드` (`시스템` / `라이트` / `다크`), `언어` (`시스템 기본값` + 8개 언어), `새 파일 확장자`, `기본 텍스트 인코딩`, `기본 줄 끝 문자`, `마크다운 파서`, `파서 관리…`, `다이어그램` (`렌더링 방식`, `다이어그램 서버`), `외부 애플리케이션` (`Pandoc`, `OpenJDK`, `PlantUML`, `D2`, `Graphviz`, `Git`), `settings.json 열기`, `기본값으로 재설정` |
| **편집기 (`Editor`)** | `글꼴` (기본값 `D2Coding`), `글꼴 크기` (`10–36`), `테마` (Light/Dark 페어 테마 + `테마 더 보기...` + `샘플 테마 만들기...`), `줄 번호`, `활성 줄 강조`, `보이지 않는 문자`, `줄 바꿈`, `타자기 모드`, `포커스 모드` + `포커스 범위` (`줄` / `문장` / `문단`), `에디터 내 라이브 미리보기 (하이브리드 뷰)` + `livePreviewElements` 8종 요소별 토글, `줄 높이`, `Tab 키 동작`, `들여쓰기 단위` |
| **어시스턴트 (`Assistant`)** | `마지막에 새 줄 추가`, `줄 끝 공백 제거`, `입력 중 제안`, `자동 문자 쌍 닫기`, `스마트 따옴표`, `선택 영역 플로팅 툴바`, `이미지 폴더` (`imagePasteFolder`), `텍스트 치환` (규칙 및 카테고리별 토글), `키보드 단축키` 대화형 단축키 녹화기 |
| **미리보기 (`Preview`)** | `SuperMark 캡션 가이드라인`, `코드 청크 실행` + `실행 제한 시간(초)` (`1–60`), 테마별 `미리보기 사용자 지정` (`h1–h6`, `body`, `link`, `code`, `blockquote`, `table` 글꼴·크기·굵기·색상 실시간 샘플 카드 및 `이 테마 초기화`) |
| **창 (`Window`)** | `투명도 줄이기`, `인터페이스 타이포그래피` (`UI 글꼴`, `UI 글꼴 크기(px)` `10–28` 또는 시스템 기본값), `폴더 트리 및 사이드바 타이포그래피` (`폴더 트리 글꼴`, `폴더 트리 글꼴 크기(px)`) |

---

## 2. Light / Dark 페어 테마 및 통합 확장 생태계 (`SuperMark-extensions`)

![Light와 Dark 모드를 모두 지원하는 테마 관리 모달](../images/14-extensions-themes.png)

SuperMark는 **페어 테마**, **마크다운 파서**, **문서 내보내기 도구**를 단일 통합 GitHub 저장소에서 관리합니다:

- **통합 레지스트리**: [`https://github.com/firegong/SuperMark-extensions.git`](https://github.com/firegong/SuperMark-extensions.git)

### Light / Dark 페어 테마 정책
- 내장 테마와 확장 테마 모두 **Light와 Dark 변형을 함께 제공하는 테마**(`colorScheme: "both"`)만 **확장 → 테마 관리…** 및 **설정 → 편집기 → 테마**에 표시되며, 라이트/다크 6색 팔레트 스와치 미리보기를 제공합니다.
- **보기 → 라이트 모드 / 다크 모드**를 전환해도 선택된 테마 패밀리의 일관된 톤이 유지됩니다.
- **샘플 테마(`Sample Theme`)** 버튼을 누르면 바로 수정 가능한 `supermark-theme-*.js` 파일이 생성됩니다.

### 확장 메뉴 기능
- **확장 → 테마 관리…**: Light/Dark 페어 테마 검색(`Discover`), 관리(`Installed`), 업데이트(`Updates`)
- **확장 → 파서 관리…**: 선택 마크다운 파서(`Extended Markdown`, `GitHub Flavored Markdown`, `CommonMark`, `micromark`, `gMarkdown`) 설치·관리
- **확장 → 내보내기 도구 관리…**: 문서 내보내기 확장(`HWPX`, `Word DOCX`, `EPUB`, `Pandoc HTML`, `Obsidian MD`, `Interactive Slides`, `Styled Web Article`, `AsciiDoc`) 설치·관리
- **확장 → 업데이트 확인…**: SHA-256 해시 무결성 검증 후 설치된 확장 업데이트
- **확장 → URL에서 확장 설치…**: 직접 지정한 HTTPS `.js` URL로 설치
- **확장 → 확장 폴더 열기**: `%APPDATA%\SuperMark\` (`scripts/*.js`, `styles/*.css`, `extensions.json`) 열기
- **확장 → 확장 다시 불러오기**: 앱 재시작 없이 로컬 확장 스크립트·CSS 즉시 재적용

### 사용자 정의 확장 API (`MarkEdit`)
`scripts/supermark-*.js` 및 `styles/*.css`에서 다음 API를 사용할 수 있습니다:
- `MarkEdit.registerTheme(...)`
- `MarkEdit.registerMarkdownRenderer(...)`
- `MarkEdit.registerExporter(...)`
- `MarkEdit.addMainMenuItem(...)`
- `MarkEdit.secretStorage` (Windows DPAPI 암호화 저장소)

---

## 3. 도움말 메뉴 및 앱 자동 업데이트

- **도움말 → 사용자 매뉴얼...**: 활성 UI 언어에 맞춰 한국어 매뉴얼(`manual/ko/README.md`) 또는 영문 매뉴얼(`manual/README.md`)을 엽니다.
- **도움말 → SuperMark 홈페이지**: 활성 언어에 맞는 GitHub README(`README.md`, `README.ko.md`, `README.ja.md`, `README.zh-CN.md`, `README.zh-TW.md`, `README.es.md`, `README.fr.md`, `README.de.md`)로 이동합니다.
- **도움말 → 버전 기록 및 릴리즈** / **문제 보고...**: GitHub Releases 및 이슈 트래커를 엽니다.
- **도움말 → 라이선스...**: SuperMark MIT 라이선스 및 서드파티 오픈소스 고지문을 표시합니다.
- **SuperMark → 업데이트 확인...**: 서명 검증된 인앱 업데이트(`latest.json`)를 확인합니다.

---

## 4. 키보드 단축키 전체 목록

탐색·창 단축키는 **설정 → 어시스턴트 → 키보드 단축키**에서 원하는 키 조합으로 재설정할 수 있습니다(`Esc` 취소, `Backspace`/`Delete` 초기화).

### 검색, 이동 및 문서 탭

| 기능 | 기본 단축키 |
| --- | --- |
| 명령 팔레트 | `F1` |
| 빠른 파일 열기 | `Ctrl+Alt+P` |
| 파일에서 찾기 | `Ctrl+Shift+F` |
| 찾기 | `Ctrl+F` |
| 바꾸기 | `Ctrl+H` |
| 줄로 이동 | `Ctrl+G` |
| 제목으로 이동… | `Ctrl+Shift+H` |
| 목차 전환 | `Ctrl+Shift+O` |
| 문서 통계 전환 | `Ctrl+Shift+I` |
| 새 탭 | `Ctrl+T` |
| 활성 탭 닫기 | `Ctrl+Alt+W` |
| 닫은 탭 다시 열기 | `Ctrl+Shift+T` |
| 다음 탭으로 이동 | `Ctrl+PageDown` / `Ctrl+Tab` |
| 이전 탭으로 이동 | `Ctrl+PageUp` |

### 보기 및 사이드바

| 기능 | 기본 단축키 |
| --- | --- |
| 미리보기 전환 | `Ctrl+Shift+V` |
| 분할 미리보기 전환 | `Ctrl+Shift+P` |
| 파일 사이드바 보기 | `Ctrl+Shift+E` |
| 사이드바 전환 (메뉴) | `Ctrl+Shift+B` |
| 확대 / 축소 / 실제 크기 | `Ctrl+=` / `Ctrl+-` / `Ctrl+0` |
| 전체 화면 전환 | `F11` |

### 서식

| 기능 | 기본 단축키 |
| --- | --- |
| 굵게 / 기울임꼴 / 취소선 | `Ctrl+B` / `Ctrl+I` / `Ctrl+Shift+X` |
| 글머리 기호 / 번호 매기기 / 할 일 목록 | `Ctrl+L` / `Ctrl+Shift+L` / `Ctrl+Shift+T` |
| 코드 블록 / 인용 블록 | `Ctrl+Shift+C` / `Ctrl+Shift+Q` |
| 인라인 수식 / 수식 블록 | `Ctrl+Shift+E` / `Ctrl+Shift+M` |
| 하이퍼링크 삽입 / 이미지 삽입 | `Ctrl+K` / `Ctrl+Shift+G` |

---

[← 07. 뷰어, 다중 포맷 출판 및 외부 도구 연동](07-viewers-publishing-and-external-tools.md) · **챕터 08** · [매뉴얼 홈 →](README.md)
