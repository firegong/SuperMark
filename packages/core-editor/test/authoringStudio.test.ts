/**
 * @jest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { CompletionContext } from '@codemirror/autocomplete';
import {
  analyzeWritingStyle,
  computeLineDiff,
  parseAuthoringMeta,
  saveAuthoringState,
  swapAlternateTextInDoc,
  updateYamlAuthoringMeta,
  createEmptyAuthoringState,
} from '../src/chrome/authoring/authoringStore';
import { createCorkboardModal } from '../src/chrome/authoring/corkboardModal';
import { glossaryCompletion } from '../src/chrome/authoring/glossaryCompletion';
import { captureSelectionAsAlternateTake, openWritingInspectorTab } from '../src/chrome/authoring/inspectorPanel';
import { analyzeManuscriptChapters, createManuscriptReportModal } from '../src/chrome/authoring/manuscriptReportModal';
import { readAloudHighlightExtension, toggleReadAloudBar } from '../src/chrome/authoring/readAloudBar';
import { computeRevisionChangedLines, refreshRevisionGutter, revisionModeExtension } from '../src/chrome/authoring/revisionModeExtension';
import { createRevisionModal } from '../src/chrome/authoring/revisionModal';
import { createScriveningsModal } from '../src/chrome/authoring/scriveningsModal';
import { createSnapshotsModal } from '../src/chrome/authoring/snapshotsModal';
import { setStyleCheckEnabled, styleCheckExtension } from '../src/chrome/authoring/styleCheckExtension';
import { createTargetsSprintModal } from '../src/chrome/authoring/targetsAndSprint';
import { applyCompileReplacements, buildCompileCss, markRevisionBlocksInHtml } from '../src/chrome/compileEngine';
import { closeReferencePane, openDualEditorPane } from '../src/chrome/referencePane';
import { setDocumentPath } from '../src/common/documentPath';

describe('Authoring Studio (Apple Swift exclusive)', () => {
  beforeEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    localStorage.clear();
    (globalThis as Record<string, unknown>).__ENABLE_MANUSCRIPT_COMPILE__ = true;
    setDocumentPath('/books/KR/01_intro.md');
    document.documentElement.dataset.uiLanguage = 'ko';
    (window as unknown as { __markeditCurrentFolderPath?: string }).__markeditCurrentFolderPath = '/books';
    delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });

  afterEach(() => {
    (globalThis as Record<string, unknown>).__ENABLE_MANUSCRIPT_COMPILE__ = false;
  });

  test('round-trips YAML authoring metadata while preserving existing keys and body', () => {
    const src = '---\ntitle: 시작하며\nauthor: firegong\n---\n\n# 시작하며\n\n본문 내용입니다.';
    const updated = updateYamlAuthoringMeta(src, {
      synopsis: '책의 전체 개요: 핵심 개념 소개',
      status: 'revise',
      label: 'blue',
      targetWords: 1500,
    });
    expect(updated).toContain('title: 시작하며');
    expect(updated).toContain('author: firegong');
    expect(updated).toContain('# 시작하며\n\n본문 내용입니다.');

    const parsed = parseAuthoringMeta(updated);
    expect(parsed).toEqual({
      synopsis: '책의 전체 개요: 핵심 개념 소개',
      status: 'revise',
      label: 'blue',
      targetWords: 1500,
    });
  });

  test('computeLineDiff accurately marks unchanged, deleted, and added lines', () => {
    const diff = computeLineDiff('a\nb\nc', 'a\nB\nc\nd');
    expect(diff.map(d => `${d.type}:${d.text}`)).toEqual([
      'same:a',
      'del:b',
      'add:B',
      'same:c',
      'add:d',
    ]);
  });

  test('analyzeWritingStyle detects long sentences, repetitions, and fillers while skipping code blocks', () => {
    const longSentence = '이것은 매우 길고 복잡한 문장으로 구성되어 있으며 독자가 한 번에 이해하기 어렵고 호흡이 지나치게 길어져서 여러 문장으로 나누어 작성하는 것이 가독성에 훨씬 도움이 되고 좋은 글을 완성할 수 있는 중요한 퇴고 포인트라고 볼 수 있습니다.';
    const text = [
      '---\ntitle: test\n---',
      '',
      longSentence,
      '',
      '프로토콜을 분석합니다. 프로토콜은 중요합니다. 프로토콜 설계를 마무리합니다.',
      '',
      'This is really simple.',
      '',
      '```ts',
      'const really = "should be ignored";',
      '```',
    ].join('\n');

    const issues = analyzeWritingStyle(text);
    expect(issues.some(i => i.kind === 'long-sentence')).toBe(true);
    expect(issues.some(i => i.kind === 'repetition')).toBe(true);
    expect(issues.some(i => i.kind === 'filler' && text.slice(i.from, i.to) === '매우')).toBe(true);
    expect(issues.some(i => i.kind === 'filler' && text.slice(i.from, i.to) === 'really')).toBe(true);
    expect(issues.some(i => text.slice(i.from, i.to) === 'should')).toBe(false);
    const codeStart = text.indexOf('```ts');
    expect(issues.some(i => i.from >= codeStart)).toBe(false);
  });

  test('applyCompileReplacements applies rules outside fenced code blocks', () => {
    const md = 'Hello... world -- ok\n\n```\nkeep... and -- unchanged\n```';
    const out = applyCompileReplacements(md, [
      { find: '...', replace: '…', enabled: true },
      { find: '--', replace: '—', enabled: true },
      { find: 'world', replace: 'book', enabled: false },
    ]);
    expect(out).toContain('Hello… world — ok');
    expect(out).toContain('keep... and -- unchanged');
  });

  test('Corkboard modal renders cards and switches to Outliner table', async () => {
    (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
      invoke: jest.fn<(cmd: string) => Promise<unknown>>(async cmd => {
        if (cmd === 'workspace_file_index') {
          return [{ path: '/books/KR/01_intro.md', relativePath: 'KR/01_intro.md', name: '01_intro.md' }];
        }
        if (cmd === 'compile_read_sources') {
          return {
            files: {
              'KR/01_intro.md': '---\nsynopsis: 소개 장\nstatus: draft\nlabel: green\ntarget_words: 500\n---\n# 소개\n\n안녕하세요',
            },
          };
        }
        return null;
      }),
    };

    const modal = createCorkboardModal({ onClose: () => undefined });
    document.body.appendChild(modal.element);
    await new Promise(resolve => setTimeout(resolve, 40));

    expect(modal.element.classList.contains('markedit-chrome-modal-backdrop')).toBe(true);
    expect(modal.element.classList.contains('sm-authoring-backdrop')).toBe(true);
    expect(modal.element.querySelector('[role="dialog"]')?.getAttribute('aria-modal')).toBe('true');
    const styleText = document.getElementById('supermark-authoring-styles')?.textContent ?? '';
    expect(styleText).toContain('pointer-events: auto');
    expect(styleText).toContain('overscroll-behavior: contain');

    expect(modal.element.querySelectorAll('.sm-corkboard-card').length).toBe(1);
    expect(modal.element.querySelector<HTMLTextAreaElement>('.sm-corkboard-synopsis')?.value).toBe('소개 장');

    modal.element.querySelector<HTMLButtonElement>('.sm-authoring-seg-btn[data-view="outliner"]')?.click();
    expect(modal.element.querySelector('.sm-outliner-table')).not.toBeNull();
    modal.close();
  });

  test('Snapshots modal captures a snapshot and renders diff against current editor', async () => {
    let docText = '첫 번째 줄\n두 번째 줄';
    (window as unknown as { webModules: unknown }).webModules = {
      core: {
        getEditorText: () => docText,
        replaceText: (next: string) => { docText = next; },
      },
    };
    const host = document.createElement('div');
    document.body.appendChild(host);
    const view = new EditorView({
      state: EditorState.create({ doc: docText }),
      parent: host,
    });
    (window as unknown as { editor: EditorView }).editor = view;

    const modal = createSnapshotsModal({ onClose: () => undefined });
    document.body.appendChild(modal.element);
    await new Promise(resolve => setTimeout(resolve, 30));

    const input = modal.element.querySelector<HTMLInputElement>('input[type="text"]');
    if (input !== null) {
      input.value = '초고 1';
    }
    const buttons = Array.from(modal.element.querySelectorAll('button'));
    buttons.find(b => b.textContent === '스냅샷 저장')?.click();
    await new Promise(resolve => setTimeout(resolve, 30));

    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '첫 번째 줄\n수정된 두 번째 줄' } });
    buttons.find(b => b.textContent === '통합 Diff')?.click();

    expect(modal.element.querySelectorAll('.sm-snapshot-item').length).toBe(1);
    expect(modal.element.querySelectorAll('.sm-diff-row.is-add').length).toBe(1);
    expect(modal.element.querySelectorAll('.sm-diff-row.is-del').length).toBe(1);

    modal.close();
    view.destroy();
  });

  test('Authoring Studio modals localize cleanly and exclude benchmarked product names', () => {
    document.documentElement.dataset.uiLanguage = 'en';
    const corkEn = createCorkboardModal({ onClose: () => undefined });
    const contEn = createScriveningsModal({ onClose: () => undefined });
    expect(corkEn.element.querySelector('.sm-authoring-title')?.textContent).toBe('Corkboard & Outliner');
    expect(contEn.element.querySelector('.sm-authoring-title')?.textContent).toBe('Continuous Folder View');
    expect(contEn.element.textContent.toLowerCase()).not.toContain('scriven');
    expect(corkEn.element.textContent.toLowerCase()).not.toContain('scriven');
    corkEn.close();
    contEn.close();

    document.documentElement.dataset.uiLanguage = 'ko';
    const corkKo = createCorkboardModal({ onClose: () => undefined });
    const contKo = createScriveningsModal({ onClose: () => undefined });
    expect(corkKo.element.querySelector('.sm-authoring-title')?.textContent).toBe('코르크보드 · 아웃라이너');
    expect(contKo.element.querySelector('.sm-authoring-title')?.textContent).toBe('폴더 연속 보기');
    expect(contKo.element.textContent.toLowerCase()).not.toContain('scriven');
    expect(corkKo.element.textContent.toLowerCase()).not.toContain('scriven');
    corkKo.close();
    contKo.close();
  });

  test('styleCheckExtension toggles CodeMirror style issue decorations', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const doc = '이 문장은 매우 단순합니다. This is really simple.';
    const view = new EditorView({
      state: EditorState.create({
        doc,
        extensions: [styleCheckExtension()],
      }),
      parent: host,
    });
    (window as unknown as { editor: EditorView }).editor = view;

    expect(view.dom.querySelectorAll('.cm-style-filler').length).toBe(0);
    setStyleCheckEnabled(true);
    expect(view.dom.querySelectorAll('.cm-style-filler').length).toBeGreaterThanOrEqual(2);
    setStyleCheckEnabled(false);
    expect(view.dom.querySelectorAll('.cm-style-filler').length).toBe(0);

    view.destroy();
  });

  test('glossaryCompletion suggests registered glossary entries with notes', async () => {
    const st = createEmptyAuthoringState();
    st.glossary = [
      { id: 't1', term: '슈퍼마크', note: '마크다운 집필 도구' },
      { id: 't2', term: 'SuperBook', note: '출판 컴파일러' },
    ];
    await saveAuthoringState('/books', st);

    const state = EditorState.create({ doc: '슈퍼' });
    const ctx = new CompletionContext(state, 2, false);
    const result = glossaryCompletion.autocomplete(ctx);
    expect(result).not.toBeNull();
    expect(result?.options[0]?.label).toBe('슈퍼마크');
    expect(result?.options[0]?.detail).toBe('마크다운 집필 도구');
  });

  test('analyzeManuscriptChapters computes chapter balance, dialogue ratio, and term heatmap', () => {
    const report = analyzeManuscriptChapters([
      { path: '/1.md', relPath: '1.md', folder: '(root)', title: '1장', text: '# 1장\n\n"안녕하세요" 철수가 말했다.\n\n' + '가나다 '.repeat(5) },
      { path: '/2.md', relPath: '2.md', folder: '(root)', title: '2장', text: '# 2장\n\n' + '가나다 '.repeat(40) },
      { path: '/3.md', relPath: '3.md', folder: '(root)', title: '3장', text: '# 3장\n\n' + '철수 '.repeat(140) },
    ], ['철수', '미등장인물']);

    expect(report.chapters[0].balance).toBe('short');
    expect(report.chapters[2].balance).toBe('long');
    expect(report.overallDialogueRatio).toBeGreaterThan(0);
    expect(report.terms[0].term).toBe('철수');
    expect(report.terms[0].totalCount).toBe(141);
    expect(report.terms[1].unused).toBe(true);
  });

  test('swapAlternateTextInDoc swaps paragraph takes and revision helpers mark changes', () => {
    const swapped = swapAlternateTextInDoc('서론\n초안 문장\n결론', '초안 문장', '개선된 문장');
    expect(swapped.replaced).toBe(true);
    expect(swapped.updated).toBe('서론\n개선된 문장\n결론');

    const changed = computeRevisionChangedLines('a\nb\nc', 'a\nB\nc\nd');
    expect(changed.has(2)).toBe(true);
    expect(changed.has(4)).toBe(true);
    expect(changed.has(1)).toBe(false);

    const marked = markRevisionBlocksInHtml('<p>a</p><p>B</p>', 'a\nb', 'a\nB', '#db2777');
    expect(marked).toContain('<p>a</p>');
    expect(marked).toContain('sm-rev-changed');
    expect(marked).toContain('#db2777');
  });

  test('Manuscript report and revision modals render with scroll-safe backdrops', () => {
    const reportModal = createManuscriptReportModal({ onClose: () => undefined });
    const revModal = createRevisionModal({ onClose: () => undefined });
    expect(reportModal.element.classList.contains('markedit-chrome-modal-backdrop')).toBe(true);
    expect(revModal.element.classList.contains('markedit-chrome-modal-backdrop')).toBe(true);
    expect(reportModal.element.querySelector('[role="dialog"]')?.getAttribute('aria-modal')).toBe('true');
    expect(revModal.element.querySelector('[role="dialog"]')?.getAttribute('aria-modal')).toBe('true');
    reportModal.close();
    revModal.close();
  });

  test('YAML metadata preserves CRLF line endings and removes cleared fields cleanly', () => {
    const crlf = '---\r\ntitle: 원고\r\nlabel: blue\r\nsynopsis: 기존\r\n---\r\n\r\n# 원고\r\n본문';
    const updated = updateYamlAuthoringMeta(crlf, { label: 'none', synopsis: '', status: 'final', targetWords: 800 });
    expect(updated).toContain('\r\n');
    expect(updated).not.toContain('label:');
    expect(updated).not.toContain('synopsis:');
    expect(updated).toContain('status: final');
    expect(updated).toContain('target_words: 800');
    expect(updated).toContain('# 원고\r\n본문');
  });

  test('Corkboard supports folder/status filters and drag-and-drop reorder persistence', async () => {
    const writes: Array<{ cmd: string; args: unknown }> = [];
    (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
      invoke: jest.fn<(cmd: string, args?: unknown) => Promise<unknown>>(async (cmd, args) => {
        writes.push({ cmd, args });
        if (cmd === 'workspace_file_index') {
          return [
            { path: '/books/KR/01.md', relativePath: 'KR/01.md', name: '01.md' },
            { path: '/books/KR/02.md', relativePath: 'KR/02.md', name: '02.md' },
            { path: '/books/EN/01.md', relativePath: 'EN/01.md', name: '01.md' },
          ];
        }
        if (cmd === 'compile_read_sources') {
          return {
            files: {
              'KR/01.md': '---\nstatus: draft\n---\n# KR 1',
              'KR/02.md': '---\nstatus: final\n---\n# KR 2',
              'EN/01.md': '---\nstatus: draft\n---\n# EN 1',
            },
          };
        }
        return { ok: true };
      }),
    };

    const modal = createCorkboardModal({ onClose: () => undefined });
    document.body.appendChild(modal.element);
    await new Promise(resolve => setTimeout(resolve, 40));

    expect(modal.element.querySelectorAll('.sm-corkboard-card').length).toBe(3);

    const folderSel = modal.element.querySelector<HTMLSelectElement>('select[aria-label="Folder filter"]');
    if (folderSel !== null) {
      folderSel.value = 'KR';
      folderSel.dispatchEvent(new Event('change'));
    }
    expect(modal.element.querySelectorAll('.sm-corkboard-card').length).toBe(2);

    const statusSel = modal.element.querySelector<HTMLSelectElement>('select[aria-label="Status filter"]');
    if (statusSel !== null) {
      statusSel.value = 'final';
      statusSel.dispatchEvent(new Event('change'));
    }
    expect(modal.element.querySelectorAll('.sm-corkboard-card').length).toBe(1);

    if (statusSel !== null) {
      statusSel.value = 'all';
      statusSel.dispatchEvent(new Event('change'));
    }
    const cards = modal.element.querySelectorAll<HTMLElement>('.sm-corkboard-card');
    cards[0].dispatchEvent(new Event('dragstart'));
    cards[1].dispatchEvent(new Event('dragover', { cancelable: true }));
    cards[1].dispatchEvent(new Event('drop', { cancelable: true }));
    await new Promise(resolve => setTimeout(resolve, 40));

    expect(writes.some(w => w.cmd === 'authoring_state_save')).toBe(true);
    const reordered = Array.from(modal.element.querySelectorAll<HTMLElement>('.sm-corkboard-card')).map(c => c.dataset.relPath);
    expect(reordered).toEqual(['KR/02.md', 'KR/01.md']);
    modal.close();
  });

  test('Continuous Folder View tracks dirty chapters, saves modifications, and highlights read search', async () => {
    const saved: Array<{ path: string; text: string }> = [];
    (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
      invoke: jest.fn<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>>(async (cmd, args) => {
        if (cmd === 'workspace_file_index') {
          return [
            { path: '/books/KR/01_intro.md', relativePath: 'KR/01_intro.md' },
            { path: '/books/KR/02_body.md', relativePath: 'KR/02_body.md' },
          ];
        }
        if (cmd === 'compile_read_sources') {
          return {
            files: {
              'KR/01_intro.md': '# 소개\n\n슈퍼마크 가이드입니다.',
              'KR/02_body.md': '# 본론\n\n상세 내용입니다.',
            },
          };
        }
        if (cmd === 'write_file_text') {
          saved.push({ path: String(args?.path), text: String(args?.text) });
          return { ok: true };
        }
        return null;
      }),
    };

    const modal = createScriveningsModal({ onClose: () => undefined });
    document.body.appendChild(modal.element);
    await new Promise(resolve => setTimeout(resolve, 50));

    const firstTa = modal.element.querySelector<HTMLTextAreaElement>('.sm-scrivenings-textarea');
    expect(firstTa).not.toBeNull();
    if (firstTa !== null) {
      firstTa.value = '# 소개\n\n수정된 슈퍼마크 문장';
      firstTa.dispatchEvent(new Event('input'));
    }
    const buttons = Array.from(modal.element.querySelectorAll('button'));
    buttons.find(b => b.textContent === '변경된 챕터 저장')?.click();
    await new Promise(resolve => setTimeout(resolve, 40));

    expect(saved.length).toBe(1);
    expect(saved[0].path).toBe('/books/KR/01_intro.md');
    expect(saved[0].text).toContain('수정된 슈퍼마크 문장');

    const search = modal.element.querySelector<HTMLInputElement>('input[type="search"]');
    if (search !== null) {
      search.value = '슈퍼마크';
      search.dispatchEvent(new Event('input'));
    }
    buttons.find(b => b.textContent === '연속 읽기')?.click();
    await new Promise(resolve => setTimeout(resolve, 60));

    expect(modal.element.querySelectorAll('.sm-scrivenings-highlight').length).toBeGreaterThanOrEqual(1);
    modal.close();
  });

  test('Dual-File Split Editor pairs KR/EN, sets is-dual-edit, and saves with Cmd+S', async () => {
    const saved: Array<{ path: string; text: string }> = [];
    setDocumentPath('/books/KR/01_intro.md');
    (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
      invoke: jest.fn<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>>(async (cmd, args) => {
        if (cmd === 'workspace_file_index') {
          return [
            { path: '/books/KR/01_intro.md', relativePath: 'KR/01_intro.md', name: '01_intro.md' },
            { path: '/books/EN/01_intro.md', relativePath: 'EN/01_intro.md', name: '01_intro.md' },
          ];
        }
        if (cmd === 'read_tab_file') {
          return { text: String(args?.path).includes('/EN/') ? '# Intro EN' : '# 소개 KR' };
        }
        if (cmd === 'write_file_text') {
          saved.push({ path: String(args?.path), text: String(args?.text) });
          return { ok: true };
        }
        return null;
      }),
    };

    const mainArea = document.createElement('div');
    mainArea.id = 'markedit-main-area';
    document.body.appendChild(mainArea);

    await openDualEditorPane();
    const refBody = document.querySelector<HTMLElement>('.markedit-reference-body');
    const ta = document.querySelector<HTMLTextAreaElement>('.markedit-dual-editor');
    expect(refBody?.classList.contains('is-dual-edit')).toBe(true);
    expect(ta?.value).toBe('# Intro EN');

    if (ta !== null) {
      ta.value = '# Intro EN Updated';
      ta.dispatchEvent(new Event('input'));
      ta.dispatchEvent(new KeyboardEvent('keydown', { key: 's', metaKey: true, bubbles: true, cancelable: true }));
    }
    await new Promise(resolve => setTimeout(resolve, 40));

    expect(saved).toEqual([{ path: '/books/EN/01_intro.md', text: '# Intro EN Updated' }]);
    closeReferencePane();
  });

  test('Writing Inspector manages all 4 tabs, PDF citations, Alternate Takes, and live language switch', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const view = new EditorView({
      state: EditorState.create({
        doc: '첫 문장입니다.\n둘째 문장입니다.',
        selection: { anchor: 0, head: 8 },
      }),
      parent: host,
    });
    (window as unknown as { editor: EditorView }).editor = view;
    (window as unknown as { webModules: unknown }).webModules = {
      core: {
        getEditorText: () => view.state.doc.toString(),
        replaceText: (next: string) => {
          view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: next } });
        },
      },
    };

    await captureSelectionAsAlternateTake();
    await new Promise(resolve => setTimeout(resolve, 30));

    const inspector = document.getElementById('markedit-writing-inspector');
    expect(inspector).not.toBeNull();
    const pills = inspector?.querySelectorAll('.sm-alt-pill') ?? [];
    expect(pills.length).toBeGreaterThanOrEqual(3);

    const ta = inspector?.querySelector<HTMLTextAreaElement>('.sm-inspector-textarea');
    if (ta !== null && ta !== undefined) {
      ta.value = '개선된 첫 문장입니다.';
      ta.dispatchEvent(new Event('blur'));
    }
    Array.from(inspector?.querySelectorAll('button') ?? []).find(b => b.textContent === '본문에 적용')?.click();
    expect(view.state.doc.toString()).toContain('개선된 첫 문장입니다.');

    window.dispatchEvent(new CustomEvent('markedit-pdf-citation', {
      detail: { citation: '> "Cited quote"\n> — *ref.pdf*, p.3' },
    }));
    await new Promise(resolve => setTimeout(resolve, 30));
    openWritingInspectorTab('project');
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(inspector?.querySelector<HTMLTextAreaElement>('.sm-inspector-textarea')?.value).toContain('Cited quote');

    document.documentElement.dataset.uiLanguage = 'en';
    window.dispatchEvent(new CustomEvent('markedit-language-changed', { detail: { language: 'en' } }));
    expect(inspector?.querySelector('.sm-inspector-head > span')?.textContent).toBe('Writing Inspector');
    inspector?.remove();
    view.destroy();
  });

  test('Read Aloud bar dispatches native speech bridge commands and highlights active range', async () => {
    const calls: Array<{ cmd: string; args?: Record<string, unknown> }> = [];
    (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
      invoke: jest.fn<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>>(async (cmd, args) => {
        calls.push({ cmd, args });
        return { ok: true };
      }),
    };

    const host = document.createElement('div');
    document.body.appendChild(host);
    const view = new EditorView({
      state: EditorState.create({
        doc: 'Hello world from SuperMark.',
        selection: { anchor: 0, head: 11 },
        extensions: [readAloudHighlightExtension()],
      }),
      parent: host,
    });
    (window as unknown as { editor: EditorView }).editor = view;

    const opened = toggleReadAloudBar();
    expect(opened).toBe(true);
    const bar = document.getElementById('markedit-read-aloud-bar');
    expect(bar).not.toBeNull();

    const scopeSel = bar?.querySelector<HTMLSelectElement>('[data-role="scope"]');
    if (scopeSel !== null && scopeSel !== undefined) {
      scopeSel.value = 'selection';
      scopeSel.dispatchEvent(new Event('change'));
    }
    bar?.querySelector<HTMLButtonElement>('[data-role="play-pause"]')?.click();
    await new Promise(resolve => setTimeout(resolve, 10));

    expect(calls.some(c => c.cmd === 'read_aloud_start' && c.args?.text === 'Hello world' && c.args.startOffset === 0)).toBe(true);

    window.dispatchEvent(new CustomEvent('markedit-read-aloud-event', {
      detail: { state: 'progress', from: 0, to: 5 },
    }));
    expect(view.dom.querySelectorAll('.cm-read-aloud-active').length).toBeGreaterThanOrEqual(1);

    window.dispatchEvent(new CustomEvent('markedit-read-aloud-event', {
      detail: { state: 'finished' },
    }));
    expect(view.dom.querySelectorAll('.cm-read-aloud-active').length).toBe(0);

    bar?.querySelector<HTMLButtonElement>('[data-role="play-pause"]')?.click();
    bar?.querySelector<HTMLButtonElement>('[data-role="stop"]')?.click();
    expect(calls.some(c => c.cmd === 'read_aloud_stop')).toBe(true);

    const closed = toggleReadAloudBar();
    expect(closed).toBe(false);
    view.destroy();
  });

  test('Revision Mode gutter displays colored change bar and clears when turned off', async () => {
    const st = createEmptyAuthoringState();
    st.revisionSets = [{
      id: 'rev-1',
      name: '1차 퇴고',
      color: '#db2777',
      createdAt: '2027-01-01T00:00:00.000Z',
      baselineByPath: { '/books/KR/01_intro.md': 'line one\nline two' },
    }];
    st.activeRevisionSetId = 'rev-1';
    await saveAuthoringState('/books', st);

    const host = document.createElement('div');
    document.body.appendChild(host);
    const view = new EditorView({
      state: EditorState.create({
        doc: 'line one\nline two revised',
        extensions: [revisionModeExtension()],
      }),
      parent: host,
    });
    (window as unknown as { editor: EditorView }).editor = view;
    refreshRevisionGutter();
    await new Promise(resolve => setTimeout(resolve, 20));

    const bars = Array.from(view.dom.querySelectorAll<HTMLElement>('.cm-revision-bar'))
      .filter(el => el.getAttribute('title') === '1차 퇴고');
    expect(bars.length).toBe(1);
    expect(bars[0].style.background).toContain('rgb(219, 39, 119)');

    st.activeRevisionSetId = null;
    await saveAuthoringState('/books', st);
    refreshRevisionGutter();
    const activeBarsAfter = Array.from(view.dom.querySelectorAll<HTMLElement>('.cm-revision-bar'))
      .filter(el => el.getAttribute('title') === '1차 퇴고');
    expect(activeBarsAfter.length).toBe(0);
    view.destroy();
  });

  test('Targets modal computes project quota and compile CSS emits chapter opening styles', async () => {
    const st = createEmptyAuthoringState();
    const future = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    st.projectTargetWords = 10000;
    st.deadlineIso = future;
    st.sprints = [{ date: '2027-01-01', minutes: 25, wordsAdded: 450 }];
    await saveAuthoringState('/books', st);

    const modal = createTargetsSprintModal({ onClose: () => undefined });
    document.body.appendChild(modal.element);
    await new Promise(resolve => setTimeout(resolve, 30));

    expect(modal.element.textContent).toContain('일일 권장');
    expect(modal.element.textContent).toContain('+450');
    modal.close();

    expect(buildCompileCss('novel', { chapterStyle: 'ornamental' })).toContain('✦');
    expect(buildCompileCss('novel', { chapterStyle: 'dropcap' })).toContain('::first-letter');
    expect(buildCompileCss('novel', { chapterStyle: 'centered' })).toContain('text-align: center');
    expect(buildCompileCss('novel')).toContain('.sm-rev-changed');
  });

  test('Manuscript Report renders Balance, Term Heatmap, and Dialogue tabs with live data', async () => {
    const st = createEmptyAuthoringState();
    st.glossary = [{ id: 'g1', term: '알고리즘', note: '핵심 개념' }];
    await saveAuthoringState('/books', st);

    (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
      invoke: jest.fn<(cmd: string) => Promise<unknown>>(async cmd => {
        if (cmd === 'workspace_file_index') {
          return [
            { path: '/books/01.md', relativePath: '01.md' },
            { path: '/books/02.md', relativePath: '02.md' },
          ];
        }
        if (cmd === 'compile_read_sources') {
          return {
            files: {
              '01.md': '# 1장\n\n"알고리즘은 중요해"라고 말했다.\n\n짧은 문단.',
              '02.md': '# 2장\n\n알고리즘 설계와 구현을 다룬다. 알고리즘 분석.',
            },
          };
        }
        return null;
      }),
    };

    const modal = createManuscriptReportModal({ onClose: () => undefined });
    document.body.appendChild(modal.element);
    await new Promise(resolve => setTimeout(resolve, 50));

    expect(modal.element.querySelectorAll('.sm-report-bar-row').length).toBe(2);
    const tabs = Array.from(modal.element.querySelectorAll<HTMLButtonElement>('.sm-authoring-seg-btn'));
    tabs[1].click();
    expect(modal.element.querySelector('.sm-report-heatmap')).not.toBeNull();
    expect(modal.element.textContent).toContain('알고리즘');

    tabs[2].click();
    expect(modal.element.textContent).toContain('대화문 vs 서술문 비율');
    modal.close();
  });

  test('glossaryCompletion returns null for empty glossary', async () => {
    await saveAuthoringState('/books', createEmptyAuthoringState());
    const state = EditorState.create({ doc: '알' });
    const ctx = new CompletionContext(state, 1, false);
    expect(glossaryCompletion.autocomplete(ctx)).toBeNull();
  });
});
