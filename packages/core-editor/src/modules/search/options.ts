export interface SearchSelectionRange {
  from: number;
  to: number;
}

export default interface SearchOptions {
  search: string;
  caseSensitive: boolean;
  diacriticInsensitive: boolean;
  wholeWord: boolean;
  literal: boolean;
  regexp: boolean;
  refocus: boolean;
  replace?: string;
  preserveCase?: boolean;
  inSelection?: boolean;
  selectionRanges?: SearchSelectionRange[];
}
