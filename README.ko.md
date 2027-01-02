<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="SuperMark app icon" width="96" height="96">
</p>

# SuperMark

[English](README.md) · **한국어** · [日本語](README.ja.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md)

**SuperMark**는 **Tauri v2 (Rust + WebView2)**와 **CoreEditor (CodeMirror 6)**로 구축된 **Windows 11**용 고속 마크다운 에디터입니다.

일상 노트 작성부터 기술 명세 문서화, 개인 지식 관리(PKM), 작업 폴더 Git 소스 제어, 다이어그램·학술 인용, 읽기 북마크, 내장 PDF/이미지 뷰어, 그리고 다중 포맷 출판까지 가벼운 네이티브 데스크톱 앱 하나에 통합했습니다.

<p align="center">
  <img src="manual/images/01-workspace-split.png" alt="SuperMark v1.0.0 분할 편집 및 미리보기 화면" width="900">
</p>

---

## 사용자 매뉴얼 및 문서

상세한 화면별 사용 방법, UI 스크린샷, 설정 레퍼런스 및 단축키 목록은 전용 **[`manual/ko/`](manual/ko/README.md)** 페이지에서 확인할 수 있습니다:

- **사용자 매뉴얼 (한국어)**: **[manual/ko/README.md](manual/ko/README.md)**
- **다른 언어 매뉴얼**: [English](manual/README.md) · [日本語](manual/ja/README.md) · [简体中文](manual/zh-CN/README.md) · [繁體中文](manual/zh-TW/README.md) · [Español](manual/es/README.md) · [Français](manual/fr/README.md) · [Deutsch](manual/de/README.md)
- **SuperMark Format 문법 명세**: **[firegong/Markdown-Super-Set-Format](https://github.com/firegong/Markdown-Super-Set-Format)**
- **테마 · 파서 · 내보내기 확장 저장소**: **[https://github.com/firegong/SuperMark-extensions.git](https://github.com/firegong/SuperMark-extensions.git)**

| 챕터 | 다루는 내용 |
| --- | --- |
| 01 | [시작하기 및 작업 공간 레이아웃](manual/ko/01-getting-started-and-workspace.md) |
| 02 | [작성, 편집, 하이브리드 뷰 및 아웃라인](manual/ko/02-writing-editing-and-outline.md) |
| 03 | [북마크, 문서 속성, 템플릿 및 참고 노트](manual/ko/03-bookmarks-properties-templates-and-reference.md) |
| 04 | [SuperMark Format, 다이어그램 및 코드 실행](manual/ko/04-supermark-format-diagrams-and-code.md) |
| 05 | [PKM, 백링크 및 지식 그래프](manual/ko/05-pkm-and-knowledge-graph.md) |
| 06 | [Git 소스 제어, 파일 검색 및 안정성](manual/ko/06-git-search-and-reliability.md) |
| 07 | [뷰어, 다중 포맷 출판 및 외부 도구 연동](manual/ko/07-viewers-publishing-and-external-tools.md) |
| 08 | [설정, 테마, 확장 프로그램 및 단축키](manual/ko/08-settings-themes-extensions-and-shortcuts.md) |

---

## 주요 특징 (`v1.0.0`)

- **깔끔한 데스크톱 워크스페이스 & 8개 언어 통합 지원**: `44px` SuperBook 상단 툴바(`사이드바 전환` 450ms 길게 누르면 고정, 파일/폴더/Git 열기, `편집 / 미리보기 / 분할`, `하이브리드`, `도구` 메뉴), 자동 숨김·고정 가능한 6탭 세그먼트 사이드바(`파일`, `아웃라인`, `검색`, `Git`, `링크`, `북마크`), 세션 복원 문서 탭을 제공합니다. **UI와 상단 네이티브 메뉴 모두 8개 언어**(`English`, `한국어`, `日本語`, `简体中文`, `繁體中文`, `Español`, `Français`, `Deutsch` + `시스템 설정 따름`)를 지원합니다.
- **고속 CoreEditor & `SuperMark Format`**: CodeMirror 6 기반의 요소별 **하이브리드 뷰**(`livePreviewElements`), 슬래시 명령(`/`), Excel/TSV 붙여넣기 및 `^^`/`<<` 셀 병합을 지원하는 비주얼 표 편집기, 복사 친화적 콜아웃, 4종 **캡션 가이드라인**, Mermaid/PlantUML/D2/Graphviz/draw.io 다이어그램, LaTeX 수식, `@citekey` 학술 인용, 옵트인 `{python run}` / `{node run}` / `{sh run}` 실행 청크를 지원합니다.
- **북마크, 문서 속성, 템플릿 및 참고 노트**: YAML **문서 속성 카드** 편집기, 문서당 1개 **다음 읽을 위치** + 다중 위치 읽기 태그(`.supermark/bookmark.json`)와 앵커 텍스트 위치 자동 보정, **문서 템플릿**(`{{date}}`, `{{title}}`, `{{cursor}}`), 나란히 보는 **참고 노트 패널**, `.textbundle`/`.textpack` 패키지 지원을 제공합니다.
- **PKM & 볼트 진단**: Rust 실시간 인덱싱 기반 `[[위키링크]]`, `![[노트]]` 임베드, **백링크 및 미연결 언급**, 중첩 `#parent/child` 태그, **워크스페이스/로컬 지식 그래프**, 나란히 보는 **참고 노트 패널**, 앵커 텍스트 기반 북마크(`.supermark/bookmark.json`), **작업 폴더 링크 및 에셋 검사**를 제공합니다.
- **통합 Git 워크플로우 & 데이터 보호**: Git 서버 클론 및 클린 상태 자동 Pull, 탐색기 실시간 상태 배지(`A` / `M` / `D` / `!`), 에디터 **Diff Gutter**, **Git Graph**, 3-Way 충돌 해결기, Windows DPAPI 암호화 토큰 저장, 다중 파일 찾기/바꾸기, 인코딩·줄 끝 문자 보존, 로컬 `Versions/`, 핫 엑시트 복구까지 갖췄습니다.
- **내장 뷰어 & 모듈형 출판 생태계**: `.pdf` 문서(텍스트 선택 가능)와 이미지 파일을 탭에서 바로 열고, 기본 **PDF**(6슬롯 텍스트 + PNG/JPG 머리글·바닥글, 구분선, 워터마크), **PNG**, **JPG**, **HTML** 내보내기를 즉시 실행합니다. 또한 `https://github.com/firegong/SuperMark-extensions.git`에서 **HWPX**, **Word(`.docx`)**, **EPUB**, **Pandoc HTML**, **Obsidian Markdown**, **슬라이드**, **AsciiDoc** 내보내기 확장과 Light/Dark 페어 테마·추가 파서를 설치할 수 있습니다.

---

## 핵심 아키텍처 개요

- **네이티브 셸 (Tauri v2 / Rust)**: Electron 대신 Windows 11 `WebView2`를 사용하며, 문서 세션, Git, 다중 파일 검색, PKM 그래프 인덱싱, 인용, 다이어그램 CLI/Kroki 연동, Pandoc, PDF 렌더링을 비동기 Rust 모듈로 처리합니다.
- **CodeMirror 6 코어 (`CoreEditor`)**: Lezer 마크다운 파싱, 세분화된 `하이브리드 뷰`, Git diff gutter 데코레이션, `MarkEdit` 호환 확장 런타임, 단일 번들 프론트엔드(`dist/index.html` 및 온디맨드 정적 에셋)로 구성됩니다.
- **완전한 문서 라이프사이클 (`DocumentManager`)**: 인코딩(`UTF-8`, `UTF-8 BOM`, `UTF-16LE`, `UTF-16BE`, `EUC-KR/CP949`) 및 줄 끝 문자(`CRLF`/`LF`/`CR`) 보존, `.textbundle`/`.textpack`, `.pdf`/이미지 뷰어 탭, `notify` 실시간 감시, 로컬 `Versions/`, 외부 충돌 시 대화형 3-Way 병합을 제공합니다.
- **통합 확장 및 업데이터**: [`https://github.com/firegong/SuperMark-extensions.git`](https://github.com/firegong/SuperMark-extensions.git)에서 SHA-256 검증을 거쳐 Light/Dark 페어 테마(`colorScheme: "both"`), 파서, 내보내기 확장을 설치하며, Windows DPAPI 기반 `MarkEdit.secretStorage`와 서명된 인앱 자동 업데이트(`latest.json`)를 지원합니다.

---

## 저장소 구조

```text
SuperMark/
├── README.md                                 # 프로젝트 소개 (영문)
├── README.ko.md, README.ja.md, README.zh-CN.md, README.zh-TW.md, README.es.md, README.fr.md, README.de.md
│                                             # 다국어 프로젝트 소개 (8개 언어)
├── manual/                                   # GitHub용 상세 사용자 매뉴얼 (8개 언어 + UI 스크린샷)
│   ├── README.md, en/01..08.md               # 영문 매뉴얼 (8개 챕터)
│   ├── ko/, ja/, zh-CN/, zh-TW/, es/, fr/, de/ # 다국어 매뉴얼 (각 8개 챕터)
│   └── images/                               # 앱 UI 캡처 이미지 (PNG 14장)
├── LICENSE                                   # MIT 라이선스
├── THIRD_PARTY_NOTICES.md                    # 서드파티 오픈소스 라이선스 고지
├── .github/workflows/                        # CI 및 릴리스 워크플로우 (Windows 11)
├── packages/
│   └── core-editor/                          # CoreEditor (CodeMirror 6, 하이브리드 뷰, Chrome UI, 미리보기 및 테마 엔진)
├── src-tauri/                                # 네이티브 호스트 (Rust / Tauri v2)
│   └── src/                                  # bridge, document, extensions, git, knowledge, markdown, menu, pdf, pandoc, search, settings
└── scripts/                                  # 빌드 및 자동화 스크립트
```

---

## 빌드 및 검증

### 1. `CoreEditor` 프론트엔드 빌드 및 테스트
```bash
cd packages/core-editor
yarn install
yarn build         # ESLint + TypeScript 검사 + 번들 HTML 및 정적 에셋 생성 (dist/)
yarn test:features # 기능 회귀 테스트 실행
yarn test          # CoreEditor 전체 Jest 테스트 실행
```

### 2. Tauri v2 (Rust) 네이티브 호스트 테스트 및 빌드
```bash
cargo test --manifest-path src-tauri/Cargo.toml
cargo build --release --features tauri/custom-protocol --manifest-path src-tauri/Cargo.toml
```

---

## 라이선스 및 크레딧

- 작성자: **firegong** (MIT License)
- 영감을 받은 프로젝트: [MarkEdit-app/MarkEdit](https://github.com/MarkEdit-app/MarkEdit) (MIT License, Copyright (c) 2023 cyanzhong and contributors)
- 전체 라이선스 및 서드파티 고지사항은 `LICENSE`, `THIRD_PARTY_NOTICES.md` 또는 앱 내 **도움말 → 라이선스...**를 확인하세요.
