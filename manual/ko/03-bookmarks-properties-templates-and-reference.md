[English](../en/03-bookmarks-properties-templates-and-reference.md) · **한국어** · [日本語](../ja/03-bookmarks-properties-templates-and-reference.md) · [简体中文](../zh-CN/03-bookmarks-properties-templates-and-reference.md) · [繁體中文](../zh-TW/03-bookmarks-properties-templates-and-reference.md) · [Español](../es/03-bookmarks-properties-templates-and-reference.md) · [Français](../fr/03-bookmarks-properties-templates-and-reference.md) · [Deutsch](../de/03-bookmarks-properties-templates-and-reference.md) · [매뉴얼 홈](README.md)

# 03. 북마크, 문서 속성, 템플릿 및 참고 노트

SuperMark는 YAML 메타데이터 카드 편집기, 줄 밀림에 강한 읽기 북마크 시스템, 재사용 가능한 문서 템플릿, 나란히 보는 참고 노트 패널, 그리고 TextBundle 패키지를 기본 제공합니다.

![북마크 사이드바와 YAML 문서 속성 편집 모달](../images/04-bookmarks-properties.png)

---

## 1. 문서 속성 (`YAML` Frontmatter 카드)

상단 툴바의 **속성** 아이콘 또는 **도구 → 문서 속성 (YAML)…**을 누르면 원본 YAML 문법 실수 없이 문서 메타데이터를 폼 UI로 안전하게 편집할 수 있습니다:

- **제목(`Title`) 및 작성자(`Author`)**: PDF 내보내기 머리글·바닥글이나 문서 정리 시 참조되는 기본 속성
- **날짜(`Date`)**: 원클릭 **Today** 버튼으로 오늘 날짜 자동 입력
- **태그(`Tags`)**: 쉼표로 구분된 문서 태그 (사이드바 **링크** 탭 및 **지식 그래프**와 자동 연동)
- **구문(`Syntax`)**: **기본값(앱 설정)**을 따르거나 문서별로 특정 파서(`SuperMark Format`, `Extended`, `GFM`, `CommonMark`) 지정 가능
- **사용자 정의 YAML (`Custom YAML`)**: `execute: true`나 서지 파일 경로 등 추가 YAML 속성을 자유롭게 입력
- **YAML 제거(`Remove YAML`)** 또는 **적용(`Apply`)** 버튼으로 문서 상단 헤더를 깔끔하게 반영합니다.

---

## 2. 읽기 북마크 및 `.supermark/bookmark.json`

상단 툴바 **북마크** 팝오버와 사이드바 **북마크** 탭은 **이어서 읽기**와 **복수 위치 태깅**을 구분해 관리합니다.

### 두 가지 북마크 계층
1. **다음 읽을 위치 (`Mark Read…`)**: 문서당 **1개**의 "여기까지 읽고 작업했다"는 커서 위치를 지정합니다. 긴 사양서나 문서를 다시 열었을 때 즉시 이어 볼 수 있습니다.
2. **다중 위치 태그 (`+ Add Tag`)**: 문서 내 여러 줄에 `Next Read`, `Revisit`, `Important`, `To Verify` 또는 사용자 정의 태그와 메모를 달아 관리합니다.

### 앵커 텍스트 기반 위치 자동 보정
앞부분 문단이 추가·수정·삭제되어 줄 번호가 바뀌더라도, 각 북마크가 저장한 주변 **앵커 텍스트(Anchor Text)**를 기준으로 실제 문장 위치를 다시 찾아가므로 잘못된 줄로 이동하지 않습니다.

### 미리보기 텍스트 선택 북마크 & 서식 적용
**미리보기** 화면에서 원하는 문장을 드래그해 선택하면 즉시 북마크 태그를 붙이거나 **`강조(Highlight)`**, **`굵게(Bold)`**, **`기울임(Italic)`** 서식을 원본 마크다운에 바로 적용할 수 있습니다.

### 작업 폴더 태그 설정 (`.supermark/bookmark.json`)
- 사이드바 상단에서 **현재 문서(`Current Document`)** 또는 **전체 폴더(`All Folders`)** 기준으로 전환하고, 검색창 및 태그 알약(`All`, `Next Read`, `Important`, `To Check`)으로 즉시 필터링합니다.
- 프로젝트별 사용자 정의 태그 정의는 `<작업 폴더>/.supermark/bookmark.json`에 저장됩니다:
  ```json
  {
    "version": 1,
    "tags": [
      { "id": "reading", "label": "Next Read", "icon": "📍", "mode": "single", "color": "#2563eb" },
      { "id": "revisit", "label": "Revisit", "icon": "🔖", "mode": "multi", "color": "#d97706" },
      { "id": "important", "label": "Important", "icon": "⭐", "mode": "multi", "color": "#dc2626" },
      { "id": "todo", "label": "To Verify", "icon": "✅", "mode": "multi", "color": "#059669" }
    ],
    "bookmarks": []
  }
  ```
- 사이드바 **북마크** 탭 상단의 북마크 추가 버튼 바로 옆 **`bookmark.json` 열기** 아이콘을 클릭하면 설정 파일을 에디터에서 바로 열어 편집할 수 있습니다.

---

## 3. 문서 템플릿 (`파일 → 템플릿에서 새로 만들기…`)

![템플릿에서 새 문서 만들기 모달](../images/07-templates-modal.png)

반복 작성하는 설계서, 회의록, 연구 노트를 정해진 양식으로 빠르게 생성할 수 있습니다:

1. **파일 → 템플릿에서 새로 만들기…**를 엽니다.
2. 왼쪽 목록에서 기본 또는 사용자 템플릿을 고르고 **제목(`Title`)**을 입력하면 오른쪽에서 치환된 마크다운 결과를 미리 볼 수 있습니다.
3. **템플릿 폴더 열기(`Open Templates Folder`)**를 눌러 작업용 `.md` 템플릿을 자유롭게 추가·수정할 수 있습니다.

### 지원 플레이스홀더
| 플레이스홀더 | 치환 결과 |
| --- | --- |
| `{{title}}` | 모달에 입력한 새 문서 제목으로 치환 |
| `{{date}}` | 오늘 날짜(`YYYY-MM-DD`)로 치환 |
| `{{cursor}}` | 문서 생성 후 에디터 커서가 놓일 시작 위치 지정 |

---

## 4. 나란히 보는 참고 노트 패널 (`Reference Note Pane`)

현재 편집 중인 메인 탭을 벗어나지 않고 다른 문서를 오른쪽에 고정해 보면서 집필할 수 있습니다:

- **열기 방법**:
  - **파일** 사이드바에서 노트를 우클릭 → **참조 노트로 열기**, 또는
  - **보기 → 참조 노트 패널 토글** / **도구 → 참조 노트 패널** / 명령 팔레트(`F1 → Toggle Reference Note Pane`) 실행
- **패널 상단 컨트롤**:
  - **파일 드롭다운**: 작업 폴더 내 다른 파일로 즉시 전환
  - **`Source`**: 렌더링된 미리보기와 원본 텍스트 전환
  - **`Tab`**: 참고 노트를 독립된 문서 탭으로 전환해 열기
  - **`×`**: 참고 노트 패널 닫기

---

## 5. 문서 패키지 (`TextBundle` 및 `TextPack`)

SuperMark는 이미지·리소스가 함께 묶인 **`.textbundle`** 폴더와 압축 **`.textpack`** 아카이브를 네이티브로 지원합니다:
- **파일 → TextBundle 열기...** 또는 드래그 앤 드롭으로 열기
- 패키지 내부 `assets/` 이미지가 하이브리드 뷰와 미리보기 모두에서 즉시 표시되며 편집 내용이 패키지에 저장됩니다.

---

[← 02. 작성, 편집, 하이브리드 뷰 및 아웃라인](02-writing-editing-and-outline.md) · **챕터 03** · [04. SuperMark Format, 다이어그램 및 코드 실행 →](04-supermark-format-diagrams-and-code.md)
