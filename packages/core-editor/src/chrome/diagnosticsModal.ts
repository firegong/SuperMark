import { createElement } from './utils';
import { t, tf } from './i18n';

interface InvokeFn {
  (cmd: string, args?: Record<string, unknown>): Promise<unknown>;
}

interface DiagnosticIssue {
  sourcePath: string;
  relativePath: string;
  line: number;
  target: string;
  excerpt: string;
}

interface OrphanAsset {
  path: string;
  relativePath: string;
  sizeBytes: number;
}

interface WorkspaceDiagnostics {
  brokenLinks: DiagnosticIssue[];
  missingImages: DiagnosticIssue[];
  orphanAssets: OrphanAsset[];
}

function invoke(): InvokeFn | undefined {
  return (window as unknown as { __TAURI_INTERNALS__?: { invoke?: InvokeFn } }).__TAURI_INTERNALS__?.invoke;
}

function currentFolderPath(): string | null {
  return (window as unknown as { __markeditCurrentFolderPath?: string | null }).__markeditCurrentFolderPath ?? null;
}

async function openIssueAtLine(path: string, line: number): Promise<void> {
  const inv = invoke();
  if (inv === undefined) {
    return;
  }
  await inv('open_document', { path });
  setTimeout(() => {
    const sel = (window as unknown as {
      webModules?: { selection?: { gotoLine: (a: { lineNumber: number }) => void } };
    }).webModules?.selection;
    sel?.gotoLine({ lineNumber: line });
  }, 180);
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface DiagnosticsModalController {
  readonly element: HTMLElement;
  close(): void;
  focus(): void;
}

export function createDiagnosticsModal(onClose: () => void): DiagnosticsModalController {
  const backdrop = createElement('div', 'markedit-chrome-modal-backdrop markedit-diag-backdrop');
  const dialog = createElement('div', 'markedit-chrome-panel markedit-chrome-modal-dialog markedit-diag-dialog', backdrop);
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-label', t('Workspace Link & Asset Check'));

  const header = createElement('div', 'markedit-chrome-modal-header', dialog);
  createElement('h2', 'markedit-chrome-modal-title', header, t('Workspace Link & Asset Check'));

  const closeBtn = createElement('button', 'markedit-chrome-close-button', header, '✕') as HTMLButtonElement;
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', t('Close'));

  const summary = createElement('div', 'markedit-diag-summary', dialog, t('Scanning workspace…'));
  const body = createElement('div', 'markedit-diag-body', dialog);

  const close = () => {
    backdrop.remove();
    onClose();
  };

  closeBtn.addEventListener('click', close);
  backdrop.addEventListener('mousedown', event => {
    if (event.target === backdrop) {
      close();
    }
  });

  const renderDiagnostics = (data: WorkspaceDiagnostics) => {
    body.innerHTML = '';
    const totalIssues = data.brokenLinks.length + data.missingImages.length + data.orphanAssets.length;
    summary.textContent = totalIssues === 0
      ? t('No broken links, missing images, or unreferenced assets found.')
      : tf('{broken} broken links · {missing} missing images · {orphans} orphan assets', {
        broken: data.brokenLinks.length,
        missing: data.missingImages.length,
        orphans: data.orphanAssets.length,
      });

    const renderIssueList = (title: string, items: DiagnosticIssue[]) => {
      const section = createElement('div', 'markedit-diag-section', body);
      createElement('div', 'markedit-diag-section-title', section, tf('{title} ({count})', { title, count: items.length }));
      if (items.length === 0) {
        createElement('div', 'markedit-diag-empty', section, t('None.'));
        return;
      }
      const list = createElement('div', 'markedit-diag-list', section);
      for (const issue of items) {
        const row = createElement('button', 'markedit-diag-row', list) as HTMLButtonElement;
        row.type = 'button';
        createElement('span', 'markedit-diag-target', row, issue.target);
        createElement('span', 'markedit-diag-loc', row, `${issue.relativePath}:${issue.line}`);
        row.addEventListener('click', () => {
          close();
          void openIssueAtLine(issue.sourcePath, issue.line);
        });
      }
    };

    renderIssueList(t('Broken Links'), data.brokenLinks);
    renderIssueList(t('Missing Images'), data.missingImages);

    const orphanSection = createElement('div', 'markedit-diag-section', body);
    const orphanHeader = createElement('div', 'markedit-diag-section-head', orphanSection);
    createElement('span', 'markedit-diag-section-title', orphanHeader, tf('Unreferenced Assets ({count})', { count: data.orphanAssets.length }));

    if (data.orphanAssets.length === 0) {
      createElement('div', 'markedit-diag-empty', orphanSection, t('None.'));
      return;
    }

    const selected = new Set<string>(data.orphanAssets.map(a => a.path));
    const deleteBtn = createElement('button', 'markedit-chrome-button', orphanHeader, tf('Delete Selected ({count})', { count: selected.size })) as HTMLButtonElement;
    deleteBtn.type = 'button';

    const list = createElement('div', 'markedit-diag-list', orphanSection);
    for (const asset of data.orphanAssets) {
      const label = createElement('label', 'markedit-diag-orphan-row', list);
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = true;
      cb.addEventListener('change', () => {
        if (cb.checked) selected.add(asset.path);
        else selected.delete(asset.path);
        deleteBtn.textContent = tf('Delete Selected ({count})', { count: selected.size });
        deleteBtn.disabled = selected.size === 0;
      });
      label.appendChild(cb);
      createElement('span', 'markedit-diag-target', label, asset.relativePath);
      createElement('span', 'markedit-diag-loc', label, formatBytes(asset.sizeBytes));
    }

    deleteBtn.addEventListener('click', async () => {
      const inv = invoke();
      const folder = currentFolderPath();
      if (inv === undefined || folder === null || selected.size === 0) {
        return;
      }
      await inv('delete_orphan_assets', { folder, paths: Array.from(selected) });
      await runScan();
    });
  };

  const runScan = async () => {
    const inv = invoke();
    const folder = currentFolderPath();
    if (inv === undefined || folder === null) {
      summary.textContent = t('Open a workspace folder to inspect links and assets.');
      body.innerHTML = '';
      return;
    }
    try {
      const result = await inv('workspace_diagnostics', { folder }) as WorkspaceDiagnostics;
      renderDiagnostics(result);
    } catch (error) {
      summary.textContent = tf('Diagnostics failed: {error}', { error: String(error) });
    }
  };

  void runScan();

  return {
    element: backdrop,
    close,
    focus: () => closeBtn.focus(),
  };
}
