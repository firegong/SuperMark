import { describe, expect, test } from '@jest/globals';
import { resolveThreeWayMerge, threeWayMerge } from '../src/modules/diff/threeWayMerge';
import { createExternalChangeModal } from '../src/chrome/externalChangeModal';

describe('Three-way merge and external change modal (M5.1)', () => {
  test('auto-merges non-overlapping edits from editor and disk cleanly', () => {
    const base = ['line 1', 'line 2', 'line 3', 'line 4', 'line 5'].join('\n');
    const mine = ['line 1 (mine)', 'line 2', 'line 3', 'line 4', 'line 5'].join('\n');
    const disk = ['line 1', 'line 2', 'line 3', 'line 4', 'line 5 (disk)'].join('\n');

    const result = threeWayMerge(base, mine, disk);
    expect(result.conflictCount).toBe(0);
    expect(result.hasDiskChanges).toBe(true);
    expect(resolveThreeWayMerge(result)).toBe([
      'line 1 (mine)',
      'line 2',
      'line 3',
      'line 4',
      'line 5 (disk)',
    ].join('\n'));
  });

  test('detects overlapping edits as conflict chunks with selectable resolution', async () => {
    const base = ['alpha', 'beta', 'gamma'].join('\n');
    const mine = ['alpha', 'beta-mine', 'gamma'].join('\n');
    const disk = ['alpha', 'beta-disk', 'gamma'].join('\n');

    const result = threeWayMerge(base, mine, disk);
    expect(result.conflictCount).toBe(1);
    const conflict = result.chunks.find(c => c.kind === 'conflict');
    expect(conflict).toBeDefined();

    const modal = createExternalChangeModal({
      filePath: '/docs/note.md',
      baseText: base,
      mineText: mine,
      diskText: disk,
    }, () => {});
    document.body.appendChild(modal.element);

    const bothBtn = Array.from(modal.element.querySelectorAll<HTMLButtonElement>('.markedit-merge-choice-btn'))
      .find(btn => btn.textContent === 'Keep Both');
    bothBtn?.click();

    const applyBtn = modal.element.querySelector<HTMLButtonElement>('.markedit-chrome-action-button');
    applyBtn?.click();

    const action = await modal.promise;
    expect(action).toEqual({
      type: 'apply-merge',
      text: ['alpha', 'beta-mine', 'beta-disk', 'gamma'].join('\n'),
    });
  });
});
