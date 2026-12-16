import { createNewTab } from './documentTabs';
import { createButton, createElement, setupModalTitleBar } from './utils';

export interface DocumentTemplate {
  id: string;
  name: string;
  source: string;
  path?: string | null;
  content: string;
}

export interface TemplateVariables {
  title?: string;
  filename?: string;
  now?: Date;
}

const FALLBACK_TEMPLATES: DocumentTemplate[] = [
  {
    id: 'builtin:meeting-notes',
    name: 'Meeting Notes',
    source: 'Built-in',
    content: '---\ntitle: {{title}}\ndate: {{date}}\ntags: [meeting]\n---\n\n# {{title}}\n\n- **Date**: {{datetime}}\n- **Attendees**: \n\n## Agenda\n\n1. {{cursor}}\n\n## Action Items\n\n- [ ] \n',
  },
  {
    id: 'builtin:technical-spec',
    name: 'Technical Spec',
    source: 'Built-in',
    content: '---\ntitle: {{title}}\ndate: {{date}}\ntags: [spec, design]\n---\n\n# {{title}}\n\n> [!NOTE]\n> Summary of goals and scope.\n\n## 1. Context\n\n{{cursor}}\n\n## 2. Architecture\n\n```mermaid\nflowchart LR\n  Client --> Service\n```\n',
  },
  {
    id: 'builtin:daily-note',
    name: 'Daily Note',
    source: 'Built-in',
    content: '---\ntitle: {{date}} Daily Note\ndate: {{date}}\ntags: [daily]\n---\n\n# {{date}}\n\n## Top Priorities\n\n- [ ] {{cursor}}\n\n## Notes\n\n',
  },
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function slugFilename(title: string): string {
  const clean = title.trim().toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '');
  return `${clean.length > 0 ? clean : 'untitled'}.md`;
}

/** Expands `{{date}}`, `{{time}}`, `{{datetime}}`, `{{title}}`, `{{filename}}`, and `{{cursor}}`. */
export function expandTemplateVariables(
  rawContent: string,
  variables: TemplateVariables = {},
): { text: string; cursorOffset: number } {
  const now = variables.now ?? new Date();
  const dateStr = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  const timeStr = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  const dateTimeStr = `${dateStr} ${timeStr}`;
  const title = (variables.title ?? '').trim() || 'Untitled Note';
  const filename = (variables.filename ?? '').trim() || slugFilename(title);

  const replaced = rawContent
    .replace(/\{\{date\}\}/gi, dateStr)
    .replace(/\{\{time\}\}/gi, timeStr)
    .replace(/\{\{datetime\}\}/gi, dateTimeStr)
    .replace(/\{\{title\}\}/gi, title)
    .replace(/\{\{filename\}\}/gi, filename);

  const cursorToken = /\{\{cursor\}\}/i.exec(replaced);
  if (cursorToken === null) {
    return { text: replaced, cursorOffset: replaced.length };
  }

  const cursorOffset = cursorToken.index;
  const text = replaced.slice(0, cursorOffset) + replaced.slice(cursorOffset + cursorToken[0].length).replace(/\{\{cursor\}\}/gi, '');
  return { text, cursorOffset };
}

function invoke(): ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | undefined {
  return (window as unknown as { __TAURI_INTERNALS__?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> } }).__TAURI_INTERNALS__?.invoke;
}

export function createTemplateModal(onClose: () => void): {
  element: HTMLElement;
  focus(): void;
  close(): void;
} {
  const backdrop = createElement('div', 'markedit-chrome-backdrop markedit-template-backdrop');
  const dialog = createElement('div', 'markedit-chrome-panel markedit-template-modal', backdrop);
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');

  const close = () => {
    backdrop.remove();
    onClose();
  };

  const titleRow = createElement('div', 'markedit-template-header', dialog);
  const titleEl = createElement('div', 'markedit-template-title', titleRow, 'New Document from Template');
  setupModalTitleBar(titleRow, titleEl, close);

  const form = createElement('div', 'markedit-template-body', dialog);
  const nameRow = createElement('div', 'markedit-template-row', form);
  createElement('label', 'markedit-template-label', nameRow, 'Title');
  const titleInput = createElement('input', 'markedit-chrome-input markedit-template-title-input') as HTMLInputElement;
  titleInput.type = 'text';
  titleInput.value = 'Untitled Note';
  titleInput.placeholder = 'Enter note title…';
  nameRow.appendChild(titleInput);

  const listWrap = createElement('div', 'markedit-template-columns', form);
  const listEl = createElement('div', 'markedit-template-list', listWrap);
  const previewEl = createElement('pre', 'markedit-template-preview', listWrap);

  const footer = createElement('div', 'markedit-template-footer', dialog);
  const folderBtn = createButton('Open Templates Folder', () => {
    void invoke()?.('open_templates_folder');
  }, 'markedit-chrome-button');
  footer.appendChild(folderBtn);

  const actions = createElement('div', 'markedit-template-actions', footer);
  const cancelBtn = createButton('Cancel', close, 'markedit-chrome-button');
  const applyBtn = createButton('Create Document', () => applySelected(), 'markedit-chrome-button markedit-chrome-button-primary');
  actions.append(cancelBtn, applyBtn);

  let templates: DocumentTemplate[] = [...FALLBACK_TEMPLATES];
  let selectedId = templates[0].id;

  const selectedTemplate = (): DocumentTemplate => {
    return templates.find(t => t.id === selectedId) ?? templates[0];
  };

  const updatePreview = () => {
    const tpl = selectedTemplate();
    const expanded = expandTemplateVariables(tpl.content, { title: titleInput.value });
    previewEl.textContent = expanded.text;
  };

  const renderList = () => {
    listEl.innerHTML = '';
    for (const tpl of templates) {
      const btn = createElement('button', 'markedit-template-item', listEl) as HTMLButtonElement;
      btn.type = 'button';
      if (tpl.id === selectedId) {
        btn.classList.add('is-active');
      }
      createElement('span', 'markedit-template-item-name', btn, tpl.name);
      createElement('span', 'markedit-template-item-source', btn, tpl.source);
      btn.addEventListener('click', () => {
        selectedId = tpl.id;
        renderList();
        updatePreview();
      });
      btn.addEventListener('dblclick', () => {
        selectedId = tpl.id;
        applySelected();
      });
    }
    updatePreview();
  };

  const applySelected = () => {
    const tpl = selectedTemplate();
    const docTitle = titleInput.value.trim() || tpl.name;
    const expanded = expandTemplateVariables(tpl.content, { title: docTitle });
    createNewTab({
      content: expanded.text,
      title: docTitle,
      cursorOffset: expanded.cursorOffset,
      dirty: true,
    });
    close();
  };

  titleInput.addEventListener('input', updatePreview);
  titleInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      applySelected();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  });
  backdrop.addEventListener('mousedown', event => {
    if (event.target === backdrop) {
      close();
    }
  });

  renderList();

  const inv = invoke();
  if (inv !== undefined) {
    const ws = (window as unknown as { __markeditCurrentFolderPath?: string | null }).__markeditCurrentFolderPath ?? null;
    void (async () => {
      try {
        const result = await inv('list_templates', { workspaceFolder: ws });
        if (Array.isArray(result) && result.length > 0) {
          templates = result as DocumentTemplate[];
          if (!templates.some(t => t.id === selectedId)) {
            selectedId = templates[0].id;
          }
          renderList();
        }
      } catch {
        // Keep fallback built-in templates when offline or host call fails.
      }
    })();
  }

  return {
    element: backdrop,
    focus() {
      titleInput.focus();
      titleInput.select();
    },
    close,
  };
}
