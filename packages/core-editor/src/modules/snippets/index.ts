import { EditorSelection } from '@codemirror/state';
import insertSnippet from './insertSnippet';

export function insertHyperLink(title: string, url: string, prefix = '') {
  const editor = window.editor;
  const main = editor.state.selection.main;
  if (!main.empty) {
    const selected = editor.state.sliceDoc(main.from, main.to);
    const trimmed = selected.trim();
    if (/^https?:\/\/\S+$/i.test(trimmed)) {
      const insert = `${prefix}[${title}](${trimmed})`;
      const titleFrom = main.from + prefix.length + 1;
      editor.dispatch({
        changes: { from: main.from, to: main.to, insert },
        selection: EditorSelection.range(titleFrom, titleFrom + title.length),
      });
    } else {
      const insert = `${prefix}[${selected}](${url})`;
      const urlFrom = main.from + prefix.length + 1 + selected.length + 2;
      editor.dispatch({
        changes: { from: main.from, to: main.to, insert },
        selection: EditorSelection.range(urlFrom, urlFrom + url.length),
      });
    }
    editor.focus();
    return;
  }

  insertSnippet(`${prefix}[#{${title}}](#{${url}})`);
}

export function insertTable(columnName: string, itemName: string) {
  // It's merely a trivial approach,
  // we don't want to spend time improving it,
  // using tables in Markdown can hardly be great.
  //
  // Let's just use this as a hint for those who are not familiar with the syntax.
  insertSnippet([
    `| #{${columnName} 1} | #{${columnName} 2} | #{${columnName} 3} |`,
    '|:----|:---:|:---:|',
    `| #{${itemName} 1} | #{${itemName} 2} | #{${itemName} 3} |`,
    `| #{${itemName} 4} | #{${itemName} 5} | #{${itemName} 6} |`,
  ].join(window.editor.state.lineBreak));
}
