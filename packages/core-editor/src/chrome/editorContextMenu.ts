export function setupEditorContextMenu(): void {
  const editorEl = document.getElementById('editor');
  if (editorEl === null) {
    return;
  }

  const view = () => window.editor;

  const wrapSelection = (before: string, after: string = before): void => {
    const v = view();
    const { from, to } = v.state.selection.main;
    const selected = v.state.sliceDoc(from, to);
    v.dispatch({ changes: { from, to, insert: `${before}${selected}${after}` } });
  };

  const insertAtLineStart = (prefix: string): void => {
    const v = view();
    const { from } = v.state.selection.main;
    const line = v.state.doc.lineAt(from);
    v.dispatch({ changes: { from: line.from, to: line.from, insert: prefix } });
  };

  const insertText = (text: string): void => {
    const v = view();
    const { from, to } = v.state.selection.main;
    v.dispatch({ changes: { from, to, insert: text } });
  };

  editorEl.addEventListener('contextmenu', (event: MouseEvent) => {
    event.preventDefault();

    const show = (window as unknown as { MarkEdit?: { showContextMenu?: (items: unknown[], location?: { x: number; y: number }) => void } }).MarkEdit?.showContextMenu;
    if (typeof show !== 'function') {
      return;
    }

    const items = [
      { title: 'Cut', action: () => document.execCommand('cut') },
      { title: 'Copy', action: () => document.execCommand('copy') },
      { title: 'Paste', action: () => document.execCommand('paste') },
      { title: 'Select All', action: () => {
        const v = view();
        v.dispatch({ selection: { anchor: 0, head: v.state.doc.length } });
      } },
      { title: '', separator: true },
      { title: 'Bold', key: 'B', modifiers: ['CmdOrCtrl'], action: () => wrapSelection('**') },
      { title: 'Italic', key: 'I', modifiers: ['CmdOrCtrl'], action: () => wrapSelection('*') },
      { title: 'Code', action: () => wrapSelection('`') },
      { title: 'Link', action: () => wrapSelection('[', '](url)') },
      { title: '', separator: true },
      { title: 'Heading', action: () => insertAtLineStart('# ') },
      { title: 'Bullet List', action: () => insertAtLineStart('- ') },
      { title: 'Quote', action: () => insertAtLineStart('> ') },
      { title: 'Insert Text', action: () => insertText('') },
    ];

    show(items, { x: event.clientX, y: event.clientY });
  });
}
