<p align="center">
  <img src="../../src-tauri/icons/128x128@2x.png" alt="SuperMark app icon" width="84" height="84">
</p>

# SuperMark 사용자 매뉴얼 (`v1.0.0`)

[English](../README.md) · **한국어** · [日本語](../ja/README.md) · [简体中文](../zh-CN/README.md) · [繁體中文](../zh-TW/README.md) · [Español](../es/README.md) · [Français](../fr/README.md) · [Deutsch](../de/README.md) · [프로젝트 README로 돌아가기](../../README.ko.md)

**Windows 11**용 **SuperMark** 공식 사용자 매뉴얼입니다.
SuperMark는 가벼운 **Tauri v2 (Rust + WebView2)** 네이티브 셸 위에 **CoreEditor (CodeMirror 6)**, 내장 **SuperMark Format** 파서, 워크스페이스 Git 소스 제어, PKM 지식 그래프, 읽기 북마크, 내장 PDF/이미지 뷰어, 그리고 [`SuperMark-extensions`](https://github.com/firegong/SuperMark-extensions.git) 기반 확장형 출판/테마/파서 생태계를 하나로 통합한 데스크톱 마크다운 에디터입니다.

![SuperMark 분할 편집 및 미리보기 작업 공간](../images/01-workspace-split.png)

---

## 목차

| # | 챕터 | 다루는 내용 |
| --- | --- | --- |
| 01 | [시작하기 및 작업 공간 레이아웃](01-getting-started-and-workspace.md) | 설치, 8개 언어 UI·네이티브 메뉴 설정, `44px` 상단 툴바, 자동 숨김/고정 6탭 사이드바, 문서 탭, 상태 표시줄, 빠른 열기, 명령 팔레트 |
| 02 | [작성, 편집, 하이브리드 뷰 및 아웃라인](02-writing-editing-and-outline.md) | 편집/하이브리드 뷰(`livePreviewElements`)/미리보기/분할 모드, 슬래시 명령(`/`), 비주얼 표 편집기, 아웃라인 재정렬, 다크 모드, 찾기/바꾸기, 작성 도우미 |
| 03 | [북마크, 문서 속성, 템플릿 및 참고 노트](03-bookmarks-properties-templates-and-reference.md) | YAML 문서 속성 편집기, 다음 읽을 위치 및 다중 태그 북마크(`.supermark/bookmark.json`), 문서 템플릿, 나란히 보는 참고 노트 패널, TextBundle/TextPack |
| 04 | [SuperMark Format, 다이어그램 및 코드 실행](04-supermark-format-diagrams-and-code.md) | 내장 `super` 파서, 복사 친화적 콜아웃, 4종 캡션 가이드라인, Mermaid/PlantUML/D2/Graphviz/draw.io, LaTeX 수식, 인용(`@citekey`), 실행 가능 코드 청크(`{python run}`) |
| 05 | [PKM, 백링크 및 지식 그래프](05-pkm-and-knowledge-graph.md) | 위키링크(`[[Note]]`), 노트 임베드(`![[note]]`), 백링크 & 미연결 언급, 중첩 `#parent/child` 태그, 워크스페이스/로컬 지식 그래프, 링크·에셋 진단 |
| 06 | [Git 소스 제어, 파일 검색 및 안정성](06-git-search-and-reliability.md) | Git 서버에서 열기, 클린 상태 자동 Pull, 탐색기 Git 배지, Diff Gutter, 스테이지/커밋/브랜치/스태시, 3-Way 충돌 해결, Git Graph, 전체 검색·치환, 로컬 버전 이력 및 핫 엑시트 |
| 07 | [뷰어, 다중 포맷 출판 및 외부 도구 연동](07-viewers-publishing-and-external-tools.md) | 내장 PDF 뷰어 & 이미지 뷰어, PDF 내보내기(6슬롯 텍스트/PNG/JPG 머리글·바닥글, 구분선, 워터마크), PNG/JPG/HTML, 확장 내보내기(`Manage Exporters...`), 외부 앱 자동 연결 |
| 08 | [설정, 테마, 확장 프로그램 및 단축키](08-settings-themes-extensions-and-shortcuts.md) | 5개 설정 탭(`일반` 기본 탭), UI/사이드바 폰트 독립 설정, Light/Dark 페어 테마, `SuperMark-extensions` (`Manage Theme / Parsers / Exporters`), 도움말 링크, 단축키 전체 목록 |

---

## 빠른 작업 흐름 안내

```mermaid
flowchart LR
  A["파일 / 폴더 / Git 저장소 열기"] --> B["편집 · 하이브리드 · 분할 뷰로 작성"]
  B --> C["아웃라인 · 북마크 · 링크 · 지식 그래프로 구조화"]
  C --> D["Git 패널 · Git Graph · 전체 파일 검색으로 협업"]
  D --> E["PDF · PNG · JPG · HTML · 확장 내보내기로 출판"]
```

### 한눈에 보는 핵심 진입점

- **설정 (`Ctrl+,` 또는 상단 툴바 톱니바퀴)**: 열면 기본적으로 **일반(`General`)** 탭이 열리며, **8개 언어**(`시스템 설정 따름` 포함) 전환 시 UI와 상단 네이티브 메뉴가 함께 번역됩니다. 기본 마크다운 파서와 외부 도구(`Pandoc`, `OpenJDK`, `PlantUML`, `D2`, `Graphviz`, `Git`) 경로도 이곳에서 관리합니다.
- **명령 팔레트 (`F1`) & 빠른 열기 (`Ctrl+Alt+P`)**: 모든 편집, 보기, PKM, Git, 북마크, 내보내기 명령 실행은 물론 작업 폴더 파일 이동, `@제목` 점프, `:줄번호` 이동을 한 번에 처리합니다.
- **확장 메뉴 (`확장 → 테마 관리 / 파서 관리 / 내보내기 도구 관리...`)**: [`https://github.com/firegong/SuperMark-extensions.git`](https://github.com/firegong/SuperMark-extensions.git) 통합 레지스트리에서 Light/Dark 페어 테마, 추가 파서, HWPX/DOCX/EPUB 등의 내보내기 확장을 설치하고 업데이트합니다.
- **도움말 메뉴 (`도움말 → 사용자 매뉴얼... / SuperMark 홈페이지`)**: 현재 설정된 UI 언어에 맞춰 한국어/다국어 GitHub 매뉴얼과 홈페이지를 자동으로 엽니다.

---

다음 장: [01. 시작하기 및 작업 공간 레이아웃 →](01-getting-started-and-workspace.md)
