import { Completion, CompletionContext, CompletionResult, pickedCompletion } from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

export interface SlashCommandItem {
  command: string;
  label: string;
  category: string;
  detail: string;
  insert: string;
  /** Cursor offset from start of inserted text, when `selectionOffset` is omitted. */
  cursorOffset?: number;
  /** Range `[startOffset, endOffset]` to select inside inserted text. */
  selectionOffset?: [number, number];
  keywords?: string[];
}

export const SLASH_COMMANDS: SlashCommandItem[] = [
  { command: '/h1', label: 'Heading 1', category: 'Heading', detail: '# Large heading', insert: '# ', keywords: ['title', 'heading'] },
  { command: '/h2', label: 'Heading 2', category: 'Heading', detail: '## Section heading', insert: '## ', keywords: ['section', 'heading'] },
  { command: '/h3', label: 'Heading 3', category: 'Heading', detail: '### Subsection heading', insert: '### ', keywords: ['heading'] },
  { command: '/h4', label: 'Heading 4', category: 'Heading', detail: '#### Minor heading', insert: '#### ', keywords: ['heading'] },
  { command: '/h5', label: 'Heading 5', category: 'Heading', detail: '##### Small heading', insert: '##### ', keywords: ['heading'] },
  { command: '/h6', label: 'Heading 6', category: 'Heading', detail: '###### Tiny heading', insert: '###### ', keywords: ['heading'] },
  { command: '/todo', label: 'Task List Item', category: 'List', detail: '- [ ] Checkbox item', insert: '- [ ] ', keywords: ['task', 'checkbox', 'check'] },
  { command: '/bullet', label: 'Bullet List', category: 'List', detail: '- Unordered item', insert: '- ', keywords: ['list', 'ul'] },
  { command: '/num', label: 'Numbered List', category: 'List', detail: '1. Ordered item', insert: '1. ', keywords: ['ordered', 'list', 'ol'] },
  { command: '/quote', label: 'Blockquote', category: 'Block', detail: '> Quoted paragraph', insert: '> ', keywords: ['blockquote'] },
  {
    command: '/note',
    label: 'Note Callout',
    category: 'Callout',
    detail: '> [!NOTE] Admonition',
    insert: '> [!NOTE]\n> ',
    keywords: ['callout', 'admonition'],
  },
  {
    command: '/tip',
    label: 'Tip Callout',
    category: 'Callout',
    detail: '> [!TIP] Helpful advice',
    insert: '> [!TIP]\n> ',
    keywords: ['callout', 'admonition'],
  },
  {
    command: '/warning',
    label: 'Warning Callout',
    category: 'Callout',
    detail: '> [!WARNING] Caution alert',
    insert: '> [!WARNING]\n> ',
    keywords: ['callout', 'admonition'],
  },
  {
    command: '/caution',
    label: 'Caution Callout',
    category: 'Callout',
    detail: '> [!CAUTION] Risk alert',
    insert: '> [!CAUTION]\n> ',
    keywords: ['callout', 'danger', 'admonition'],
  },
  {
    command: '/important',
    label: 'Important Callout',
    category: 'Callout',
    detail: '> [!IMPORTANT] Key note',
    insert: '> [!IMPORTANT]\n> ',
    keywords: ['callout', 'admonition'],
  },
  {
    command: '/code',
    label: 'Code Block',
    category: 'Block',
    detail: 'Fenced code block',
    insert: '```text\n\n```',
    selectionOffset: [3, 7],
    keywords: ['fence', 'snippet'],
  },
  {
    command: '/math',
    label: 'Math Block',
    category: 'Block',
    detail: '$$ LaTeX display math $$',
    insert: '$$\n\n$$',
    cursorOffset: 3,
    keywords: ['latex', 'formula', 'equation'],
  },
  {
    command: '/table',
    label: 'Table (3x3)',
    category: 'Block',
    detail: 'Markdown pipe table',
    insert: '| Column 1 | Column 2 | Column 3 |\n| :--- | :--- | :--- |\n| Cell 1 | Cell 2 | Cell 3 |\n| Cell 4 | Cell 5 | Cell 6 |',
    selectionOffset: [2, 10],
    keywords: ['grid', 'columns'],
  },
  {
    command: '/mermaid',
    label: 'Mermaid Diagram',
    category: 'Diagram',
    detail: 'Flowchart / Sequence / Gantt',
    insert: '```mermaid\nflowchart LR\n  A[Start] --> B[End]\n```',
    cursorOffset: 11,
    keywords: ['diagram', 'chart', 'flowchart'],
  },
  {
    command: '/plantuml',
    label: 'PlantUML Diagram',
    category: 'Diagram',
    detail: '@startuml ... @enduml',
    insert: '```plantuml\n@startuml\nAlice -> Bob: Hello\n@enduml\n```',
    cursorOffset: 22,
    keywords: ['diagram', 'uml', 'sequence'],
  },
  {
    command: '/d2',
    label: 'D2 Diagram',
    category: 'Diagram',
    detail: 'Declarative architecture diagram',
    insert: '```d2\nclient -> server: Request\n```',
    cursorOffset: 6,
    keywords: ['diagram', 'architecture'],
  },
  {
    command: '/graphviz',
    label: 'Graphviz DOT Diagram',
    category: 'Diagram',
    detail: 'Directed / undirected graph',
    insert: '```dot\ndigraph G {\n  A -> B;\n}\n```',
    cursorOffset: 20,
    keywords: ['dot', 'diagram', 'graph'],
  },
  {
    command: '/tabset',
    label: 'SuperMark TabSet',
    category: 'SuperMark',
    detail: ':::: {.tabset} tabbed container',
    insert: ':::: {.tabset}\n::: {title="Tab 1"}\nContent 1\n:::\n\n::: {title="Tab 2"}\nContent 2\n:::\n::::',
    selectionOffset: [27, 32],
    keywords: ['tabs', 'supermark'],
  },
  {
    command: '/caption',
    label: 'SuperMark Caption Block',
    category: 'SuperMark',
    detail: 'Figure / Table / Diagram caption',
    insert: 'Figure 1. Caption description',
    selectionOffset: [10, 29],
    keywords: ['figure', 'supermark', 'guideline'],
  },
  {
    command: '/pagebreak',
    label: 'Page Break',
    category: 'SuperMark',
    detail: 'PDF print page break comment',
    insert: '<!-- pagebreak -->\n',
    keywords: ['pdf', 'print', 'break'],
  },
  {
    command: '/import',
    label: 'Import File (@import)',
    category: 'SuperMark',
    detail: '@import "path" — embed Markdown, code, CSV, diagram, or image',
    insert: '@import ""',
    cursorOffset: 9,
    keywords: ['include', 'embed', 'file'],
  },
  {
    command: '/hr',
    label: 'Horizontal Rule',
    category: 'Block',
    detail: '--- Divider line',
    insert: '---\n',
    keywords: ['divider', 'separator', 'line'],
  },
  {
    command: '/footnote',
    label: 'Footnote Reference',
    category: 'Block',
    detail: '[^1] Footnote definition',
    insert: '[^1]\n\n[^1]: Note text',
    selectionOffset: [12, 21],
    keywords: ['reference', 'citation'],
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

export function applySlashCommandItem(
  view: EditorView,
  item: SlashCommandItem,
  from: number,
  to: number,
  completion?: Completion,
): void {
  const selection = item.selectionOffset !== undefined
    ? EditorSelection.range(from + item.selectionOffset[0], from + item.selectionOffset[1])
    : EditorSelection.cursor(from + (item.cursorOffset ?? item.insert.length));

  view.dispatch({
    changes: { from, to, insert: item.insert },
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
    if (cmd.includes(query) || item.label.toLowerCase().includes(query) || item.category.toLowerCase().includes(query)) {
      return true;
    }
    return (item.keywords ?? []).some(kw => kw.toLowerCase().includes(query));
  });
}

export const slashCommandCompletion = {
  autocomplete: (context: CompletionContext): CompletionResult | null => {
    const match = context.matchBefore(/(?:^|\s)\/[a-zA-Z0-9_-]*$/);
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
      validFor: /^\/[a-zA-Z0-9_-]*$/,
      options: items.map(item => {
        const option: Completion = {
          label: item.command,
          displayLabel: `${item.command}  —  ${item.label}`,
          detail: item.detail,
          type: 'keyword',
          apply: (view, completion, from, to) => applySlashCommandItem(view, item, from, to, completion),
        };
        return option;
      }),
    };
  },
};
