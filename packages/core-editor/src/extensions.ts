import {
  EditorView,
  highlightSpecialChars,
  drawSelection,
  dropCursor,
  rectangularSelection,
  crosshairCursor,
  highlightActiveLineGutter,
  keymap,
} from '@codemirror/view';

import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { LanguageDescription, LanguageSupport, indentUnit as indentUnitFacet, indentOnInput, bracketMatching, foldKeymap } from '@codemirror/language';
import { yamlFrontmatter as frontMatter } from '@codemirror/lang-yaml';
import { defaultKeymap } from '@codemirror/commands';
import { highlightSelectionMatches, search } from '@codemirror/search';
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { html as bundledHTML } from '@codemirror/lang-html';
import { history, historyKeymap } from './@vendor/commands/history';

import { loadTheme } from './styling/themes';
import { classHighlighters, markdownExtensions, markdownExtendedData, renderExtensions, actionExtensions } from './styling/markdown';
import { lineIndicatorLayer } from './styling/nodes/line';
import { linkStyles } from './styling/nodes/link';
import { selectedLinesDecoration } from './styling/nodes/selection';
import { invisiblesExtension } from './styling/nodes/invisible';
import { paragraphIndentStyle, lineIndentStyle } from './styling/nodes/indent';
import { gutterExtensions } from './styling/nodes/gutter';
import { gitDiffGutterExtension } from './chrome/gitDiffGutter';
import { IndentBehavior } from './config';
import { bundledLanguages } from './languages';
import { streamCodeLanguages, streamLanguage } from './codeLanguages';
import { isMarkdownFilePath, previewCodeLanguageForPath } from './common/documentKind';
import { getDocumentPath, onDocumentPathChange } from './common/documentPath';
import { editingState } from './common/store';
import { playSystemBeep } from './common/utils';
import { livePreviewExtension, reconfigureLivePreviewForDocument } from './chrome/liveEditorPreview';
import { glossaryCompletion } from './chrome/authoring/glossaryCompletion';
import { readAloudHighlightExtension } from './chrome/authoring/readAloudBar';
import { revisionModeExtension } from './chrome/authoring/revisionModeExtension';
import { styleCheckExtension } from './chrome/authoring/styleCheckExtension';
import { posHighlightExtension } from './chrome/authoring/posHighlightExtension';

import { isActive as isWritingToolsActive } from './modules/writingTools';
import { localizePhrases } from './modules/localization';
import { indentationKeymap } from './modules/indentation';
import { filterTransaction, wordTokenizer, observeChanges, interceptInputs } from './modules/input';
import { smartQuotesHandler } from './modules/smartQuotes';
import { autoArrowsHandler } from './modules/autoArrows';
import { pasteImageHandler } from './modules/input/pasteImage';
import { pasteTableHandler } from './modules/input/pasteTable';
import { smartPasteHandler } from './modules/input/smartPaste';
import { customizedCommandsKeymap, emojiDeletionKeymap } from './modules/commands';
import { tableKeymap } from './modules/commands/tableCommands';
import { autocompleteExtensions, standardLinkCompletion, referenceLinkCompletion, wordCompletion } from './modules/completion';
import { citationCompletion } from './modules/completion/citationCompletion';
import { slashCommandCompletion } from './modules/completion/slashCommands';
import { tocKeymap } from './modules/toc';
import { userExtensions, userMarkdownConfigs, userCodeLanguages, userHTMLLanguage } from './api/methods';

const theme = new Compartment;
const readOnly = new Compartment;
const gutters = new Compartment;
const invisibles = new Compartment;
const activeLine = new Compartment;
const selectedLines = new Compartment;
const lineWrapping = new Compartment;
const lineEndings = new Compartment;
const indentUnit = new Compartment;
const selectionHighlight = new Compartment;
const autoCharacterPairs = new Compartment;
const extensionConfigurator = new Compartment;
const markdownConfigurator = new Compartment;
const markdownDecorations = new Compartment;

window.dynamics = {
  theme,
  readOnly,
  gutters,
  invisibles,
  activeLine,
  selectedLines,
  lineWrapping,
  lineEndings,
  indentUnit,
  selectionHighlight,
  autoCharacterPairs,
  extensionConfigurator,
  markdownConfigurator,
  markdownDecorations,
};

export function extensions(options: { lineBreak?: string }) {
  return [
    // Extensions created by user scripts
    extensionConfigurator.of(userExtensions()),

    // Read-only
    readOnly.of(window.config.readOnlyMode ? [EditorView.editable.of(false), EditorState.readOnly.of(true)] : []),
    EditorState.transactionFilter.of(tr => filterTransaction(tr)),

    // Basic
    highlightSpecialChars(),
    history({
      newGroupDelay: window.config.undoGroupingInterval ?? 300,
      ignoreBeforeInput: () => isWritingToolsActive(),
      onCommandFailed: () => playSystemBeep('Failed to move history'),
    }),
    drawSelection({ cursorBlinkRate: 1000 }),
    dropCursor(),
    EditorState.allowMultipleSelections.of(true),
    indentUnit.of(window.config.indentUnit !== undefined ? indentUnitFacet.of(window.config.indentUnit) : []),
    indentOnInput(),
    bracketMatching(),
    autoCharacterPairs.of(window.config.autoCharacterPairs ? closeBrackets() : []),
    rectangularSelection(),
    crosshairCursor(),
    activeLine.of(window.config.showActiveLineIndicator && !editingState.hasSelection ? lineIndicatorLayer : []),
    highlightActiveLineGutter(),
    selectionHighlight.of(highlightSelectionMatches()),
    localizePhrases(),

    // Line behaviors
    lineEndings.of(options.lineBreak !== undefined ? EditorState.lineSeparator.of(options.lineBreak) : []),
    gutters.of(window.config.showLineNumbers ? gutterExtensions : []),
    gitDiffGutterExtension(),
    ...(__ENABLE_MANUSCRIPT_COMPILE__ ? [revisionModeExtension(), readAloudHighlightExtension(), styleCheckExtension(), posHighlightExtension()] : []),
    lineWrapping.of(window.config.lineWrapping ? EditorView.lineWrapping : []),
    indentBehaviorExtension(),

    // Search
    search({
      createPanel() {
        class DummyPanel { dom = document.createElement('span'); }
        return new DummyPanel();
      },
    }),

    // Keymap
    tableKeymap,
    keymap.of([
      // CodeMirror built-in
      //
      // Order matters
      ...closeBracketsKeymap,
      ...emojiDeletionKeymap,
      ...defaultKeymap.filter(keymap => {
        // We use cmd-i to toggle italic
        if (keymap.key === 'Mod-i') {
          return false;
        }

        // We use customizedCommandsKeymap instead
        if (['Mod-/', 'PageUp', 'PageDown'].includes(keymap.key ?? '')) {
          return false;
        }

        return true;
      }),
      ...historyKeymap,
      ...foldKeymap,

      // MarkEdit customized
      //
      // By default CodeMirror disables tab (character) insertion (https://codemirror.net/examples/tab/),
      // however, MarkEdit runs on a WebView instead of browsers, we do want to bind the tab key.
      ...indentationKeymap,
      ...tocKeymap,
      ...customizedCommandsKeymap,
    ]),

    // Document language & Markdown-only decorations (disabled for plain-text / source files)
    markdownConfigurator.of(markdownConfigurationsForPath(getDocumentPath())),

    // Enable autocomplete from language data
    autocompleteExtensions,
    EditorState.languageData.of(() => [wordCompletion]),
    ...(__ENABLE_MANUSCRIPT_COMPILE__ ? [EditorState.languageData.of(() => [glossaryCompletion])] : []),

    // Styling
    classHighlighters,
    theme.of(loadTheme(window.config.theme)),
    markdownDecorations.of(markdownDecorationsForPath(getDocumentPath())),
    invisibles.of(invisiblesExtension(window.config.invisiblesBehavior, editingState.hasSelection)), // Must after actionExtensions to have line breaks at the end
    selectedLines.of(window.config.focusMode ? selectedLinesDecoration : []),

    // Optional rendering of tables, math, diagrams… inside the editor (off by default)
    livePreviewExtension(),

    // Input handling
    wordTokenizer(),
    interceptInputs(),
    observeChanges(),
    pasteTableHandler,
    pasteImageHandler,
    smartPasteHandler,
    smartQuotesHandler,
    autoArrowsHandler,

    // Accessibility
    EditorView.contentAttributes.of({
      'role': 'textbox',
      'aria-multiline': 'true',
    }),
  ];
}

export function markdownConfigurations() {
  // Both instances come from one module, they share the language data that drives completion
  const html = userHTMLLanguage() ?? bundledHTML;
  const content = markdown({
    base: markdownLanguage,
    codeLanguages: [
      ...bundledLanguages(html()),
      ...userCodeLanguages(),
      // After the extension's languages, which are more precise when installed.
      ...streamCodeLanguages(),
    ],
    extensions: [
      ...markdownExtensions,
      ...userMarkdownConfigs(),
    ],
    completeHTMLTags: false,
    htmlTagLanguage: html({ matchClosingTags: false }),
  });

  return [
    frontMatter({ content }),
    markdownLanguage.data.of(markdownExtendedData),
    markdownLanguage.data.of(standardLinkCompletion),
    markdownLanguage.data.of(referenceLinkCompletion),
    markdownLanguage.data.of(slashCommandCompletion),
    markdownLanguage.data.of(citationCompletion),
  ];
}

function nonMarkdownLanguageExtension(filePath: string | null): Extension {
  const lang = previewCodeLanguageForPath(filePath);
  if (lang === null || lang === 'text') {
    return [];
  }
  const userMatch = LanguageDescription.matchLanguageName(userCodeLanguages(), lang, true);
  if (userMatch?.support !== undefined) {
    return userMatch.support;
  }
  const stream = streamLanguage(lang);
  return stream === undefined ? [] : new LanguageSupport(stream);
}

export function markdownConfigurationsForPath(filePath: string | null = getDocumentPath()): Extension {
  return isMarkdownFilePath(filePath)
    ? markdownConfigurations()
    : nonMarkdownLanguageExtension(filePath);
}

export function markdownDecorationsForPath(filePath: string | null = getDocumentPath()): Extension {
  return isMarkdownFilePath(filePath)
    ? [renderExtensions, actionExtensions, linkStyles]
    : [];
}

onDocumentPathChange(filePath => {
  const editor = window.editor as typeof window.editor | undefined;
  if (editor !== undefined && typeof editor.dispatch === 'function') {
    editor.dispatch({
      effects: [
        markdownConfigurator.reconfigure(markdownConfigurationsForPath(filePath)),
        markdownDecorations.reconfigure(markdownDecorationsForPath(filePath)),
      ],
    });
    editor.contentDOM.dataset.language = previewCodeLanguageForPath(filePath) ?? 'markdown';
  }
  reconfigureLivePreviewForDocument();
});

function indentBehaviorExtension() {
  switch (window.config.indentBehavior) {
    case IndentBehavior.never: return [];
    case IndentBehavior.paragraph: return paragraphIndentStyle;
    case IndentBehavior.line: return lineIndentStyle;
    default: return [];
  }
}
