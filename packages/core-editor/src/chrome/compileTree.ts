import {
  normalizeRelPosix,
  type CompileGroup,
  type CompileItem,
  type CompileProfile,
} from './compileEngine';

export type CompileSelectionState = 'all' | 'none' | 'partial';

export interface CompileFileLeaf {
  kind: 'file';
  name: string;
  path: string;
  item: CompileItem;
  group: CompileGroup;
  index: number;
}

export interface CompileFolderNode {
  kind: 'folder';
  name: string;
  path: string;
  folders: CompileFolderNode[];
  files: CompileFileLeaf[];
  totalCount: number;
  includedCount: number;
  state: CompileSelectionState;
}

const COMPILE_GROUPS: readonly CompileGroup[] = ['frontMatter', 'body', 'backMatter'];

function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

function isItemInFolder(rawPath: string, folderPath: string): boolean {
  const normFolder = normalizeRelPosix(folderPath);
  if (normFolder.length === 0) {
    return true;
  }
  const normPath = normalizeRelPosix(rawPath);
  return normPath === normFolder || normPath.startsWith(`${normFolder}/`);
}

function computeSelectionState(included: number, total: number): CompileSelectionState {
  if (total === 0 || included === 0) {
    return 'none';
  }
  if (included === total) {
    return 'all';
  }
  return 'partial';
}

function finalizeNode(node: CompileFolderNode): void {
  node.folders.sort((a, b) => naturalCompare(a.name, b.name));
  node.files.sort((a, b) => naturalCompare(a.name, b.name));

  let total = node.files.length;
  let included = node.files.filter(f => f.item.include).length;
  for (const child of node.folders) {
    finalizeNode(child);
    total += child.totalCount;
    included += child.includedCount;
  }
  node.totalCount = total;
  node.includedCount = included;
  node.state = computeSelectionState(included, total);
}

/** Returns true if any manuscript item across all compile groups lives inside a subfolder. */
export function hasCompileSubfolders(profile: CompileProfile): boolean {
  for (const group of COMPILE_GROUPS) {
    for (const item of profile[group]) {
      if (normalizeRelPosix(item.path).includes('/')) {
        return true;
      }
    }
  }
  return false;
}

/** Builds a nested folder tree spanning frontMatter, body, and backMatter items. */
export function buildCompileFolderTree(profile: CompileProfile): CompileFolderNode {
  const root: CompileFolderNode = {
    kind: 'folder',
    name: '',
    path: '',
    folders: [],
    files: [],
    totalCount: 0,
    includedCount: 0,
    state: 'none',
  };
  const nodeByPath = new Map<string, CompileFolderNode>([['', root]]);

  const ensureFolder = (folderPath: string): CompileFolderNode => {
    const existing = nodeByPath.get(folderPath);
    if (existing !== undefined) {
      return existing;
    }
    const parts = folderPath.split('/');
    let currentPath = '';
    let parent = root;
    for (const segment of parts) {
      currentPath = currentPath.length > 0 ? `${currentPath}/${segment}` : segment;
      let next = nodeByPath.get(currentPath);
      if (next === undefined) {
        next = {
          kind: 'folder',
          name: segment,
          path: currentPath,
          folders: [],
          files: [],
          totalCount: 0,
          includedCount: 0,
          state: 'none',
        };
        nodeByPath.set(currentPath, next);
        parent.folders.push(next);
      }
      parent = next;
    }
    return parent;
  };

  for (const group of COMPILE_GROUPS) {
    const items = profile[group];
    items.forEach((item, index) => {
      const normPath = normalizeRelPosix(item.path);
      const slashIdx = normPath.lastIndexOf('/');
      const dirPath = slashIdx >= 0 ? normPath.slice(0, slashIdx) : '';
      const fileName = slashIdx >= 0 ? normPath.slice(slashIdx + 1) : normPath;
      const parent = ensureFolder(dirPath);
      parent.files.push({
        kind: 'file',
        name: fileName,
        path: normPath,
        item,
        group,
        index,
      });
    });
  }

  finalizeNode(root);
  return root;
}

/** Collects all descendant folder paths under the given node. */
export function collectFolderPaths(root: CompileFolderNode): string[] {
  const paths: string[] = [];
  const walk = (node: CompileFolderNode): void => {
    for (const child of node.folders) {
      paths.push(child.path);
      walk(child);
    }
  };
  walk(root);
  return paths;
}

/** Sets include on every compile item inside folderPath across all groups. */
export function setCompileFolderIncluded(
  profile: CompileProfile,
  folderPath: string,
  include: boolean,
): number {
  let matched = 0;
  for (const group of COMPILE_GROUPS) {
    for (const item of profile[group]) {
      if (isItemInFolder(item.path, folderPath)) {
        item.include = include;
        matched += 1;
      }
    }
  }
  return matched;
}

/** Includes only items inside folderPath and excludes every other item across all groups. */
export function selectOnlyCompileFolder(
  profile: CompileProfile,
  folderPath: string,
): { included: number; excluded: number } {
  let included = 0;
  let excluded = 0;
  for (const group of COMPILE_GROUPS) {
    for (const item of profile[group]) {
      if (isItemInFolder(item.path, folderPath)) {
        item.include = true;
        included += 1;
      } else {
        item.include = false;
        excluded += 1;
      }
    }
  }
  return { included, excluded };
}

/** Sets include on every item across all compile groups. */
export function setAllCompileItemsIncluded(profile: CompileProfile, include: boolean): void {
  for (const group of COMPILE_GROUPS) {
    for (const item of profile[group]) {
      item.include = include;
    }
  }
}

/** Sets include on every item in a single compile group. */
export function setCompileGroupIncluded(
  profile: CompileProfile,
  group: CompileGroup,
  include: boolean,
): void {
  for (const item of profile[group]) {
    item.include = include;
  }
}
