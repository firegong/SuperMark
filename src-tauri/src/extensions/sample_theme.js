/**
 * SuperMark Sample Dual-Mode Theme Extension (Light & Dark)
 * =========================================================
 * Place custom theme scripts named `supermark-theme-*.js` or `markedit-theme-*.js`
 * inside SuperMark's Extensions `scripts/` folder (Extensions -> Open Folder),
 * then pick the theme in Settings -> Editor -> Theme -> Extensions.
 *
 * View -> Light Mode / Dark Mode automatically switches between `light` and `dark`.
 */

MarkEdit.registerTheme({
  label: 'Sample Dual Theme',

  // Light Mode palette ("Warm Paper & Indigo")
  light: {
    colors: {
      background: '#faf8f2',
      text: '#1f2937',
      accent: '#3b5bdb',
      comment: '#6b7280',
      caret: '#3b5bdb',
      selection: '#dbe4ff',
      activeLine: '#ede9dc80',
      matchingBracket: '#c3fae880',
      lineNumber: '#9ca3af',
      searchMatch: '#ffe06680',
      selectionHighlight: '#bac8ff55',
      visibleSpace: '#cbd5e1',
      lighterBackground: '#f2efe6',
      bracketBorder: '#2b8a3e88',
    },
    highlights: [
      { tags: ['heading'], color: '#2b4acb', fontWeight: '700' },
      { tags: ['keyword', 'operator'], color: '#c92a2a' },
      { tags: ['string', 'escape'], color: '#2b8a3e' },
      { tags: ['function'], color: '#5f3dc4' },
      { tags: ['className', 'listMark'], color: '#d9480f' },
      { tags: ['comment'], color: '#6b7280', fontStyle: 'italic' },
      { tags: ['link', 'url'], color: '#1864ab' },
      { tags: ['quote'], color: '#2b8a3e', fontStyle: 'italic' },
    ],
    preview: {
      text: '#1f2937',
      secondaryText: '#6b7280',
      h1: '#2b4acb',
      h2: '#2b4acb',
      h3: '#364fc7',
      link: '#1c7ed6',
      codeText: '#1f2937',
      codeBackground: '#efeadd',
      codeBlockBackground: '#f4f0e6',
      blockquoteText: '#4b5563',
      blockquoteBorder: '#3b5bdb',
      blockquoteBackground: '#f3f1ea',
      tableBorder: '#dcd6c8',
      tableHeaderBackground: '#efeadd',
      tableHeaderText: '#1f2937',
      tableStripe: '#f6f3eb',
      hr: '#dcd6c8',
      mark: '#fff3bf',
    },
  },

  // Dark Mode palette ("Midnight Slate & Sky")
  dark: {
    colors: {
      background: '#111622',
      text: '#e2e8f0',
      accent: '#74c0fc',
      comment: '#7c8ba1',
      caret: '#74c0fc',
      selection: '#26436e',
      activeLine: '#1b233680',
      matchingBracket: '#38d9a940',
      lineNumber: '#56647a',
      searchMatch: '#ffd43b55',
      selectionHighlight: '#4dabf733',
      visibleSpace: '#3b4861',
      lighterBackground: '#182032',
      bracketBorder: '#38d9a999',
    },
    highlights: [
      { tags: ['heading'], color: '#74c0fc', fontWeight: '700' },
      { tags: ['keyword', 'operator'], color: '#ff8787' },
      { tags: ['string', 'escape'], color: '#8ce99a' },
      { tags: ['function'], color: '#b197fc' },
      { tags: ['className', 'listMark'], color: '#ffa94d' },
      { tags: ['comment'], color: '#7c8ba1', fontStyle: 'italic' },
      { tags: ['link', 'url'], color: '#74c0fc' },
      { tags: ['quote'], color: '#8ce99a', fontStyle: 'italic' },
    ],
    preview: {
      text: '#e2e8f0',
      secondaryText: '#94a3b8',
      h1: '#74c0fc',
      h2: '#74c0fc',
      h3: '#a5d8ff',
      link: '#74c0fc',
      codeText: '#e2e8f0',
      codeBackground: '#1f293d',
      codeBlockBackground: '#182032',
      blockquoteText: '#cbd5e1',
      blockquoteBorder: '#4dabf7',
      blockquoteBackground: '#161e2e',
      tableBorder: '#2a364d',
      tableHeaderBackground: '#1d273b',
      tableHeaderText: '#e2e8f0',
      tableStripe: '#161d2c',
      hr: '#2a364d',
      mark: '#3d3114',
    },
  },
});
