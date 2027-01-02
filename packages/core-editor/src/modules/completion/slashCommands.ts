import { Completion, CompletionContext, CompletionResult, pickedCompletion } from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { t } from '../../chrome/i18n';

export interface SlashCommandItem {
  command: string;
  label: string;
  category: string;
  detail: string;
  insert: string | (() => string);
  /** Cursor offset from start of inserted text, when `selectionOffset` is omitted. */
  cursorOffset?: number;
  /** Range `[startOffset, endOffset]` to select inside inserted text. */
  selectionOffset?: [number, number];
  keywords?: string[];
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatTodayDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function formatNowTime(): string {
  const d = new Date();
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function formatNowDateTime(): string {
  return `${formatTodayDate()} ${formatNowTime()}`;
}

export const SLASH_COMMANDS: SlashCommandItem[] = [
  { command: '/h1', label: 'Heading 1', category: 'Heading', detail: '# Large heading', insert: '# ', keywords: ['title', 'heading', '제목', '見出し', '标题', '標題'] },
  { command: '/h2', label: 'Heading 2', category: 'Heading', detail: '## Section heading', insert: '## ', keywords: ['section', 'heading', '제목', '見出し', '标题', '標題'] },
  { command: '/h3', label: 'Heading 3', category: 'Heading', detail: '### Subsection heading', insert: '### ', keywords: ['heading', '제목', '見出し', '标题', '標題'] },
  { command: '/h4', label: 'Heading 4', category: 'Heading', detail: '#### Minor heading', insert: '#### ', keywords: ['heading', '제목', '見出し', '标题', '標題'] },
  { command: '/h5', label: 'Heading 5', category: 'Heading', detail: '##### Small heading', insert: '##### ', keywords: ['heading', '제목', '見出し', '标题', '標題'] },
  { command: '/h6', label: 'Heading 6', category: 'Heading', detail: '###### Tiny heading', insert: '###### ', keywords: ['heading', '제목', '見出し', '标题', '標題'] },
  { command: '/todo', label: 'Task List Item', category: 'List', detail: '- [ ] Checkbox item', insert: '- [ ] ', keywords: ['task', 'checkbox', 'check', '할일', '체크', 'タスク', '待办', '待辦'] },
  { command: '/bullet', label: 'Bullet List', category: 'List', detail: '- Unordered item', insert: '- ', keywords: ['list', 'ul', '목록', '리스트', '箇条書き', '列表'] },
  { command: '/num', label: 'Numbered List', category: 'List', detail: '1. Ordered item', insert: '1. ', keywords: ['ordered', 'list', 'ol', '번호', '목록', '番号', '有序'] },
  { command: '/quote', label: 'Blockquote', category: 'Block', detail: '> Quoted paragraph', insert: '> ', keywords: ['blockquote', '인용', '引用', 'cita'] },
  {
    command: '/note',
    label: 'Note Callout',
    category: 'Callout',
    detail: '> [!NOTE] Admonition',
    insert: '> [!NOTE]\n> ',
    keywords: ['callout', 'admonition', '콜아웃', '노트', '注記', '标注', '標註'],
  },
  {
    command: '/tip',
    label: 'Tip Callout',
    category: 'Callout',
    detail: '> [!TIP] Helpful advice',
    insert: '> [!TIP]\n> ',
    keywords: ['callout', 'admonition', '콜아웃', '팁', 'ヒント', '提示'],
  },
  {
    command: '/warning',
    label: 'Warning Callout',
    category: 'Callout',
    detail: '> [!WARNING] Caution alert',
    insert: '> [!WARNING]\n> ',
    keywords: ['callout', 'admonition', '콜아웃', '경고', '警告'],
  },
  {
    command: '/caution',
    label: 'Caution Callout',
    category: 'Callout',
    detail: '> [!CAUTION] Risk alert',
    insert: '> [!CAUTION]\n> ',
    keywords: ['callout', 'danger', 'admonition', '콜아웃', '주의', '注意'],
  },
  {
    command: '/important',
    label: 'Important Callout',
    category: 'Callout',
    detail: '> [!IMPORTANT] Key note',
    insert: '> [!IMPORTANT]\n> ',
    keywords: ['callout', 'admonition', '콜아웃', '중요', '重要'],
  },
  {
    command: '/code',
    label: 'Code Block',
    category: 'Block',
    detail: 'Fenced code block',
    insert: '```text\n\n```',
    selectionOffset: [3, 7],
    keywords: ['fence', 'snippet', '코드', 'コード', '代码', '程式碼'],
  },
  {
    command: '/py',
    label: 'Python Code Block',
    category: 'Block',
    detail: '```python fenced block',
    insert: '```python\n\n```',
    cursorOffset: 10,
    keywords: ['python', 'code', '파이썬', '코드'],
  },
  {
    command: '/js',
    label: 'JavaScript Code Block',
    category: 'Block',
    detail: '```javascript fenced block',
    insert: '```javascript\n\n```',
    cursorOffset: 14,
    keywords: ['javascript', 'js', 'code', '자바스크립트', '코드'],
  },
  {
    command: '/sh',
    label: 'Shell Code Block',
    category: 'Block',
    detail: '```bash fenced block',
    insert: '```bash\n\n```',
    cursorOffset: 8,
    keywords: ['bash', 'shell', 'terminal', '셸', '터미널', '코드'],
  },
  {
    command: '/math',
    label: 'Math Block',
    category: 'Block',
    detail: '$$ LaTeX display math $$',
    insert: '$$\n\n$$',
    cursorOffset: 3,
    keywords: ['latex', 'formula', 'equation', '수식', '数式', '公式', '數學'],
  },
  {
    command: '/table',
    label: 'Table (3x3)',
    category: 'Block',
    detail: 'Markdown pipe table',
    insert: '| Column 1 | Column 2 | Column 3 |\n| :--- | :--- | :--- |\n| Cell 1 | Cell 2 | Cell 3 |\n| Cell 4 | Cell 5 | Cell 6 |',
    selectionOffset: [2, 10],
    keywords: ['grid', 'columns', '표', '테이블', '表', 'テーブル', '表格'],
  },
  {
    command: '/date',
    label: 'Today Date',
    category: 'Date',
    detail: 'Insert YYYY-MM-DD',
    insert: () => formatTodayDate(),
    keywords: ['today', 'date', '날짜', '오늘', '日付', '今日', '日期'],
  },
  {
    command: '/time',
    label: 'Current Time',
    category: 'Date',
    detail: 'Insert HH:MM',
    insert: () => formatNowTime(),
    keywords: ['clock', 'time', '시간', '시각', '時間', '時刻', '时间', '時間'],
  },
  {
    command: '/datetime',
    label: 'Date & Time',
    category: 'Date',
    detail: 'Insert YYYY-MM-DD HH:MM',
    insert: () => formatNowDateTime(),
    keywords: ['timestamp', 'date', 'time', '날짜', '시간', '日時', '日期时间'],
  },
  {
    command: '/toc',
    label: 'Table of Contents',
    category: 'Block',
    detail: '[TOC] auto-generated outline',
    insert: '[TOC]\n',
    keywords: ['outline', 'index', '목차', '目次', '目录', '目錄'],
  },
  {
    command: '/details',
    label: 'Collapsible Details',
    category: 'Block',
    detail: '<details> toggle section',
    insert: '<details>\n<summary>Summary</summary>\n\nContent\n</details>',
    selectionOffset: [19, 26],
    keywords: ['collapse', 'toggle', 'accordion', 'fold', '접기', '토글', '折りたたみ', '折叠', '摺疊'],
  },
  {
    command: '/image',
    label: 'Image',
    category: 'Media',
    detail: '![alt](url) image link',
    insert: '![alt](https://)',
    selectionOffset: [2, 5],
    keywords: ['img', 'picture', 'photo', '이미지', '사진', '그림', '画像', '图片', '圖片'],
  },
  {
    command: '/link',
    label: 'Hyperlink',
    category: 'Media',
    detail: '[text](url) link',
    insert: '[text](https://)',
    selectionOffset: [1, 5],
    keywords: ['url', 'href', 'anchor', '링크', '주소', 'リンク', '链接', '連結'],
  },
  {
    command: '/frontmatter',
    label: 'YAML Frontmatter',
    category: 'SuperMark',
    detail: 'Document metadata header',
    insert: () => `---\ntitle: \ndate: ${formatTodayDate()}\ntags: []\n---\n\n`,
    cursorOffset: 11,
    keywords: ['yaml', 'metadata', 'header', '프론트매터', '메타데이터', '속성', 'メタデータ', '元数据'],
  },
  {
    command: '/mermaid',
    label: 'Mermaid Diagram',
    category: 'Diagram',
    detail: 'Flowchart / Sequence / Gantt',
    insert: '```mermaid\nflowchart LR\n  A[Start] --> B[End]\n```',
    cursorOffset: 11,
    keywords: ['diagram', 'chart', 'flowchart', '다이어그램', '차트', 'フロー図', '图表'],
  },
  {
    command: '/plantuml',
    label: 'PlantUML Diagram',
    category: 'Diagram',
    detail: '@startuml ... @enduml',
    insert: '```plantuml\n@startuml\nAlice -> Bob: Hello\n@enduml\n```',
    cursorOffset: 22,
    keywords: ['diagram', 'uml', 'sequence', '다이어그램'],
  },
  {
    command: '/d2',
    label: 'D2 Diagram',
    category: 'Diagram',
    detail: 'Declarative architecture diagram',
    insert: '```d2\nclient -> server: Request\n```',
    cursorOffset: 6,
    keywords: ['diagram', 'architecture', '다이어그램'],
  },
  {
    command: '/graphviz',
    label: 'Graphviz DOT Diagram',
    category: 'Diagram',
    detail: 'Directed / undirected graph',
    insert: '```dot\ndigraph G {\n  A -> B;\n}\n```',
    cursorOffset: 20,
    keywords: ['dot', 'diagram', 'graph', '다이어그램', '그래프'],
  },
  {
    command: '/tabset',
    label: 'SuperMark TabSet',
    category: 'SuperMark',
    detail: ':::: {.tabset} tabbed container',
    insert: ':::: {.tabset}\n::: {title="Tab 1"}\nContent 1\n:::\n\n::: {title="Tab 2"}\nContent 2\n:::\n::::',
    selectionOffset: [27, 32],
    keywords: ['tabs', 'supermark', '탭'],
  },
  {
    command: '/caption',
    label: 'SuperMark Caption Block',
    category: 'SuperMark',
    detail: 'Figure / Table / Diagram caption',
    insert: 'Figure 1. Caption description',
    selectionOffset: [10, 29],
    keywords: ['figure', 'supermark', 'guideline', '캡션', '그림'],
  },
  {
    command: '/pagebreak',
    label: 'Page Break',
    category: 'SuperMark',
    detail: 'PDF print page break comment',
    insert: '<!-- pagebreak -->\n',
    keywords: ['pdf', 'print', 'break', '페이지나누기', '쪽나누기', '改ページ', '分页'],
  },
  {
    command: '/import',
    label: 'Import File (@import)',
    category: 'SuperMark',
    detail: '@import "path" — embed Markdown, code, CSV, diagram, or image',
    insert: '@import ""',
    cursorOffset: 9,
    keywords: ['include', 'embed', 'file', '임포트', '불러오기', '삽입'],
  },
  {
    command: '/hr',
    label: 'Horizontal Rule',
    category: 'Block',
    detail: '--- Divider line',
    insert: '---\n',
    keywords: ['divider', 'separator', 'line', '구분선', '가로선', '区切り線', '分隔线'],
  },
  {
    command: '/footnote',
    label: 'Footnote Reference',
    category: 'Block',
    detail: '[^1] Footnote definition',
    insert: '[^1]\n\n[^1]: Note text',
    selectionOffset: [12, 21],
    keywords: ['reference', 'citation', '각주', '脚注', '脚注'],
  },
];

const SUPPRESSED_NODE_NAMES = new Set([
  'FencedCode',
  'CodeBlock',
  'CodeText',
  'InlineCode',
  'CodeMark',
  'Link',
  'Image',
  'URL',
]);

export function isSuppressedSlashContext(state: EditorState, pos: number): boolean {
  let node: ReturnType<ReturnType<typeof syntaxTree>['resolveInner']> | null = syntaxTree(state).resolveInner(pos, -1);
  while (node !== null) {
    if (SUPPRESSED_NODE_NAMES.has(node.name)) {
      return true;
    }
    node = node.parent;
  }
  return false;
}

export function resolveSlashCommandInsert(item: SlashCommandItem): string {
  return typeof item.insert === 'function' ? item.insert() : item.insert;
}

export function applySlashCommandItem(
  view: EditorView,
  item: SlashCommandItem,
  from: number,
  to: number,
  completion?: Completion,
): void {
  const text = resolveSlashCommandInsert(item);
  const selection = item.selectionOffset !== undefined
    ? EditorSelection.range(from + item.selectionOffset[0], from + item.selectionOffset[1])
    : EditorSelection.cursor(from + (item.cursorOffset ?? text.length));

  view.dispatch({
    changes: { from, to, insert: text },
    selection,
    annotations: completion === undefined ? undefined : pickedCompletion.of(completion),
  });
}

export function filterSlashCommands(rawToken: string): SlashCommandItem[] {
  const query = rawToken.replace(/^\//, '').toLowerCase();
  if (query.length === 0) {
    return SLASH_COMMANDS;
  }
  return SLASH_COMMANDS.filter(item => {
    const cmd = item.command.slice(1).toLowerCase();
    const localizedLabel = t(item.label).toLowerCase();
    if (
      cmd.includes(query)
      || item.label.toLowerCase().includes(query)
      || localizedLabel.includes(query)
      || item.category.toLowerCase().includes(query)
      || t(item.category).toLowerCase().includes(query)
    ) {
      return true;
    }
    return (item.keywords ?? []).some(kw => kw.toLowerCase().includes(query));
  });
}

export const slashCommandCompletion = {
  autocomplete: (context: CompletionContext): CompletionResult | null => {
    const match = context.matchBefore(/(?:^|\s)\/[\p{L}\p{N}_-]*$/u);
    if (match === null) {
      return null;
    }

    const slashFrom = match.text.startsWith('/') ? match.from : match.from + 1;
    const rawToken = context.state.sliceDoc(slashFrom, context.pos);
    if (!rawToken.startsWith('/')) {
      return null;
    }

    if (isSuppressedSlashContext(context.state, slashFrom)) {
      return null;
    }

    const items = filterSlashCommands(rawToken);
    if (items.length === 0) {
      return null;
    }

    return {
      from: slashFrom,
      to: context.pos,
      filter: false,
      validFor: /^\/[\p{L}\p{N}_-]*$/u,
      options: items.map(item => {
        const option: Completion = {
          label: item.command,
          displayLabel: `${item.command}  —  ${t(item.label)}`,
          detail: t(item.detail),
          type: 'keyword',
          apply: (view, completion, from, to) => applySlashCommandItem(view, item, from, to, completion),
        };
        return option;
      }),
    };
  },
};
