import { getDocumentPath, onDocumentPathChange } from '../../common/documentPath';
import { tryGetEditor } from '../../common/utils';
import { getEditorText, replaceText, ReplaceGranularity } from '../../core';
import { createButton, createElement } from '../utils';
import authoringCss from './authoring.css?inline';
import {
  authoringText,
  currentAuthoringFolder,
  ensureAuthoringStyles,
  generateAuthoringId,
  getAuthoringLabelOptions,
  getAuthoringStatusOptions,
  loadAuthoringState,
  parseAuthoringMeta,
  saveAuthoringState,
  swapAlternateTextInDoc,
  updateYamlAuthoringMeta,
  type AuthoringLabel,
  type AuthoringStatus,
  type AuthoringWorkspaceState,
} from './authoringStore';

const INSPECTOR_ID = 'markedit-writing-inspector';

let inspectorEl: HTMLElement | null = null;
let activeTab: 'doc' | 'project' | 'comments' | 'alternates' = 'doc';
let state: AuthoringWorkspaceState | null = null;
let listenersBound = false;
let glossaryFilter = '';

function currentDocKey(): string {
  return getDocumentPath() ?? '__untitled__';
}

function insertTextAtCursor(text: string): void {
  const editor = tryGetEditor();
  if (editor === null) {
    return;
  }
  const sel = editor.state.selection.main;
  editor.dispatch({
    changes: { from: sel.from, to: sel.to, insert: text },
    selection: { anchor: sel.from + text.length },
  });
  editor.focus();
}

function jumpToQuote(quote: string): void {
  const editor = tryGetEditor();
  if (editor === null || quote.trim().length === 0) {
    return;
  }
  const docText = editor.state.doc.toString();
  const idx = docText.indexOf(quote);
  if (idx >= 0) {
    editor.dispatch({
      selection: { anchor: idx, head: idx + quote.length },
      scrollIntoView: true,
    });
    editor.focus();
  }
}

function renderInspector(): void {
  if (inspectorEl?.isConnected !== true) {
    return;
  }
  const body = inspectorEl.querySelector<HTMLElement>('.sm-inspector-body');
  if (body === null) {
    return;
  }
  const headTitle = inspectorEl.querySelector<HTMLElement>('.sm-inspector-head > span');
  if (headTitle !== null) {
    headTitle.textContent = authoringText('집필 인스펙터', 'Writing Inspector');
  }
  const tabLabels: Record<'doc' | 'project' | 'comments' | 'alternates', string> = {
    doc: authoringText('문서 메모', 'Notes'),
    project: authoringText('용어집', 'Glossary'),
    comments: authoringText('코멘트', 'Comments'),
    alternates: authoringText('대안', 'Takes'),
  };
  inspectorEl.querySelectorAll<HTMLButtonElement>('.sm-inspector-tab').forEach(btn => {
    const id = btn.dataset.tab as 'doc' | 'project' | 'comments' | 'alternates' | undefined;
    if (id !== undefined) {
      btn.textContent = tabLabels[id];
    }
    btn.classList.toggle('is-active', btn.dataset.tab === activeTab);
  });

  body.innerHTML = '';
  const docKey = currentDocKey();
  const folder = currentAuthoringFolder();

  if (activeTab === 'doc') {
    const meta = parseAuthoringMeta(getEditorText());

    const synField = createElement('div', 'sm-inspector-field', body);
    createElement('label', '', synField, authoringText('시놉시스 (YAML synopsis)', 'Synopsis (YAML synopsis)'));
    const synTa = createElement('textarea', 'sm-inspector-textarea', synField);
    synTa.value = meta.synopsis;
    synTa.addEventListener('blur', () => {
      if (synTa.value.trim() !== meta.synopsis.trim()) {
        replaceText(updateYamlAuthoringMeta(getEditorText(), { synopsis: synTa.value }), ReplaceGranularity.wholeDocument);
      }
    });

    const statusField = createElement('div', 'sm-inspector-field', body);
    createElement('label', '', statusField, authoringText('원고 상태', 'Status'));
    const stSelect = createElement('select', 'markedit-chrome-select', statusField);
    for (const st of getAuthoringStatusOptions()) {
      const o = document.createElement('option');
      o.value = st.id;
      o.textContent = st.label;
      o.selected = st.id === meta.status;
      stSelect.appendChild(o);
    }
    stSelect.addEventListener('change', () => {
      replaceText(
        updateYamlAuthoringMeta(getEditorText(), { status: stSelect.value as AuthoringStatus }),
        ReplaceGranularity.wholeDocument,
      );
    });

    const labelField = createElement('div', 'sm-inspector-field', body);
    createElement('label', '', labelField, authoringText('라벨 색상', 'Label'));
    const lbSelect = createElement('select', 'markedit-chrome-select', labelField);
    for (const lb of getAuthoringLabelOptions()) {
      const o = document.createElement('option');
      o.value = lb.id;
      o.textContent = lb.label;
      o.selected = lb.id === meta.label;
      lbSelect.appendChild(o);
    }
    lbSelect.addEventListener('change', () => {
      replaceText(
        updateYamlAuthoringMeta(getEditorText(), { label: lbSelect.value as AuthoringLabel }),
        ReplaceGranularity.wholeDocument,
      );
    });

    const targetField = createElement('div', 'sm-inspector-field', body);
    createElement('label', '', targetField, authoringText('목표 단어 수 (YAML target_words)', 'Target Words (YAML target_words)'));
    const tInput = createElement('input', 'markedit-chrome-input', targetField);
    tInput.type = 'number';
    tInput.min = '0';
    tInput.value = meta.targetWords !== null ? String(meta.targetWords) : '';
    tInput.addEventListener('change', () => {
      const val = Number(tInput.value);
      replaceText(
        updateYamlAuthoringMeta(getEditorText(), { targetWords: Number.isFinite(val) && val > 0 ? val : null }),
        ReplaceGranularity.wholeDocument,
      );
    });

    const noteField = createElement('div', 'sm-inspector-field', body);
    createElement('label', '', noteField, authoringText('이 장의 메모 (출간 시 자동 제외)', 'Document Notes (excluded from compile)'));
    const noteTa = createElement('textarea', 'sm-inspector-textarea', noteField);
    noteTa.style.minHeight = '140px';
    noteTa.value = state?.docNotes[docKey] ?? '';
    noteTa.placeholder = authoringText('아이디어, 할 일, 수정 메모…', 'Ideas, reminders, revision notes…');
    noteTa.addEventListener('blur', () => {
      if (state === null) {
        return;
      }
      state.docNotes[docKey] = noteTa.value;
      void saveAuthoringState(folder, state);
    });
    return;
  }

  if (activeTab === 'project') {
    const pField = createElement('div', 'sm-inspector-field', body);
    createElement('label', '', pField, authoringText('프로젝트 공통 메모 · 스타일 가이드', 'Project Notes & Style Guide'));
    const pTa = createElement('textarea', 'sm-inspector-textarea', pField);
    pTa.style.minHeight = '120px';
    pTa.value = state?.projectNotes ?? '';
    pTa.addEventListener('blur', () => {
      if (state === null) {
        return;
      }
      state.projectNotes = pTa.value;
      void saveAuthoringState(folder, state);
    });

    const gHead = createElement('div', 'sm-inspector-field', body);
    createElement('label', '', gHead, authoringText('용어집 (클릭 시 커서에 삽입)', 'Glossary (click to insert)'));
    createElement(
      'div',
      'sm-corkboard-card-path',
      gHead,
      authoringText('등록한 용어는 본문 입력 시 자동으로 제안됩니다.', 'Registered terms auto-complete as you type.'),
    );
    const search = createElement('input', 'markedit-chrome-input', gHead);
    search.type = 'search';
    search.placeholder = authoringText('용어 검색…', 'Search terms…');
    search.value = glossaryFilter;
    search.addEventListener('input', () => {
      glossaryFilter = search.value;
      renderInspector();
    });

    const addRow = createElement('div', 'sm-replacement-row', body);
    const termInput = createElement('input', 'markedit-chrome-input', addRow);
    termInput.type = 'text';
    termInput.placeholder = authoringText('용어', 'Term');
    const noteInput = createElement('input', 'markedit-chrome-input', addRow);
    noteInput.type = 'text';
    noteInput.placeholder = authoringText('설명', 'Note');
    addRow.appendChild(createButton(authoringText('추가', 'Add'), () => {
      if (state === null || termInput.value.trim().length === 0) {
        return;
      }
      state.glossary.push({
        id: generateAuthoringId('term'),
        term: termInput.value.trim(),
        note: noteInput.value.trim(),
      });
      const s = state;
      void (async () => {
        await saveAuthoringState(folder, s);
        renderInspector();
      })();
    }, 'markedit-chrome-button'));

    const q = glossaryFilter.trim().toLowerCase();
    for (const entry of (state?.glossary ?? []).filter(g => q === '' || g.term.toLowerCase().includes(q) || g.note.toLowerCase().includes(q))) {
      const card = createElement('div', 'sm-inspector-card', body);
      const row = createElement('div', 'sm-corkboard-meta-row', card);
      const termBtn = createButton(entry.term, () => insertTextAtCursor(entry.term), 'markedit-chrome-button');
      const delBtn = createButton(authoringText('삭제', 'Delete'), () => {
        if (state === null) {
          return;
        }
        state.glossary = state.glossary.filter(g => g.id !== entry.id);
        const s = state;
        void (async () => {
          await saveAuthoringState(folder, s);
          renderInspector();
        })();
      }, 'markedit-chrome-button');
      row.append(termBtn, delBtn);
      if (entry.note.length > 0) {
        createElement('div', 'sm-corkboard-card-path', card, entry.note);
      }
    }
    return;
  }

  if (activeTab === 'alternates') {
    const captureBtn = createButton(
      authoringText('선택 영역 / 현재 문단 대안 저장', 'Capture Selection / Paragraph'),
      () => {
        void captureSelectionAsAlternateTake();
      },
      'markedit-chrome-button markedit-chrome-action-button',
    );
    body.appendChild(captureBtn);

    const groups = state?.docAlternates[docKey] ?? [];
    if (groups.length === 0) {
      createElement(
        'div',
        'sm-corkboard-card-path',
        body,
        authoringText(
          '원고를 오염시키지 않고 특정 문단의 A안·B안·C안을 비교·교체할 수 있습니다.',
          'Store and swap A/B/C versions of any paragraph without cluttering your Markdown.',
        ),
      );
      return;
    }

    for (const group of groups) {
      const card = createElement('div', 'sm-inspector-card', body);
      createElement('div', 'sm-authoring-section-title', card, group.title);

      const pills = createElement('div', 'sm-alt-pills', card);
      const selectedTake = group.takes[group.activeIndex] ?? group.takes[0];
      group.takes.forEach((take, idx) => {
        const pill = createButton(
          take.label,
          () => {
            group.activeIndex = idx;
            const s = state;
            if (s !== null) {
              void (async () => {
                await saveAuthoringState(folder, s);
                renderInspector();
              })();
            }
          },
          `sm-alt-pill${idx === group.activeIndex ? ' is-active' : ''}`,
        );
        pills.appendChild(pill);
      });

      const addTakeBtn = createButton(
        authoringText('+ 대안', '+ Take'),
        () => {
          if (state === null) {
            return;
          }
          const nextNum = group.takes.length + 1;
          group.takes.push({
            id: generateAuthoringId('take'),
            label: authoringText(`안 ${nextNum}`, `Take ${nextNum}`),
            text: selectedTake.text,
            createdAt: new Date().toISOString(),
          });
          group.activeIndex = group.takes.length - 1;
          const s = state;
          void (async () => {
            await saveAuthoringState(folder, s);
            renderInspector();
          })();
        },
        'sm-alt-pill',
      );
      pills.appendChild(addTakeBtn);

      const ta = createElement('textarea', 'sm-inspector-textarea', card);
      ta.style.minHeight = '84px';
      ta.value = selectedTake.text;
      ta.addEventListener('blur', () => {
        selectedTake.text = ta.value;
        if (state !== null) {
          void saveAuthoringState(folder, state);
        }
      });

      const act = createElement('div', 'sm-corkboard-meta-row', card);
      act.appendChild(createButton(
        authoringText('본문에 적용', 'Apply to Editor'),
        () => {
          selectedTake.text = ta.value;
          const editor = tryGetEditor();
          if (editor !== null) {
            const docText = editor.state.doc.toString();
            let replaced = false;
            for (const candidate of group.takes) {
              const res = swapAlternateTextInDoc(docText, candidate.text, selectedTake.text);
              if (res.replaced && candidate.id !== selectedTake.id) {
                replaceText(res.updated, ReplaceGranularity.wholeDocument);
                replaced = true;
                break;
              }
            }
            if (!replaced) {
              const sel = editor.state.selection.main;
              editor.dispatch({
                changes: { from: sel.from, to: sel.to, insert: selectedTake.text },
              });
            }
          }
          if (state !== null) {
            void saveAuthoringState(folder, state);
          }
        },
        'markedit-chrome-button markedit-chrome-action-button',
      ));
      act.appendChild(createButton(
        authoringText('삭제', 'Delete'),
        () => {
          if (state === null) {
            return;
          }
          state.docAlternates[docKey] = (state.docAlternates[docKey] ?? []).filter(g => g.id !== group.id);
          const s = state;
          void (async () => {
            await saveAuthoringState(folder, s);
            renderInspector();
          })();
        },
        'markedit-chrome-button',
      ));
    }
    return;
  }

  // Comments Tab
  const addCommentBtn = createButton(authoringText('선택 문장에 코멘트 추가', 'Add Comment to Selection'), () => {
    if (state === null) {
      return;
    }
    const editor = tryGetEditor();
    const sel = editor?.state.selection.main;
    const quote = sel !== undefined && editor !== null && sel.to > sel.from
      ? editor.state.sliceDoc(sel.from, sel.to).slice(0, 120)
      : '';
    const list = state.docComments[docKey] ?? [];
    list.unshift({
      id: generateAuthoringId('cmt'),
      quote,
      text: '',
      createdAt: new Date().toISOString(),
      resolved: false,
    });
    state.docComments[docKey] = list;
    const s = state;
    void (async () => {
      await saveAuthoringState(folder, s);
      renderInspector();
    })();
  }, 'markedit-chrome-button markedit-chrome-action-button');
  body.appendChild(addCommentBtn);

  const comments = state?.docComments[docKey] ?? [];
  if (comments.length === 0) {
    createElement('div', 'sm-corkboard-card-path', body, authoringText('본문에 코멘트 마커를 남기지 않고 별도로 관리됩니다.', 'Comments are stored separately without modifying your Markdown.'));
    return;
  }
  for (const cmt of comments) {
    const card = createElement('div', `sm-inspector-card${cmt.resolved ? ' is-resolved' : ''}`, body);
    if (cmt.quote.length > 0) {
      const qEl = createElement('div', 'sm-inspector-quote', card, `"${cmt.quote}"`);
      qEl.style.cursor = 'pointer';
      qEl.addEventListener('click', () => jumpToQuote(cmt.quote));
    }
    const ta = createElement('textarea', 'sm-inspector-textarea', card);
    ta.style.minHeight = '54px';
    ta.value = cmt.text;
    ta.placeholder = authoringText('코멘트 내용…', 'Write a comment…');
    ta.addEventListener('blur', () => {
      cmt.text = ta.value;
      if (state !== null) {
        void saveAuthoringState(folder, state);
      }
    });
    const act = createElement('div', 'sm-corkboard-meta-row', card);
    act.appendChild(createButton(cmt.resolved ? authoringText('해제', 'Reopen') : authoringText('해결', 'Resolve'), () => {
      cmt.resolved = !cmt.resolved;
      if (state !== null) {
        const s = state;
        void (async () => {
          await saveAuthoringState(folder, s);
          renderInspector();
        })();
      }
    }, 'markedit-chrome-button'));
    act.appendChild(createButton(authoringText('삭제', 'Delete'), () => {
      if (state === null) {
        return;
      }
      state.docComments[docKey] = (state.docComments[docKey] ?? []).filter(c => c.id !== cmt.id);
      const s = state;
      void (async () => {
        await saveAuthoringState(folder, s);
        renderInspector();
      })();
    }, 'markedit-chrome-button'));
  }
}

export function toggleWritingInspector(): boolean {
  ensureAuthoringStyles(authoringCss);
  if (inspectorEl?.isConnected === true) {
    inspectorEl.remove();
    inspectorEl = null;
    return false;
  }

  const host = document.getElementById('markedit-app-layout') ?? document.body;
  const panel = createElement('aside', '', host);
  panel.id = INSPECTOR_ID;
  panel.setAttribute('aria-label', 'Writing Inspector');

  const head = createElement('div', 'sm-inspector-head', panel);
  createElement('span', '', head, authoringText('집필 인스펙터', 'Writing Inspector'));
  head.appendChild(createButton('✕', () => {
    void toggleWritingInspector();
  }, 'markedit-chrome-close-button'));

  const tabs = createElement('div', 'sm-inspector-tabs', panel);
  for (const t of [
    { id: 'doc', label: authoringText('문서 메모', 'Notes') },
    { id: 'project', label: authoringText('용어집', 'Glossary') },
    { id: 'comments', label: authoringText('코멘트', 'Comments') },
    { id: 'alternates', label: authoringText('대안', 'Takes') },
  ] as const) {
    const btn = createButton(t.label, () => {
      activeTab = t.id;
      renderInspector();
    }, `sm-inspector-tab${t.id === activeTab ? ' is-active' : ''}`);
    btn.dataset.tab = t.id;
    tabs.appendChild(btn);
  }

  createElement('div', 'sm-inspector-body', panel);
  inspectorEl = panel;

  if (!listenersBound) {
    listenersBound = true;
    onDocumentPathChange(() => {
      renderInspector();
    });
    window.addEventListener('markedit-language-changed', () => {
      renderInspector();
    });
    window.addEventListener('markedit-pdf-citation', (event: Event) => {
      const citation = (event as CustomEvent<{ citation?: string }>).detail.citation;
      if (typeof citation !== 'string' || citation.length === 0) {
        return;
      }
      const folder = currentAuthoringFolder();
      void (async () => {
        state = state ?? await loadAuthoringState(folder);
        state.projectNotes = state.projectNotes.trim().length > 0
          ? `${state.projectNotes.trim()}\n\n${citation}`
          : citation;
        await saveAuthoringState(folder, state);
        renderInspector();
      })();
    });
  }

  void (async () => {
    state = await loadAuthoringState(currentAuthoringFolder());
    renderInspector();
  })();
  return true;
}

export function openWritingInspectorTab(tab: 'doc' | 'project' | 'comments' | 'alternates'): void {
  activeTab = tab;
  if (inspectorEl?.isConnected !== true) {
    toggleWritingInspector();
  } else {
    renderInspector();
  }
}

export async function captureSelectionAsAlternateTake(): Promise<void> {
  const editor = tryGetEditor();
  let snippet = '';
  if (editor !== null) {
    const sel = editor.state.selection.main;
    if (sel.to > sel.from) {
      snippet = editor.state.sliceDoc(sel.from, sel.to);
    } else {
      const line = editor.state.doc.lineAt(sel.from);
      snippet = line.text;
    }
  }

  const folder = currentAuthoringFolder();
  const docKey = currentDocKey();
  state = state ?? await loadAuthoringState(folder);
  if (snippet.trim().length > 0) {
    const groups = state.docAlternates[docKey] ?? [];
    const now = new Date().toISOString();
    groups.unshift({
      id: generateAuthoringId('altgrp'),
      title: snippet.trim().slice(0, 28) + (snippet.trim().length > 28 ? '…' : ''),
      activeIndex: 1,
      takes: [
        { id: generateAuthoringId('take'), label: authoringText('안 1 (원본)', 'Take 1 (Orig)'), text: snippet, createdAt: now },
        { id: generateAuthoringId('take'), label: authoringText('안 2', 'Take 2'), text: snippet, createdAt: now },
      ],
    });
    state.docAlternates[docKey] = groups;
    await saveAuthoringState(folder, state);
  }
  activeTab = 'alternates';
  if (inspectorEl?.isConnected !== true) {
    toggleWritingInspector();
  }
  renderInspector();
}
