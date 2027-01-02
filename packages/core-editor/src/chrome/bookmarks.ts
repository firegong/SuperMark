import { buildMarkdownPlainMap, normalizePlainText } from './previewFormatting';
import { t } from './i18n';

export type BookmarkTagMode = 'single' | 'multi';

export interface BookmarkTagPreset {
  id: string;
  label: string;
  icon: string;
  mode: BookmarkTagMode;
  color: string;
}

export interface BookmarkEntry {
  id: string;
  path: string;
  line: number;
  anchorText: string;
  tag: string;
  note?: string;
  updatedAt: string;
}

export interface BookmarkStoreFile {
  version: 1;
  tags?: BookmarkTagPreset[];
  bookmarks: BookmarkEntry[];
}

export interface UpsertBookmarkInput {
  path: string;
  line: number;
  anchorText: string;
  tag: string;
  note?: string;
  updatedAt?: string;
  id?: string;
}

export const PRESET_BOOKMARK_TAGS: BookmarkTagPreset[] = [
  { id: 'reading', label: '다음 읽을 곳', icon: '📍', mode: 'single', color: '#2563eb' },
  { id: 'revisit', label: '다시 보기', icon: '🔖', mode: 'multi', color: '#d97706' },
  { id: 'important', label: '중요', icon: '⭐', mode: 'multi', color: '#dc2626' },
  { id: 'todo', label: '확인 필요', icon: '❓', mode: 'multi', color: '#7c3aed' },
];

const LOCAL_STORAGE_KEY = 'supermark-local-bookmarks-v1';

const presetMap = new Map<string, BookmarkTagPreset>(
  PRESET_BOOKMARK_TAGS.map(preset => [preset.id, preset]),
);

const listeners = new Set<(entries: BookmarkEntry[]) => void>();
let cachedFolderPath: string | null = null;
let cachedEntries: BookmarkEntry[] = [];
let configuredTags: BookmarkTagPreset[] = PRESET_BOOKMARK_TAGS.slice();
let hasLoadedOnce = false;

function tauriInvoke(): ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | undefined {
  return (window as unknown as {
    __TAURI_INTERNALS__?: {
      invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
    };
  }).__TAURI_INTERNALS__?.invoke;
}

function normalizePosixSlashes(rawPath: string): string {
  return rawPath.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '');
}

function stripPrivatePrefix(normalizedPath: string): string {
  if (normalizedPath.startsWith('/private/var/')) {
    return normalizedPath.slice('/private'.length);
  }
  if (normalizedPath.startsWith('/private/tmp/')) {
    return normalizedPath.slice('/private'.length);
  }
  return normalizedPath;
}

export function areSameBookmarkPaths(a: string | null, b: string | null): boolean {
  if (a === null || b === null) {
    return false;
  }
  const trimmedA = a.trim();
  const trimmedB = b.trim();
  if (trimmedA === '' || trimmedB === '') {
    return false;
  }
  return stripPrivatePrefix(normalizePosixSlashes(trimmedA))
    === stripPrivatePrefix(normalizePosixSlashes(trimmedB));
}

function normalizeTagPresets(rawTags: unknown): BookmarkTagPreset[] {
  if (!Array.isArray(rawTags)) {
    return [];
  }
  const seen = new Set<string>();
  const result: BookmarkTagPreset[] = [];
  for (const item of rawTags) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim().replace(/^#+/, '') : '';
    if (id.length === 0 || seen.has(id)) {
      continue;
    }
    seen.add(id);
    const label = typeof rec.label === 'string' && rec.label.trim().length > 0 ? rec.label.trim() : id;
    const icon = typeof rec.icon === 'string' && rec.icon.trim().length > 0 ? rec.icon.trim() : '🏷️';
    const mode: BookmarkTagMode = rec.mode === 'single' ? 'single' : 'multi';
    const color = typeof rec.color === 'string' && rec.color.trim().length > 0 ? rec.color.trim() : '#0d9488';
    result.push({ id, label, icon, mode, color });
  }
  return result;
}

export function getLocalizedBookmarkPresetLabel(preset: BookmarkTagPreset): string {
  switch (preset.id) {
    case 'reading': return t('Next Read');
    case 'revisit': return t('Revisit');
    case 'important': return t('Important');
    case 'todo': return t('To Check');
    default: return preset.label;
  }
}

export function getConfiguredBookmarkTags(): BookmarkTagPreset[] {
  const base = configuredTags.length > 0 ? configuredTags : PRESET_BOOKMARK_TAGS;
  return base.map(item => presetMap.has(item.id) ? { ...item, label: getLocalizedBookmarkPresetLabel(item) } : item);
}

export function getBookmarkTagMeta(tag: string): BookmarkTagPreset {
  const cleaned = tag.trim();
  const activeTags = getConfiguredBookmarkTags();
  const configured = activeTags.find(item => item.id === cleaned || item.label === cleaned);
  if (configured !== undefined) {
    return configured;
  }
  const preset = presetMap.get(cleaned);
  if (preset !== undefined) {
    return { ...preset, label: getLocalizedBookmarkPresetLabel(preset) };
  }
  const byLabel = PRESET_BOOKMARK_TAGS.find(item => item.label === cleaned);
  if (byLabel !== undefined) {
    return { ...byLabel, label: getLocalizedBookmarkPresetLabel(byLabel) };
  }
  return {
    id: cleaned,
    label: cleaned,
    icon: '🏷️',
    mode: 'multi',
    color: '#0d9488',
  };
}

export function toStoredBookmarkPath(filePath: string, folderPath: string | null): string {
  const normalizedFile = stripPrivatePrefix(normalizePosixSlashes(filePath));
  if (folderPath === null || folderPath.trim() === '') {
    return normalizedFile;
  }
  const normalizedFolder = stripPrivatePrefix(normalizePosixSlashes(folderPath));
  const prefix = `${normalizedFolder}/`;
  if (normalizedFile.startsWith(prefix)) {
    return normalizedFile.slice(prefix.length);
  }
  return normalizedFile;
}

export function resolveBookmarkFullPath(storedPath: string, folderPath: string | null): string {
  const normalized = storedPath.replace(/\\/g, '/');
  if (
    normalized.startsWith('/')
    || /^[A-Za-z]:\//.test(normalized)
    || folderPath === null
    || folderPath.trim() === ''
  ) {
    return storedPath;
  }
  const root = normalizePosixSlashes(folderPath);
  return `${root}/${normalized.replace(/^\/+/, '')}`;
}

export function parseBookmarkStoreJson(raw: string): {
  tags: BookmarkTagPreset[];
  bookmarks: BookmarkEntry[];
} {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { tags: PRESET_BOOKMARK_TAGS.slice(), bookmarks: [] };
  }
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    const parsedTags = typeof parsed === 'object' && parsed !== null
      ? normalizeTagPresets((parsed as { tags?: unknown }).tags)
      : [];
    const tags = parsedTags.length > 0 ? parsedTags : PRESET_BOOKMARK_TAGS.slice();
    const list = Array.isArray(parsed)
      ? parsed
      : typeof parsed === 'object' && parsed !== null && Array.isArray((parsed as { bookmarks?: unknown }).bookmarks)
        ? (parsed as { bookmarks: unknown[] }).bookmarks
        : [];
    const result: BookmarkEntry[] = [];
    for (const item of list) {
      if (typeof item !== 'object' || item === null) {
        continue;
      }
      const record = item as Record<string, unknown>;
      const id = typeof record.id === 'string' && record.id.trim().length > 0 ? record.id : '';
      const path = typeof record.path === 'string' && record.path.trim().length > 0 ? record.path : '';
      const tag = typeof record.tag === 'string' && record.tag.trim().length > 0 ? record.tag.trim() : '';
      const line = typeof record.line === 'number' && Number.isFinite(record.line) && record.line >= 0
        ? Math.floor(record.line)
        : 0;
      const anchorText = typeof record.anchorText === 'string' ? record.anchorText : '';
      const note = typeof record.note === 'string' && record.note.trim().length > 0 ? record.note.trim() : undefined;
      const updatedAt = typeof record.updatedAt === 'string' && record.updatedAt.length > 0
        ? record.updatedAt
        : new Date().toISOString();
      if (id === '' || path === '' || tag === '') {
        continue;
      }
      result.push({
        id,
        path,
        line,
        anchorText,
        tag,
        ...(note !== undefined ? { note } : {}),
        updatedAt,
      });
    }
    return { tags, bookmarks: result };
  } catch {
    return { tags: PRESET_BOOKMARK_TAGS.slice(), bookmarks: [] };
  }
}

export function parseBookmarksJson(raw: string): BookmarkEntry[] {
  return parseBookmarkStoreJson(raw).bookmarks;
}

export function serializeBookmarksJson(
  entries: BookmarkEntry[],
  tags: BookmarkTagPreset[] = getConfiguredBookmarkTags(),
): string {
  const payload: BookmarkStoreFile = {
    version: 1,
    tags,
    bookmarks: entries,
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

function generateBookmarkId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `bm_${Date.now().toString(36)}_${rand}`;
}

export function upsertBookmarkEntry(
  entries: BookmarkEntry[],
  input: UpsertBookmarkInput,
): { entries: BookmarkEntry[]; saved: BookmarkEntry } {
  const cleanedTag = input.tag.trim().replace(/^#+/, '');
  const meta = getBookmarkTagMeta(cleanedTag);
  const canonicalTag = meta.id;
  const line = Math.max(0, Math.floor(input.line));
  const anchorText = normalizePlainText(input.anchorText).slice(0, 120);
  const cleanedNote = input.note?.trim();
  const updatedAt = input.updatedAt ?? new Date().toISOString();

  let remaining: BookmarkEntry[];
  let reusedId: string | undefined;

  if (meta.mode === 'single') {
    const existing = entries.find(item => item.path === input.path && item.tag === canonicalTag);
    reusedId = existing?.id;
    remaining = entries.filter(item => !(item.path === input.path && item.tag === canonicalTag));
  } else {
    const existing = entries.find(
      item => item.path === input.path && item.line === line && item.tag === canonicalTag,
    );
    reusedId = existing?.id;
    remaining = entries.filter(
      item => !(item.path === input.path && item.line === line && item.tag === canonicalTag),
    );
  }

  const saved: BookmarkEntry = {
    id: input.id ?? reusedId ?? generateBookmarkId(),
    path: input.path,
    line,
    anchorText,
    tag: canonicalTag,
    ...(cleanedNote !== undefined && cleanedNote.length > 0 ? { note: cleanedNote } : {}),
    updatedAt,
  };

  return {
    entries: [saved, ...remaining],
    saved,
  };
}

export function removeBookmarkEntry(entries: BookmarkEntry[], id: string): BookmarkEntry[] {
  return entries.filter(item => item.id !== id);
}

/**
 * Extracts a concise plain-text anchor snippet from `line` (0-based) for resilient relocation.
 */
export function extractAnchorTextForLine(docText: string, line: number, maxLength = 80): string {
  const lines = docText.split('\n');
  if (lines.length === 0) {
    return '';
  }
  const clamped = Math.max(0, Math.min(Math.floor(line), lines.length - 1));
  const rawLine = lines[clamped];
  const plain = normalizePlainText(buildMarkdownPlainMap(rawLine).plain);
  if (plain.length > 0) {
    return plain.slice(0, maxLength);
  }
  return normalizePlainText(rawLine).slice(0, maxLength);
}

/**
 * Finds the best matching 0-based line number for `bookmark` in `docText`.
 * Checks the saved line first, then ±2 neighboring lines, then the full document
 * picking the match closest to `bookmark.line`.
 */
export function resolveBookmarkLine(
  docText: string,
  bookmark: Pick<BookmarkEntry, 'line' | 'anchorText'>,
): number {
  const lines = docText.split('\n');
  if (lines.length === 0) {
    return 0;
  }
  const clamped = Math.max(0, Math.min(Math.floor(bookmark.line), lines.length - 1));
  const needle = normalizePlainText(bookmark.anchorText).toLowerCase();
  if (needle.length === 0) {
    return clamped;
  }

  const lineMatches = (idx: number): boolean => {
    const raw = lines[idx];
    const normalizedRaw = normalizePlainText(raw).toLowerCase();
    if (normalizedRaw.includes(needle)) {
      return true;
    }
    const normalizedPlain = normalizePlainText(buildMarkdownPlainMap(raw).plain).toLowerCase();
    return normalizedPlain.includes(needle);
  };

  if (lineMatches(clamped)) {
    return clamped;
  }

  for (let delta = 1; delta <= 2; delta++) {
    if (clamped - delta >= 0 && lineMatches(clamped - delta)) {
      return clamped - delta;
    }
    if (clamped + delta < lines.length && lineMatches(clamped + delta)) {
      return clamped + delta;
    }
  }

  let bestLine = clamped;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < lines.length; i++) {
    if (lineMatches(i)) {
      const dist = Math.abs(i - clamped);
      if (dist < bestDist) {
        bestDist = dist;
        bestLine = i;
      }
    }
  }
  return bestLine;
}

function readLocalStorage(): { tags: BookmarkTagPreset[]; bookmarks: BookmarkEntry[] } {
  try {
    return parseBookmarkStoreJson(localStorage.getItem(LOCAL_STORAGE_KEY) ?? '');
  } catch {
    return { tags: PRESET_BOOKMARK_TAGS.slice(), bookmarks: [] };
  }
}

function writeLocalStorage(entries: BookmarkEntry[]): void {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, serializeBookmarksJson(entries));
  } catch {
    // ignore storage errors
  }
}

function notifyListeners(): void {
  const snapshot = cachedEntries.slice();
  listeners.forEach(listener => {
    try {
      listener(snapshot);
    } catch (error) {
      console.error('[MarkEdit] Bookmark listener failed:', error);
    }
  });
}

export function onBookmarksChange(listener: (entries: BookmarkEntry[]) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getCachedBookmarks(): BookmarkEntry[] {
  return cachedEntries.slice();
}

export function getBookmarksForDocument(
  docPath: string | null,
  folderPath: string | null,
): BookmarkEntry[] {
  if (docPath === null || docPath.trim() === '') {
    return [];
  }
  const storedKey = toStoredBookmarkPath(docPath, folderPath);
  return cachedEntries.filter(entry => {
    if (entry.path === storedKey) {
      return true;
    }
    const resolvedEntry = resolveBookmarkFullPath(entry.path, folderPath);
    return areSameBookmarkPaths(resolvedEntry, docPath);
  });
}

export async function loadBookmarks(folderPath: string | null): Promise<BookmarkEntry[]> {
  cachedFolderPath = folderPath;
  const invoke = tauriInvoke();
  if (folderPath !== null && folderPath.trim() !== '' && invoke !== undefined) {
    try {
      const raw = await invoke('workspace_bookmarks_load', { folder: folderPath });
      const parsed = parseBookmarkStoreJson(typeof raw === 'string' ? raw : '');
      configuredTags = parsed.tags;
      cachedEntries = parsed.bookmarks;
      hasLoadedOnce = true;
      notifyListeners();
      return getCachedBookmarks();
    } catch {
      // Fall back to localStorage if host command is unavailable.
    }
  }
  const localParsed = readLocalStorage();
  configuredTags = localParsed.tags;
  cachedEntries = localParsed.bookmarks;
  hasLoadedOnce = true;
  notifyListeners();
  return getCachedBookmarks();
}

export async function saveBookmarks(folderPath: string | null, entries: BookmarkEntry[]): Promise<void> {
  cachedFolderPath = folderPath;
  cachedEntries = entries.slice();
  hasLoadedOnce = true;
  const serialized = serializeBookmarksJson(cachedEntries);
  const invoke = tauriInvoke();
  if (folderPath !== null && folderPath.trim() !== '' && invoke !== undefined) {
    try {
      await invoke('workspace_bookmarks_save', { folder: folderPath, content: serialized });
      notifyListeners();
      return;
    } catch {
      // Fall back to localStorage if host command fails or is unavailable.
    }
  }
  writeLocalStorage(cachedEntries);
  notifyListeners();
}

export async function ensureBookmarksLoaded(folderPath: string | null): Promise<BookmarkEntry[]> {
  if (!hasLoadedOnce || cachedFolderPath !== folderPath) {
    return loadBookmarks(folderPath);
  }
  return getCachedBookmarks();
}

export async function addOrUpdateBookmark(input: {
  filePath: string;
  folderPath: string | null;
  line: number;
  anchorText: string;
  tag: string;
  note?: string;
}): Promise<BookmarkEntry> {
  const current = await ensureBookmarksLoaded(input.folderPath);
  const storedPath = toStoredBookmarkPath(input.filePath, input.folderPath);
  const { entries, saved } = upsertBookmarkEntry(current, {
    path: storedPath,
    line: input.line,
    anchorText: input.anchorText,
    tag: input.tag,
    note: input.note,
  });
  await saveBookmarks(input.folderPath, entries);
  return saved;
}

export async function deleteBookmarkById(id: string, folderPath: string | null): Promise<void> {
  const current = await ensureBookmarksLoaded(folderPath);
  const next = removeBookmarkEntry(current, id);
  await saveBookmarks(folderPath, next);
}

export async function updateBookmarkLineIfChanged(
  id: string,
  nextLine: number,
  folderPath: string | null,
): Promise<void> {
  const current = await ensureBookmarksLoaded(folderPath);
  const index = current.findIndex(item => item.id === id);
  if (index === -1 || current[index].line === nextLine) {
    return;
  }
  const updated = current.slice();
  updated[index] = {
    ...updated[index],
    line: nextLine,
    updatedAt: new Date().toISOString(),
  };
  await saveBookmarks(folderPath, updated);
}

export function getCustomBookmarkTags(entries: BookmarkEntry[] = cachedEntries): string[] {
  const presetIds = new Set(getConfiguredBookmarkTags().map(p => p.id));
  const custom = new Set<string>();
  for (const entry of entries) {
    if (!presetIds.has(entry.tag)) {
      custom.add(entry.tag);
    }
  }
  return Array.from(custom).sort((a, b) => a.localeCompare(b));
}
