import { SearchQuery } from '@codemirror/search';
import { applyPreserveCase } from './preserveCase';

export interface QueryMatch {
  from: number;
  to: number;
  match?: RegExpExecArray;
}

/**
 * Expands VS Code-style replacements (`$0`, `$1`, `$&`, `$$`, `\n`, `\r`, `\t`, `\\`) and
 * optionally preserves the casing pattern of `matchedText`.
 */
export function expandReplacement(
  query: SearchQuery,
  result: QueryMatch,
  matchedText: string,
  preserveCase = false,
): string {
  let replacement = query.replace;
  if (!query.literal) {
    replacement = replacement.replace(/\\([nrt\\])/g, (_match, character: string) => {
      if (character === 'n') {
        return '\n';
      }
      if (character === 'r') {
        return '\r';
      }
      if (character === 't') {
        return '\t';
      }
      return '\\';
    });
  }

  if (query.regexp) {
    replacement = replacement.replace(/\$([$&]|\d+)/g, (whole, group: string) => {
      if (group === '&') {
        return result.match?.[0] ?? whole;
      }
      if (group === '$') {
        return '$';
      }
      for (let length = group.length; length > 0; length -= 1) {
        const index = Number(group.slice(0, length));
        if (index >= 0 && index < (result.match?.length ?? 0)) {
          return (result.match?.[index] ?? '') + group.slice(length);
        }
      }
      return whole;
    });
  }

  return preserveCase ? applyPreserveCase(matchedText, replacement) : replacement;
}
