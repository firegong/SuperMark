[English](../en/05-pkm-and-knowledge-graph.md) · **한국어** · [日本語](../ja/05-pkm-and-knowledge-graph.md) · [简体中文](../zh-CN/05-pkm-and-knowledge-graph.md) · [繁體中文](../zh-TW/05-pkm-and-knowledge-graph.md) · [Español](../es/05-pkm-and-knowledge-graph.md) · [Français](../fr/05-pkm-and-knowledge-graph.md) · [Deutsch](../de/05-pkm-and-knowledge-graph.md) · [매뉴얼 홈](README.md)

# 05. PKM, 백링크 및 지식 그래프

SuperMark에서 폴더를 열면(**파일 → 폴더 열기...**) Rust 기반 실시간 **개인 지식 관리(PKM)** 인덱서가 작동해 위키링크, 중첩 `#태그`, 백링크, 미연결 언급, 그리고 인터랙티브 지식 그래프를 즉시 탐색할 수 있습니다.

![링크 사이드바와 지식 그래프 모달](../images/09-knowledge-graph-pkm.png)

---

## 1. 위키링크, 노트 임베드 및 링크 자동 리팩토링

- **위키링크 문법 (`[[...]]`)**:
  - `[[02-hybrid-view]]` — 작업 폴더 내 다른 노트로 연결
  - `[[02-hybrid-view#Hybrid View]]` — 대상 노트의 특정 제목 섹션으로 바로 연결
  - `[[02-hybrid-view|하이브리드 편집 가이드]]` — 사용자 지정 별칭 텍스트로 표시
  - `[[` 입력 시 작업 폴더 노트 목록이 자동 완성되며, **`Ctrl+클릭`**으로 링크를 따라갑니다(**서식 → 링크 → 위키링크**).
- **노트 임베드 (`![[...]]`)**:
  - 다른 노트 전체나 특정 `#섹션`을 미리보기 본문에(또는 `livePreviewElements`의 `Note Embeds` 활성 시 에디터 내부에도) 직접 삽입해 표시합니다.
- **파일 이름 변경 시 자동 링크 업데이트**:
  - **파일** 사이드바에서 파일 이름을 바꾸면 작업 폴더 전체 문서의 관련 `[[위키링크]]`를 자동으로 갱신해(`update_links_for_rename`) 링크가 깨지지 않습니다.

---

## 2. 링크(`Links`) 사이드바 탭 (`백링크`, `미연결 언급`, 중첩 `#태그`)

세그먼트 사이드바의 **링크** 탭은 현재 열려 있는 노트에 맞춰 자동으로 관계를 정리해 보여줍니다:

- **필터 입력창**: 백링크, 미연결 언급, 태그를 키워드로 즉시 필터링합니다.
- **백링크 (`BACKLINKS`)**: 현재 노트를 참조하는 모든 문서와 줄 번호(`L19`), 주변 문맥 스니펫을 나열합니다. 항목을 클릭하면 해당 문서의 그 줄로 바로 이동합니다.
- **미연결 언급 (`UNLINKED MENTIONS`)**: 링크는 걸려 있지 않지만 다른 문서 본문에 현재 노트 파일명·제목이 언급된 위치를 찾아주며, 클릭 한 번으로 `[[위키링크]]`로 연결할 수 있습니다.
- **작업 폴더 태그 (`WORKSPACE #TAGS`, `#parent/child`)**:
  - `#project/supermark/editor`, `#publishing/pdf` 같은 계층형 태그를 트리 구조와 문서 수와 함께 정리해 보여줍니다.
  - 패널에서 작업 폴더 전체 **태그 일괄 이름 바꾸기**(`rename_workspace_tag`)도 지원합니다.

---

## 3. 인터랙티브 지식 그래프 (`Knowledge Graph`)

**링크** 사이드바의 **Graph View** 버튼, **보기 → 지식 그래프...**, **도구 → 지식 그래프**, 또는 명령 팔레트(`F1 → Open Knowledge Graph` / `Open Local Graph`)로 엽니다:

- **범위 선택**:
  - **워크스페이스 그래프 (`Workspace Graph`)**: 폴더 전체의 노트와 `#태그` 연결 구조를 한눈에 조망합니다.
  - **로컬 그래프 (`1-hop`)**: 현재 노트를 중심으로 직접 연결된 이웃 노드만 표시합니다.
  - **로컬 그래프 (`2-hop`)**: 2단계 확장 연결망까지 넓혀서 탐색합니다.
- **필터 및 표시 옵션**:
  - **`Filter nodes or #tags…`**: 원하는 노드·태그 군집을 즉시 강조해 찾습니다.
  - **`#tags` 체크박스**: 그래프에 태그 노드(`#project/supermark` 등) 포함 여부를 토글합니다.
  - **`Orphans` 체크박스**: 연결이 없는 고립 노트를 그래프에 표시할지 숨길지 전환합니다.
- 그래프 캔버스의 노드를 클릭하면 해당 노트가 즉시 열립니다.

---

## 4. 작업 폴더 링크 및 에셋 검사 (`진단`)

![작업 폴더 링크 및 에셋 검사 모달](../images/05-diagnostics-and-links.png)

문서 발행이나 Git 커밋 전 **링크** 사이드바의 **Check Links** 버튼 또는 **보기 → 작업 폴더 링크 및 에셋 검사…** (`F1 → Check Workspace Links`)를 실행하세요:

- **깨진 링크 (`Broken Links`)**: 존재하지 않는 노트나 제목을 가리키는 `[[위키링크]]`·마크다운 링크를 파일·줄 번호(`03-git-workflow.md:12`)와 함께 나열합니다.
- **누락된 이미지 (`Missing Images`)**: 디스크에서 찾을 수 없는 상대 경로 이미지(`assets/cover-preview.png`)를 찾아냅니다.
- **참조되지 않은 에셋 (`Unreferenced Assets`)**: 어떤 문서에서도 링크하지 않는 `assets/` 파일 목록과 용량을 보여주며, 체크 후 **Delete Selected** 버튼으로 한 번에 정리할 수 있습니다.

---

[← 04. SuperMark Format, 다이어그램 및 코드 실행](04-supermark-format-diagrams-and-code.md) · **챕터 05** · [06. Git 소스 제어, 파일 검색 및 안정성 →](06-git-search-and-reliability.md)
