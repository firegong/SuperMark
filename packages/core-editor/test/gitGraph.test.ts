import { describe, expect, test } from '@jest/globals';
import {
  computeGitGraphLayout,
  renderGraphCellSvg,
  synthesizeLinearGraphFromLog,
  type GitGraphCommit,
} from '../src/chrome/gitGraph';

function makeCommit(
  hash: string,
  parents: string[],
  overrides: Partial<GitGraphCommit> = {},
): GitGraphCommit {
  return {
    hash,
    shortHash: hash.slice(0, 7),
    parents,
    author: 'Tester',
    authorEmail: 'test@example.com',
    timestamp: 1_700_000_000,
    date: 'just now',
    subject: `Commit ${hash}`,
    body: '',
    refs: [],
    isHead: false,
    ...overrides,
  };
}

describe('gitGraph layout & SVG renderer', () => {
  test('handles empty commit list', () => {
    const layout = computeGitGraphLayout([]);
    expect(layout.rows).toEqual([]);
    expect(layout.maxLanes).toBe(0);
  });

  test('lays out linear history in a single lane with HEAD on lane 0', () => {
    const commits = [
      makeCommit('c3', ['c2'], { isHead: true }),
      makeCommit('c2', ['c1']),
      makeCommit('c1', []),
    ];
    const layout = computeGitGraphLayout(commits);
    expect(layout.maxLanes).toBe(1);
    expect(layout.rows.map((r) => r.col)).toEqual([0, 0, 0]);
    expect(layout.rows[0].isHead).toBe(true);
    expect(layout.rows[0].isMerge).toBe(false);
    expect(layout.rows[2].edges.some((e) => e.half === 'bottom')).toBe(false);
  });

  test('routes branch + 2-parent merge commit and compacts lanes afterwards', () => {
    const commits = [
      makeCommit('m1', ['c2', 'f1'], { isHead: true }),
      makeCommit('f1', ['c1']),
      makeCommit('c2', ['c1']),
      makeCommit('c1', []),
    ];
    const layout = computeGitGraphLayout(commits);
    expect(layout.maxLanes).toBe(2);
    expect(layout.rows[0].isMerge).toBe(true);
    expect(layout.rows[0].col).toBe(0);
    // Merge splits into two outgoing bottom edges (to col 0 and col 1).
    const mergeBottoms = layout.rows[0].edges.filter((e) => e.half === 'bottom');
    expect(mergeBottoms.length).toBe(2);
    // Feature branch commit sits on col 1 while main passes straight through col 0.
    expect(layout.rows[1].col).toBe(1);
    expect(layout.rows[1].edges.some((e) => e.half === 'full' && e.fromCol === 0)).toBe(true);
    // Root commit brings both lines back to lane 0 cleanly.
    expect(layout.rows[3].col).toBe(0);
    expect(layout.rows[3].edges.filter((e) => e.half === 'top').length).toBeGreaterThanOrEqual(1);
  });

  test('handles parallel branch tips in separate lanes', () => {
    const commits = [
      makeCommit('a2', ['base'], { isHead: true }),
      makeCommit('b2', ['base']),
      makeCommit('base', []),
    ];
    const layout = computeGitGraphLayout(commits);
    expect(layout.maxLanes).toBe(2);
    expect(layout.rows[0].col).toBe(0);
    expect(layout.rows[1].col).toBe(1);
    expect(layout.rows[2].col).toBe(0);
  });

  test('renderGraphCellSvg draws HEAD halo, merge hollow ring, and regular dot', () => {
    const commits = [
      makeCommit('m1', ['c2', 'f1'], { isHead: true }),
      makeCommit('f1', ['c1']),
      makeCommit('c2', ['c1']),
      makeCommit('c1', []),
    ];
    const layout = computeGitGraphLayout(commits);

    const headSvg = renderGraphCellSvg(layout.rows[0], layout.maxLanes, 32);
    expect(headSvg.tagName.toLowerCase()).toBe('svg');
    expect(headSvg.querySelector('.markedit-git-graph-head-halo')).not.toBeNull();
    expect(headSvg.querySelector('.markedit-git-graph-node.is-merge')).not.toBeNull();
    expect(headSvg.querySelectorAll('path').length).toBeGreaterThanOrEqual(1);

    const normalSvg = renderGraphCellSvg(layout.rows[1], layout.maxLanes, 32);
    expect(normalSvg.querySelector('.markedit-git-graph-head-halo')).toBeNull();
    expect(normalSvg.querySelector('.markedit-git-graph-node.is-merge')).toBeNull();
    expect(normalSvg.querySelector('.markedit-git-graph-node')).not.toBeNull();
  });

  test('synthesizeLinearGraphFromLog creates linked parent chain', () => {
    const res = synthesizeLinearGraphFromLog(
      [
        { hash: 'hhh2', shortHash: 'hhh2', author: 'A', date: '1m ago', subject: 'Second' },
        { hash: 'hhh1', shortHash: 'hhh1', author: 'A', date: '2m ago', subject: 'First' },
      ],
      'main',
    );
    expect(res.currentBranch).toBe('main');
    expect(res.headHash).toBe('hhh2');
    expect(res.commits[0].parents).toEqual(['hhh1']);
    expect(res.commits[0].isHead).toBe(true);
    expect(res.commits[0].refs[0]).toMatchObject({ name: 'main', kind: 'head', isCurrent: true });
    expect(res.commits[1].parents).toEqual([]);
  });
});
