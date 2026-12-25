import {
  toggleBlockquote,
  toggleBold,
  toggleBullet,
  toggleHeading,
  toggleHighlight,
  toggleInlineCode,
  toggleItalic,
  toggleStrikethrough,
  toggleTodo,
} from '../modules/commands';
import { insertHyperLink } from '../modules/snippets';

export function setupEditorContextMenu(): void {
  const editorEl = document.getElementById('editor');
  if (editorEl === null) {
    return;
  }

  const view = () => window.editor;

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
      { title: 'Bold', key: 'B', modifiers: ['CmdOrCtrl'], action: () => toggleBold() },
      { title: 'Italic', key: 'I', modifiers: ['CmdOrCtrl'], action: () => toggleItalic() },
      { title: 'Strikethrough', action: () => toggleStrikethrough() },
      { title: 'Highlight', action: () => toggleHighlight() },
      { title: 'Code', action: () => toggleInlineCode() },
      { title: 'Link', key: 'K', modifiers: ['CmdOrCtrl'], action: () => insertHyperLink('Link', 'https://') },
      { title: '', separator: true },
      { title: 'Heading', action: () => toggleHeading(1) },
      { title: 'Bullet List', action: () => toggleBullet() },
      { title: 'Task List', action: () => toggleTodo() },
      { title: 'Quote', action: () => toggleBlockquote() },
      { title: '', separator: true },
      { title: 'Mark as Next Read (다음 읽을 곳)', action: () => { void window.chromeUI?.markReadingPosition?.(); } },
      { title: 'Bookmark / Tag…', action: () => window.chromeUI?.openBookmarkPicker?.() },
    ];

    show(items, { x: event.clientX, y: event.clientY });
  });
}
