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
import { t } from './i18n';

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
      { title: t('Cut'), action: () => document.execCommand('cut') },
      { title: t('Copy'), action: () => document.execCommand('copy') },
      { title: t('Paste'), action: () => document.execCommand('paste') },
      { title: t('Select All'), action: () => {
        const v = view();
        v.dispatch({ selection: { anchor: 0, head: v.state.doc.length } });
      } },
      { title: '', separator: true },
      { title: t('Bold'), key: 'B', modifiers: ['CmdOrCtrl'], action: () => toggleBold() },
      { title: t('Italic'), key: 'I', modifiers: ['CmdOrCtrl'], action: () => toggleItalic() },
      { title: t('Strikethrough'), action: () => toggleStrikethrough() },
      { title: t('Highlight'), action: () => toggleHighlight() },
      { title: t('Code'), action: () => toggleInlineCode() },
      { title: t('Link'), key: 'K', modifiers: ['CmdOrCtrl'], action: () => insertHyperLink('Link', 'https://') },
      { title: '', separator: true },
      { title: t('Heading'), action: () => toggleHeading(1) },
      { title: t('Bullet List'), action: () => toggleBullet() },
      { title: t('Task List'), action: () => toggleTodo() },
      { title: t('Quote'), action: () => toggleBlockquote() },
      { title: '', separator: true },
      { title: t('Mark as Next Read'), action: () => { void window.chromeUI?.markReadingPosition?.(); } },
      { title: t('Bookmark / Tag…'), action: () => window.chromeUI?.openBookmarkPicker?.() },
    ];

    show(items, { x: event.clientX, y: event.clientY });
  });
}
