import { describe, expect, test, beforeEach, jest } from '@jest/globals';
import {
  buildTocPreview,
  createDefaultCompileConfig,
  getEffectiveSectionLayout,
  resolveSectionType,
} from '../src/chrome/compileEngine';
import {
  buildCompileFolderTree,
  hasCompileSubfolders,
  selectOnlyCompileFolder,
  setAllCompileItemsIncluded,
  setCompileFolderIncluded,
  setCompileGroupIncluded,
} from '../src/chrome/compileTree';
import { createCompileModal } from '../src/chrome/compileModal';

interface TestWindow {
  __TAURI_INTERNALS__?: {
    invoke?: jest.Mock<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>>;
  };
}

const BILINGUAL_FILES = [
  'KR/00_preface.md',
  'KR/01_overview.md',
  'KR/19_appendix.md',
  'EN/00_preface.md',
  'EN/01_overview.md',
  'cover/source/SOURCES.md',
  'REFERENCE-FORMAT.md',
];

describe('compileTree', () => {
  test('builds nested tree across frontMatter, body, and backMatter with tri-state counts', () => {
    const config = createDefaultCompileConfig('LIN Book', BILINGUAL_FILES);
    const profile = config.profiles[0];
    expect(hasCompileSubfolders(profile)).toBe(true);

    const root = buildCompileFolderTree(profile);
    expect(root.totalCount).toBe(7);
    expect(root.includedCount).toBe(7);
    expect(root.state).toBe('all');
    expect(root.folders.map(f => f.path)).toEqual(['cover', 'EN', 'KR']);
    expect(root.files.map(f => f.path)).toEqual(['REFERENCE-FORMAT.md']);

    const kr = root.folders.find(f => f.path === 'KR');
    expect(kr?.totalCount).toBe(3);
    expect(kr?.files.map(f => `${f.group}:${f.name}`)).toEqual([
      'frontMatter:00_preface.md',
      'body:01_overview.md',
      'backMatter:19_appendix.md',
    ]);

    const cover = root.folders.find(f => f.path === 'cover');
    expect(cover?.folders.map(f => f.path)).toEqual(['cover/source']);
    expect(cover?.totalCount).toBe(1);

    // Exclude one KR file -> partial state
    const krBody = profile.body.find(i => i.path === 'KR/01_overview.md');
    if (krBody !== undefined) {
      krBody.include = false;
    }
    const partialRoot = buildCompileFolderTree(profile);
    expect(partialRoot.folders.find(f => f.path === 'KR')?.state).toBe('partial');
    expect(partialRoot.folders.find(f => f.path === 'KR')?.includedCount).toBe(2);
    expect(partialRoot.state).toBe('partial');
  });

  test('bulk folder, only-folder, group, and global toggles update all matching groups', () => {
    const config = createDefaultCompileConfig('LIN Book', BILINGUAL_FILES);
    const profile = config.profiles[0];

    expect(setCompileFolderIncluded(profile, 'EN', false)).toBe(2);
    const afterEnOff = buildCompileFolderTree(profile);
    expect(afterEnOff.folders.find(f => f.path === 'EN')?.state).toBe('none');
    expect(afterEnOff.folders.find(f => f.path === 'KR')?.state).toBe('all');

    const onlyResult = selectOnlyCompileFolder(profile, 'KR');
    expect(onlyResult).toEqual({ included: 3, excluded: 4 });
    const afterOnlyKr = buildCompileFolderTree(profile);
    expect(afterOnlyKr.includedCount).toBe(3);
    expect(afterOnlyKr.folders.find(f => f.path === 'KR')?.state).toBe('all');
    expect(afterOnlyKr.folders.find(f => f.path === 'EN')?.state).toBe('none');
    expect(afterOnlyKr.folders.find(f => f.path === 'cover')?.state).toBe('none');
    expect(afterOnlyKr.files[0].item.include).toBe(false);

    setAllCompileItemsIncluded(profile, false);
    expect(buildCompileFolderTree(profile).state).toBe('none');

    setCompileGroupIncluded(profile, 'body', true);
    expect(profile.body.every(i => i.include)).toBe(true);
    expect(profile.frontMatter.every(i => !i.include)).toBe(true);
  });
});

describe('createCompileModal folder tree UI', () => {
  const win = window as unknown as TestWindow;

  beforeEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    delete win.__TAURI_INTERNALS__;
  });

  test('opens in folder tree mode when subfolders exist and supports tri-state + only-folder buttons', async () => {
    win.__TAURI_INTERNALS__ = {
      invoke: jest.fn<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>>(async cmd => {
        if (cmd === 'workspace_file_index') {
          return BILINGUAL_FILES.map(p => ({ relativePath: p }));
        }
        if (cmd === 'compile_config_load') {
          return { config: null };
        }
        if (cmd === 'compile_read_sources') {
          const files: Record<string, string> = {};
          for (const p of BILINGUAL_FILES) {
            files[p] = `# Title\n\nContent for ${p}`;
          }
          return { files, missing: [] };
        }
        return null;
      }),
    };

    const modal = createCompileModal({ onClose: () => undefined, initialFolderPath: '/books/LIN' });
    document.body.appendChild(modal.element);
    await new Promise(resolve => setTimeout(resolve, 40));

    // Defaults to Folder Tree mode when subfolders exist
    const treeBtn = modal.element.querySelector<HTMLButtonElement>('.markedit-compile-view-btn[data-view="tree"]');
    expect(treeBtn?.classList.contains('is-active')).toBe(true);

    const krRow = modal.element.querySelector<HTMLElement>('.markedit-compile-folder-row[data-folder-path="KR"]');
    const enRow = modal.element.querySelector<HTMLElement>('.markedit-compile-folder-row[data-folder-path="EN"]');
    expect(krRow).not.toBeNull();
    expect(enRow).not.toBeNull();

    // Uncheck one KR file -> KR folder checkbox becomes indeterminate
    const krFileCb = modal.element.querySelector<HTMLInputElement>(
      '.markedit-compile-binder-row[data-item-path="KR/01_overview.md"] input[type="checkbox"]',
    );
    expect(krFileCb?.checked).toBe(true);
    if (krFileCb !== null) {
      krFileCb.checked = false;
      krFileCb.dispatchEvent(new Event('change'));
    }
    const krFolderCbAfter = modal.element.querySelector<HTMLInputElement>(
      '.markedit-compile-folder-row[data-folder-path="KR"] .markedit-compile-folder-check',
    );
    expect(krFolderCbAfter?.indeterminate).toBe(true);
    expect(krFolderCbAfter?.checked).toBe(false);

    // Click "이 폴더만" on KR -> selects all KR files and unchecks EN + root
    const krOnlyBtn = modal.element.querySelector<HTMLButtonElement>(
      '.markedit-compile-folder-row[data-folder-path="KR"] .markedit-compile-only-btn',
    );
    krOnlyBtn?.click();

    const krCb = modal.element.querySelector<HTMLInputElement>(
      '.markedit-compile-folder-row[data-folder-path="KR"] .markedit-compile-folder-check',
    );
    const enCb = modal.element.querySelector<HTMLInputElement>(
      '.markedit-compile-folder-row[data-folder-path="EN"] .markedit-compile-folder-check',
    );
    const refCb = modal.element.querySelector<HTMLInputElement>(
      '.markedit-compile-binder-row[data-item-path="REFERENCE-FORMAT.md"] input[type="checkbox"]',
    );
    expect(krCb?.checked).toBe(true);
    expect(krCb?.indeterminate).toBe(false);
    expect(enCb?.checked).toBe(false);
    expect(refCb?.checked).toBe(false);

    // Switch to Binder view -> group headers show synced counts (KR: 1 front, 1 body, 1 back)
    modal.element.querySelector<HTMLButtonElement>('.markedit-compile-view-btn[data-view="binder"]')?.click();
    const groupTexts = Array.from(modal.element.querySelectorAll('.markedit-compile-group-head span'))
      .map(el => el.textContent);
    expect(groupTexts).toEqual(['Front Matter (1/2)', 'Body (1/4)', 'Back Matter (1/1)']);

    modal.close();
  });

  test('supports Colophon (판권지) inference, YAML compile_type, layout, TOC, and dropdown option', async () => {
    const config = createDefaultCompileConfig('Colophon Book', [
      '01_chapter.md',
      '판권지.md',
      'copyright.md',
      'colophon.md',
      'notes.md',
    ]);
    const profile = config.profiles[0];
    const allItems = [...profile.frontMatter, ...profile.body, ...profile.backMatter];

    expect(allItems.find(i => i.path === '판권지.md')?.sectionType).toBe('colophon');
    expect(allItems.find(i => i.path === 'copyright.md')?.sectionType).toBe('colophon');
    expect(allItems.find(i => i.path === 'colophon.md')?.sectionType).toBe('colophon');
    expect(allItems.find(i => i.path === '01_chapter.md')?.sectionType).toBe('chapter');

    const colophonLayout = getEffectiveSectionLayout(profile, 'colophon');
    expect(colophonLayout.newSpineFile).toBe(true);
    expect(colophonLayout.separatorBefore).toBe('page-break');
    expect(colophonLayout.numberingPattern).toBe('');

    const notesItem = allItems.find(i => i.path === 'notes.md');
    expect(notesItem).toBeDefined();
    if (notesItem !== undefined) {
      notesItem.sectionType = 'auto';
      expect(resolveSectionType(notesItem, 'body', { compile_type: 'colophon' })).toBe('colophon');
      notesItem.sectionType = 'colophon';
      expect(resolveSectionType(notesItem, 'body', {})).toBe('colophon');
    }

    const sourceMap = new Map<string, string>([
      ['01_chapter.md', '# 첫 장\n\n본문 내용'],
      ['판권지.md', '# 판권지\n\n발행일: 2027-01-01'],
      ['copyright.md', '# Copyright\n\nAll rights reserved.'],
      ['colophon.md', '# Colophon\n\nTypeset in Pretendard.'],
      ['notes.md', '# 출판 정보\n\n메모'],
    ]);
    const toc = buildTocPreview(profile, sourceMap);
    expect(toc.chapterCount).toBe(1);
    const colophonEntry = toc.entries.find(e => e.path === '판권지.md');
    expect(colophonEntry?.sectionType).toBe('colophon');
    expect(colophonEntry?.title).toBe('판권지');

    win.__TAURI_INTERNALS__ = {
      invoke: jest.fn<(cmd: string, args?: Record<string, unknown>) => Promise<unknown>>(async cmd => {
        if (cmd === 'workspace_file_index') {
          return [{ relativePath: '01_chapter.md' }, { relativePath: 'colophon.md' }];
        }
        if (cmd === 'compile_config_load') {
          return { config: null };
        }
        if (cmd === 'compile_read_sources') {
          return {
            files: {
              '01_chapter.md': '# Ch 1\n\nHello',
              'colophon.md': '# Colophon\n\nImprint',
            },
            missing: [],
          };
        }
        return null;
      }),
    };
    const modal = createCompileModal({ onClose: () => undefined, initialFolderPath: '/books/Colophon' });
    document.body.appendChild(modal.element);
    await new Promise(resolve => setTimeout(resolve, 40));

    const selectEl = modal.element.querySelector<HTMLSelectElement>('.markedit-compile-type-select');
    const optionValues = Array.from(selectEl?.options ?? []).map(o => `${o.value}:${o.textContent}`);
    expect(optionValues).toContain('colophon:Colophon');

    modal.close();
  });
});
