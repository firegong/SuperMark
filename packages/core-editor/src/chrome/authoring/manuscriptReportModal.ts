import { getOpenTabTextMap } from '../documentTabs';
import { createButton, createElement } from '../utils';
import authoringCss from './authoring.css?inline';
import {
  authoringRelativePath,
  authoringText,
  countAuthoringWords,
  currentAuthoringFolder,
  ensureAuthoringStyles,
  extractDocumentTitle,
  invokeAuthoringBridge,
  loadAuthoringState,
  normalizeAuthoringPath,
  stripYamlFrontmatter,
} from './authoringStore';
import type { AuthoringModalController } from './corkboardModal';

export interface ManuscriptChapterInput {
  path: string;
  relPath: string;
  folder: string;
  title: string;
  text: string;
}

export interface ManuscriptChapterStat {
  path: string;
  relPath: string;
  folder: string;
  title: string;
  wordCount: number;
  paragraphCount: number;
  avgParagraphWords: number;
  maxParagraphWords: number;
  dialogueRatio: number;
  balance: 'short' | 'normal' | 'long';
}

export interface ManuscriptTermRow {
  term: string;
  totalCount: number;
  firstChapterTitle: string | null;
  countsByRelPath: Record<string, number>;
  unused: boolean;
}

export interface ManuscriptReportData {
  chapters: ManuscriptChapterStat[];
  totalWords: number;
  avgChapterWords: number;
  overallDialogueRatio: number;
  avgParagraphWords: number;
  paragraphBuckets: { short: number; medium: number; long: number };
  terms: ManuscriptTermRow[];
}

interface WorkspaceFileItem {
  path?: string;
  relativePath?: string;
}

function parentFolder(relPath: string): string {
  const idx = relPath.lastIndexOf('/');
  return idx >= 0 ? relPath.slice(0, idx) : '(root)';
}

function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function countTermOccurrences(body: string, term: string): number {
  const trimmed = term.trim();
  if (trimmed.length === 0) {
    return 0;
  }
  const re = new RegExp(escapeRegExp(trimmed), 'gi');
  return body.match(re)?.length ?? 0;
}

function measureDialogueChars(body: string): number {
  const quoteRegex = /"([^"\n]+)"|“([^”\n]+)”|「([^」\n]+)」|『([^』\n]+)』/g;
  let total = 0;
  let m: RegExpExecArray | null = quoteRegex.exec(body);
  while (m !== null) {
    const inner = m[1] || m[2] || m[3] || m[4] || '';
    total += inner.length;
    m = quoteRegex.exec(body);
  }
  return total;
}

export function analyzeManuscriptChapters(
  chapters: ManuscriptChapterInput[],
  glossaryTerms: string[],
): ManuscriptReportData {
  const stats: ManuscriptChapterStat[] = [];
  let totalWords = 0;
  let totalBodyChars = 0;
  let totalDialogueChars = 0;
  let totalParaCount = 0;
  let totalParaWords = 0;
  const buckets = { short: 0, medium: 0, long: 0 };

  const bodiesByRel = new Map<string, string>();

  for (const ch of chapters) {
    const body = stripYamlFrontmatter(ch.text);
    bodiesByRel.set(ch.relPath, body);
    const wc = countAuthoringWords(body);
    totalWords += wc;

    const cleanBody = body.replace(/```[\s\S]*?```/g, '');
    const nonWsLen = cleanBody.replace(/\s+/g, '').length;
    const dlgChars = measureDialogueChars(cleanBody);
    totalBodyChars += nonWsLen;
    totalDialogueChars += dlgChars;
    const dlgRatio = nonWsLen > 0 ? Math.min(100, Math.round((dlgChars / nonWsLen) * 100)) : 0;

    const paras = cleanBody
      .split(/\r?\n\s*\r?\n/)
      .map(p => p.trim())
      .filter(p => p.length > 0 && !/^#{1,6}\s/.test(p));
    let maxPara = 0;
    let sumPara = 0;
    for (const p of paras) {
      const pw = countAuthoringWords(p);
      sumPara += pw;
      if (pw > maxPara) {
        maxPara = pw;
      }
      if (pw < 40) {
        buckets.short += 1;
      } else if (pw <= 120) {
        buckets.medium += 1;
      } else {
        buckets.long += 1;
      }
    }
    totalParaCount += paras.length;
    totalParaWords += sumPara;

    stats.push({
      path: ch.path,
      relPath: ch.relPath,
      folder: ch.folder,
      title: ch.title,
      wordCount: wc,
      paragraphCount: paras.length,
      avgParagraphWords: paras.length > 0 ? Math.round(sumPara / paras.length) : 0,
      maxParagraphWords: maxPara,
      dialogueRatio: dlgRatio,
      balance: 'normal',
    });
  }

  const avgChapterWords = stats.length > 0 ? Math.round(totalWords / stats.length) : 0;
  if (stats.length >= 3 && avgChapterWords > 0) {
    for (const s of stats) {
      if (s.wordCount < avgChapterWords * 0.5) {
        s.balance = 'short';
      } else if (s.wordCount > avgChapterWords * 1.5) {
        s.balance = 'long';
      }
    }
  }

  const uniqueTerms = [...new Set(glossaryTerms.map(t => t.trim()).filter(Boolean))];
  const terms: ManuscriptTermRow[] = uniqueTerms.map(term => {
    let totalCount = 0;
    let firstChapterTitle: string | null = null;
    const countsByRelPath: Record<string, number> = {};
    for (const ch of chapters) {
      const count = countTermOccurrences(bodiesByRel.get(ch.relPath) ?? '', term);
      countsByRelPath[ch.relPath] = count;
      totalCount += count;
      if (count > 0 && firstChapterTitle === null) {
        firstChapterTitle = ch.title;
      }
    }
    return {
      term,
      totalCount,
      firstChapterTitle,
      countsByRelPath,
      unused: totalCount === 0,
    };
  });

  return {
    chapters: stats,
    totalWords,
    avgChapterWords,
    overallDialogueRatio: totalBodyChars > 0 ? Math.min(100, Math.round((totalDialogueChars / totalBodyChars) * 100)) : 0,
    avgParagraphWords: totalParaCount > 0 ? Math.round(totalParaWords / totalParaCount) : 0,
    paragraphBuckets: buckets,
    terms,
  };
}

export function createManuscriptReportModal(options: { onClose: () => void }): AuthoringModalController {
  ensureAuthoringStyles(authoringCss);

  let chapters: ManuscriptChapterInput[] = [];
  let glossaryTerms: string[] = [];
  let folderFilter = '__all__';
  let activeTab: 'balance' | 'heatmap' | 'style' = 'balance';

  const backdrop = createElement('div', 'markedit-chrome-modal-backdrop sm-authoring-backdrop');
  const modal = createElement('div', 'sm-authoring-modal', backdrop);
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', authoringText('원고 분석 리포트', 'Manuscript Report'));

  const header = createElement('div', 'sm-authoring-header', modal);
  const titleEl = createElement('div', 'sm-authoring-title', header, authoringText('원고 분석 리포트', 'Manuscript Report'));
  const closeBtn = createButton(authoringText('닫기', 'Close'), close, 'markedit-chrome-button');
  header.appendChild(closeBtn);

  const toolbar = createElement('div', 'sm-authoring-toolbar', modal);
  const seg = createElement('div', 'sm-authoring-seg', toolbar);
  const tabButtons = new Map<'balance' | 'heatmap' | 'style', HTMLButtonElement>();
  const tabDefs = [
    { id: 'balance', label: () => authoringText('챕터 분량', 'Chapter Balance') },
    { id: 'heatmap', label: () => authoringText('용어 · 인물 히트맵', 'Term Heatmap') },
    { id: 'style', label: () => authoringText('대화 · 문단 분석', 'Dialogue & Paragraphs') },
  ] as const;
  for (const tabDef of tabDefs) {
    const btn = createButton(tabDef.label(), () => {
      activeTab = tabDef.id;
      render();
    }, `sm-authoring-seg-btn${tabDef.id === activeTab ? ' is-active' : ''}`);
    tabButtons.set(tabDef.id, btn);
    seg.appendChild(btn);
  }

  const folderSelect = createElement('select', 'markedit-chrome-select', toolbar);
  folderSelect.addEventListener('change', () => {
    folderFilter = folderSelect.value;
    render();
  });

  const summaryEl = createElement('div', 'sm-authoring-summary', toolbar, authoringText('분석 중…', 'Analyzing…'));
  const body = createElement('div', 'sm-authoring-body', modal);
  const footer = createElement('div', 'sm-authoring-footer', modal);
  const footerCloseBtn = createButton(authoringText('닫기', 'Close'), close, 'markedit-chrome-button markedit-chrome-action-button');
  footer.appendChild(footerCloseBtn);

  const onLanguageChanged = () => {
    if (!backdrop.isConnected) {
      window.removeEventListener('markedit-language-changed', onLanguageChanged);
      return;
    }
    const title = authoringText('원고 분석 리포트', 'Manuscript Report');
    modal.setAttribute('aria-label', title);
    titleEl.textContent = title;
    closeBtn.textContent = authoringText('닫기', 'Close');
    footerCloseBtn.textContent = authoringText('닫기', 'Close');
    for (const tabDef of tabDefs) {
      const btn = tabButtons.get(tabDef.id);
      if (btn !== undefined) btn.textContent = tabDef.label();
    }
    render();
  };
  window.addEventListener('markedit-language-changed', onLanguageChanged);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  };
  window.addEventListener('keydown', onKeyDown, true);
  backdrop.addEventListener('click', event => {
    if (event.target === backdrop) {
      close();
    }
  });

  function close(): void {
    window.removeEventListener('markedit-language-changed', onLanguageChanged);
    window.removeEventListener('keydown', onKeyDown, true);
    backdrop.remove();
    options.onClose();
  }

  function populateFolders(): void {
    const folders = [...new Set(chapters.map(c => c.folder))].sort((a, b) => a.localeCompare(b));
    folderSelect.innerHTML = '';
    const all = document.createElement('option');
    all.value = '__all__';
    all.textContent = authoringText(`모든 폴더 (${chapters.length})`, `All Folders (${chapters.length})`);
    folderSelect.appendChild(all);
    for (const f of folders) {
      const opt = document.createElement('option');
      opt.value = f;
      opt.textContent = `${f} (${chapters.filter(c => c.folder === f).length})`;
      folderSelect.appendChild(opt);
    }
    folderSelect.value = folderFilter;
  }

  function render(): void {
    for (const [id, btn] of tabButtons) {
      btn.classList.toggle('is-active', id === activeTab);
    }
    const filtered = chapters.filter(c => folderFilter === '__all__' || c.folder === folderFilter);
    const report = analyzeManuscriptChapters(filtered, glossaryTerms);
    summaryEl.textContent = authoringText(
      `${report.chapters.length}개 챕터 · 총 ${report.totalWords.toLocaleString()} 단어 · 평균 ${report.avgChapterWords.toLocaleString()}`,
      `${report.chapters.length} chapters · ${report.totalWords.toLocaleString()} words · avg ${report.avgChapterWords.toLocaleString()}`,
    );

    body.innerHTML = '';
    if (report.chapters.length === 0) {
      createElement('div', 'markedit-sidebar-empty', body, authoringText('분석할 마크다운 문서가 없습니다.', 'No Markdown documents to analyze.'));
      return;
    }

    if (activeTab === 'balance') {
      const maxWords = Math.max(1, ...report.chapters.map(c => c.wordCount));
      const avgPct = Math.min(100, Math.round((report.avgChapterWords / maxWords) * 100));
      const bars = createElement('div', 'sm-report-bars', body);
      for (const ch of report.chapters) {
        const row = createElement('div', 'sm-report-bar-row', bars);
        const label = createElement('div', 'sm-report-bar-label', row, ch.title);
        label.title = ch.relPath;
        label.addEventListener('click', () => {
          const inv = invokeAuthoringBridge();
          if (inv !== undefined) {
            void inv('open_document', { path: ch.path });
          }
          close();
        });

        const track = createElement('div', 'sm-report-bar-track', row);
        const fill = createElement(
          'div',
          `sm-report-bar-fill${ch.balance === 'short' ? ' is-short' : ch.balance === 'long' ? ' is-long' : ''}`,
          track,
        );
        fill.style.width = `${Math.max(1, Math.round((ch.wordCount / maxWords) * 100))}%`;
        if (report.chapters.length >= 2) {
          const avgLine = createElement('div', 'sm-report-avg-line', track);
          avgLine.style.left = `${avgPct}%`;
        }

        const valCell = createElement('div', '', row, ch.wordCount.toLocaleString());
        if (ch.balance === 'short') {
          createElement('span', 'sm-report-badge is-short', valCell, authoringText('짧음', 'Short'));
        } else if (ch.balance === 'long') {
          createElement('span', 'sm-report-badge is-long', valCell, authoringText('김', 'Long'));
        }
      }
      return;
    }

    if (activeTab === 'heatmap') {
      if (report.terms.length === 0) {
        createElement(
          'div',
          'markedit-sidebar-empty',
          body,
          authoringText('집필 인스펙터의 용어집에 인물이나 핵심 용어를 추가하면 챕터별 등장 히트맵이 표시됩니다.', 'Add terms or character names in the Writing Inspector Glossary to view the chapter heatmap.'),
        );
        return;
      }
      const wrap = createElement('div', 'sm-report-heatmap-wrap', body);
      const table = createElement('table', 'sm-report-heatmap', wrap);
      const thead = createElement('thead', '', table);
      const hRow = createElement('tr', '', thead);
      createElement('th', '', hRow, authoringText('용어 / 인물', 'Term'));
      createElement('th', '', hRow, authoringText('합계', 'Total'));
      createElement('th', '', hRow, authoringText('첫 등장', 'First'));
      for (const ch of report.chapters) {
        const th = createElement('th', '', hRow, ch.title.slice(0, 12));
        th.title = ch.relPath;
      }
      const maxHit = Math.max(1, ...report.terms.flatMap(t => Object.values(t.countsByRelPath)));
      const tbody = createElement('tbody', '', table);
      for (const term of report.terms) {
        const tr = createElement('tr', '', tbody);
        const nameCell = createElement('td', '', tr, term.term);
        if (term.unused) {
          createElement('span', 'sm-report-badge is-short', nameCell, authoringText('미등장', 'Unused'));
        }
        createElement('td', '', tr, String(term.totalCount));
        createElement('td', '', tr, term.firstChapterTitle?.slice(0, 12) ?? '—');
        for (const ch of report.chapters) {
          const hit = term.countsByRelPath[ch.relPath] ?? 0;
          const cell = createElement('td', 'sm-heat-cell', tr, hit > 0 ? String(hit) : '·');
          if (hit > 0) {
            const alpha = Math.min(0.85, 0.16 + (hit / maxHit) * 0.68);
            cell.style.background = `rgba(0, 122, 255, ${alpha.toFixed(2)})`;
            cell.style.color = alpha > 0.5 ? '#ffffff' : 'inherit';
          }
        }
      }
      return;
    }

    // Dialogue & Paragraph Distribution Tab
    const grid = createElement('div', 'sm-targets-grid', body);
    const dlgCard = createElement('div', 'sm-targets-card', grid);
    createElement('div', 'sm-authoring-section-title', dlgCard, authoringText('대화문 vs 서술문 비율', 'Dialogue vs. Narrative'));
    createElement('div', 'sm-targets-big', dlgCard, `${report.overallDialogueRatio}% / ${100 - report.overallDialogueRatio}%`);
    const dTrack = createElement('div', 'sm-progress-track', dlgCard);
    const dFill = createElement('div', 'sm-progress-fill', dTrack);
    dFill.style.width = `${report.overallDialogueRatio}%`;

    const paraCard = createElement('div', 'sm-targets-card', grid);
    createElement('div', 'sm-authoring-section-title', paraCard, authoringText('평균 문단 길이', 'Average Paragraph Length'));
    createElement('div', 'sm-targets-big', paraCard, authoringText(`${report.avgParagraphWords} 단어`, `${report.avgParagraphWords} words`));
    const totalParas = Math.max(1, report.paragraphBuckets.short + report.paragraphBuckets.medium + report.paragraphBuckets.long);
    createElement(
      'div',
      'sm-corkboard-card-path',
      paraCard,
      authoringText(
        `짧음(<40): ${report.paragraphBuckets.short} · 보통(40~120): ${report.paragraphBuckets.medium} · 김(>120): ${report.paragraphBuckets.long}`,
        `Short(<40): ${report.paragraphBuckets.short} · Med(40–120): ${report.paragraphBuckets.medium} · Long(>120): ${report.paragraphBuckets.long}`,
      ),
    );

    const bars = createElement('div', 'sm-report-bars', body);
    for (const [label, count, cls] of [
      [authoringText('짧은 문단 (< 40 단어)', 'Short (< 40 words)'), report.paragraphBuckets.short, 'is-short'],
      [authoringText('보통 문단 (40–120 단어)', 'Medium (40–120 words)'), report.paragraphBuckets.medium, ''],
      [authoringText('긴 문단 (> 120 단어)', 'Long (> 120 words)'), report.paragraphBuckets.long, 'is-long'],
    ] as const) {
      const row = createElement('div', 'sm-report-bar-row', bars);
      createElement('div', 'sm-report-bar-label', row, label);
      const track = createElement('div', 'sm-report-bar-track', row);
      const fill = createElement('div', `sm-report-bar-fill${cls !== '' ? ` ${cls}` : ''}`, track);
      fill.style.width = `${Math.round((count / totalParas) * 100)}%`;
      createElement('div', '', row, `${count} (${Math.round((count / totalParas) * 100)}%)`);
    }
  }

  async function loadData(): Promise<void> {
    const folder = currentAuthoringFolder();
    const state = await loadAuthoringState(folder);
    glossaryTerms = state.glossary.map(g => g.term);
    chapters = [];

    const inv = invokeAuthoringBridge();
    const openTabs = getOpenTabTextMap();
    if (inv !== undefined && folder !== null) {
      try {
        const listed = await inv('workspace_file_index', { folder }) as WorkspaceFileItem[] | null;
        const files = (Array.isArray(listed) ? listed : [])
          .map(item => {
            const rel = typeof item.relativePath === 'string' && item.relativePath.length > 0
              ? normalizeAuthoringPath(item.relativePath)
              : (typeof item.path === 'string' ? authoringRelativePath(item.path, folder) : '');
            const full = typeof item.path === 'string' && item.path.length > 0
              ? item.path
              : `${folder.replace(/\/+$/, '')}/${rel}`;
            return { path: full, relPath: rel };
          })
          .filter(f => f.relPath.length > 0 && /\.(md|markdown|mdown|mkd)$/i.test(f.relPath));

        if (files.length > 0) {
          const resp = await inv('compile_read_sources', {
            folder,
            paths: files.map(f => f.relPath),
          }) as { files?: Record<string, string> } | null;
          const map = resp?.files ?? {};
          for (const f of files) {
            const text = openTabs.get(f.path) ?? openTabs.get(f.relPath) ?? (map[f.relPath] as string | undefined) ?? '';
            const name = f.relPath.split('/').pop() ?? f.relPath;
            chapters.push({
              path: f.path,
              relPath: f.relPath,
              folder: parentFolder(f.relPath),
              title: extractDocumentTitle(text, name),
              text,
            });
          }
        }
      } catch {
        // ignore outside desktop host
      }
    }

    if (chapters.length === 0) {
      for (const [docPath, text] of openTabs) {
        const rel = authoringRelativePath(docPath, folder);
        const name = rel.split('/').pop() ?? rel;
        chapters.push({
          path: docPath,
          relPath: rel,
          folder: parentFolder(rel),
          title: extractDocumentTitle(text, name),
          text,
        });
      }
    }

    populateFolders();
    render();
  }

  void loadData();

  return {
    element: backdrop,
    focus: () => closeBtn.focus(),
    close,
  };
}
