[English](../en/04-supermark-format-diagrams-and-code.md) · **한국어** · [日本語](../ja/04-supermark-format-diagrams-and-code.md) · [简体中文](../zh-CN/04-supermark-format-diagrams-and-code.md) · [繁體中文](../zh-TW/04-supermark-format-diagrams-and-code.md) · [Español](../es/04-supermark-format-diagrams-and-code.md) · [Français](../fr/04-supermark-format-diagrams-and-code.md) · [Deutsch](../de/04-supermark-format-diagrams-and-code.md) · [매뉴얼 홈](README.md)

# 04. SuperMark Format, 다이어그램 및 코드 실행

SuperMark는 기술 명세서, 엔지니어링 노트, 학술 논문, 다이어그램 중심 문서를 위해 설계된 고성능 Rust 네이티브 마크다운 엔진 **SuperMark Format (`super`)**을 기본 내장하고 있습니다.

![SuperMark Format 미리보기 쇼케이스](../images/08-supermark-format-preview.png)

> 전체 마크업 문법 명세는 [SuperMark Format 저장소](https://github.com/firegong/Markdown-Super-Set-Format)에서 확인할 수 있습니다.

---

## 1. 마크다운 파서 전환

기본값으로 **SuperMark Format (`super`)**이 활성화되어 있습니다.
- 현재 창에서 일시 전환하려면 **보기 → 마크다운 파서**, 앱 기본값을 바꾸려면 **설정 → 일반 → 마크다운 파서**(또는 **문서 속성 (YAML)**의 파일별 `Syntax` 지정)를 사용하세요.
- **확장 → 파서 관리…** (`https://github.com/firegong/SuperMark-extensions.git`)에서 **Extended Markdown**, **GitHub Flavored Markdown**, **CommonMark**, **micromark**, **gMarkdown** 파서를 필요에 따라 추가로 설치할 수 있습니다.

---

## 2. 복사 친화적 콜아웃 및 접기 블록

콜아웃은 렌더링 시 **복사 친화적 유니코드 기호**(`ⓘ`, `✦`, `!!`, `⚠`, `⊘`)를 사용하므로 미리보기 영역을 복사해 Word, Notion, Outlook, 웹 에디터 등에 붙여넣어도 아이콘 의미가 깨지지 않습니다.

```markdown
> [!tip] Copy-Friendly Callout
> Press `Ctrl+Alt+P` for **Quick Open**, `F1` for **Command Palette**, or `Ctrl+V` to paste screenshots straight into `assets/`.
```

지원 유형: `note`, `tip`, `important`, `warning`, `caution` 및 별칭, 접기 가능한 펜스 Div(`:::callout{collapse}`).

---

## 3. SuperMark 캡션 가이드라인 (4종)

**설정 → 미리보기 → SuperMark 캡션 가이드라인**을 켜면(또는 명령 팔레트 `Toggle SuperMark Caption Guidelines`) 기술 문서의 4대 요소에 일관된 번호·제목 캡션을 자동 적용합니다.

| 구분 | 사용 방식 / 메타데이터 | 출력 형태 |
| --- | --- | --- |
| **다이어그램 (`Diagrams`)** | 다이어그램 코드 블록 위 `<!-- diagram title="SuperMark Desktop Pipeline" -->` | 렌더링된 SVG/PNG 카드 하단에 중앙 정렬 캡션 자동 표시 |
| **표 (`Tables`)** | 마크다운 표 상/하단 캡션 메타데이터 | 표준화된 표 캡션 및 헤더·테두리 스타일 적용 |
| **코드 블록 (`Code Blocks`)** | 코드 펜스 제목·캡션 속성 | 언어 배지, 캡션 헤더 및 원클릭 **Copy** 버튼 제공 |
| **그림 (`Figures`)** | 이미지 캡션 메타데이터 / alt 설명 | 중앙 정렬 그림 블록 및 캡션 표시 |

---

## 4. 다이어그램: Mermaid, PlantUML, D2, Graphviz & draw.io

**하이브리드 뷰**, **미리보기**, **분할 보기**, 내보낸 **PDF/HTML** 모두에서 5종 다이어그램을 렌더링합니다.

- **Mermaid** (` ```mermaid `): 내장 `mermaid.min.js`로 외부 설치 없이 오프라인 즉시 렌더링
- **PlantUML** (` ```plantuml `): 로컬 **PlantUML** + **OpenJDK (`java`)** 또는 Kroki 서버
- **D2** (` ```d2 `): 로컬 **`d2`** CLI 또는 Kroki 서버
- **Graphviz** (` ```dot ` / ` ```graphviz `): 로컬 **`dot`** CLI (또는 내장 Viz.js / Kroki)
- **draw.io**: 임베드 다이어그램 렌더링 지원

### 다이어그램 상호작용 버튼
- **`Source`**: 렌더링된 그림과 원본 다이어그램 소스 코드를 즉시 전환해 확인합니다.
- **`Copy Image`**: 다이어그램을 선명한 **PNG** 이미지로 클립보드에 복사해 Slack, Teams, PowerPoint, Word에 바로 붙여넣을 수 있습니다.
- SVG 대신 PNG 출력을 원하면 블록 옵션에 `format: png`를 지정할 수 있습니다.

### 로컬 CLI vs Kroki 서버 (`설정 → 일반 → 다이어그램`)
- **다이어그램 렌더링 (`Diagram Rendering`)**:
  - `Auto` *(Local tools, then server)*: 로컬 CLI 도구가 연결되어 있으면 우선 사용하고, 없을 때만 설정된 다이어그램 서버를 사용합니다.
  - `Local Only`: 다이어그램 소스를 네트워크로 전송하지 않고 내장 엔진 및 **외부 애플리케이션**에 연결된 로컬 CLI만 사용합니다.
  - `Server Only`: 지정된 **다이어그램 서버**(기본 Kroki 서버 또는 `settings.json`에 지정한 사내 Self-hosted Kroki URL)에서 렌더링합니다.

---

## 5. LaTeX 수식, 탭 세트, 포함 및 학술 인용

- **LaTeX 수식**: 인라인(`$E = mc^2$`)과 블록 수식(`$$...$$`), **수식 번호 매기기**(**서식 → 고급 → 수식 번호 매기기**) 지원
- **탭 세트 (`서식 → 블록 → 탭 세트`)**: `::::{.tabset}` 구문으로 언어별·OS별 안내를 탭 UI로 묶어 표현
- **키보드 키 배지**: `kbd:[Ctrl+S]` (**서식 → 고급 → 키보드 키**)
- **변수 치환, 파일 포함 및 정의 목록**: **서식 → 고급** 메뉴 제공
- **학술 인용 (`@citekey`)**: 작업 폴더 또는 YAML frontmatter에 `.bib` / `.csl.json` 서지 파일이 연결되어 있으면 `@` 입력 시 자동 완성과 미리보기 참고문헌 렌더링(및 Pandoc `--citeproc` 연동)을 제공합니다.

---

## 6. 옵트인 실행 가능 코드 청크 (`{python run}`)

재현 가능한 기술 노트를 위해 `{python run}`, `{node run}` / `{js run}`, `{sh run}` 실행 청크를 지원하며 **2중 안전 잠금**으로 보호됩니다:

1. **설정 → 미리보기 → 코드 청크 실행 (`Execute Code Chunks`)** 활성화 (타임아웃 `1~60초` 설정 가능)
2. 해당 문서 상단 YAML frontmatter에 명시적으로 허용 선언:
   ```yaml
   ---
   execute: true
   ---
   ```

### 출력 및 `.cache/<label>` 캐시
- 실행 결과(표준 출력, 표, 생성 그래프 등)가 미리보기 코드 블록 바로 아래에 표시됩니다.
- 라벨이 지정된 청크는 `.cache/<label>`에 결과를 캐시하므로 불필요한 재실행 없이 빠르게 미리보기를 갱신할 수 있습니다.

---

[← 03. 북마크, 문서 속성, 템플릿 및 참고 노트](03-bookmarks-properties-templates-and-reference.md) · **챕터 04** · [05. PKM, 백링크 및 지식 그래프 →](05-pkm-and-knowledge-graph.md)
