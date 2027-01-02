import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import {
  authoringText,
  ensureAuthoringStateLoaded,
  getCachedAuthoringState,
} from './authoringStore';

const TERM_PREFIX_REGEX = /[가-힣A-Za-z0-9_-]+$/;
const VALID_FOR_REGEX = /^[가-힣A-Za-z0-9_-]*$/;

export const glossaryCompletion = {
  autocomplete: (context: CompletionContext): CompletionResult | null => {
    const match = context.matchBefore(TERM_PREFIX_REGEX);
    if (match === null || match.text.length === 0) {
      return null;
    }

    const state = getCachedAuthoringState();
    if (state.glossary.length === 0) {
      void ensureAuthoringStateLoaded();
      return null;
    }

    const needle = match.text.toLowerCase();
    const startsWith: Completion[] = [];
    const contains: Completion[] = [];

    for (const entry of state.glossary) {
      const term = entry.term.trim();
      if (term.length === 0) {
        continue;
      }
      const lower = term.toLowerCase();
      if (!lower.includes(needle)) {
        continue;
      }
      const item: Completion = {
        label: term,
        detail: entry.note.trim().length > 0 ? entry.note.trim() : authoringText('용어집', 'Glossary'),
        type: 'keyword',
        boost: lower.startsWith(needle) ? 20 : 10,
      };
      if (lower.startsWith(needle)) {
        startsWith.push(item);
      } else {
        contains.push(item);
      }
    }

    const options = [...startsWith, ...contains];
    if (options.length === 0) {
      return null;
    }

    return {
      from: match.from,
      options,
      validFor: VALID_FOR_REGEX,
    };
  },
};
