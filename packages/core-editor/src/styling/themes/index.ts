import { buildTheme, buildHighlight, tags } from '../builder';
import { EditorColors, EditorTheme } from '../types';
import { CustomThemeVariant, getActiveCustomThemeVariant } from '../../chrome/themeExtensions';
import { isDarkThemeId } from '../../chrome/themePairs';

import SuperMarkLight, { colors as supermarkLightColors } from './supermark-light';
import SuperMarkDark, { colors as supermarkDarkColors } from './supermark-dark';

const themes: { [key: string]: (() => EditorTheme) | undefined } = {
  'supermark-light': SuperMarkLight,
  'supermark-dark': SuperMarkDark,
};

const TAG_MAP: Record<string, typeof tags.keyword | (typeof tags.keyword)[] | undefined> = {
  keyword: [tags.keyword, tags.modifier],
  operator: [tags.operator, tags.operatorKeyword],
  literal: [tags.literal, tags.inserted, tags.tagName],
  deleted: [tags.deleted, tags.macroName],
  className: [tags.className, tags.definition(tags.propertyName), tags.definition(tags.typeName)],
  listMark: [tags.listMark, tags.codeInfo],
  function: [tags.function(tags.variableName), tags.function(tags.propertyName)],
  comment: [tags.meta, tags.comment],
  string: [tags.string, tags.regexp, tags.special(tags.string)],
  escape: tags.escape,
  link: tags.link,
  url: [tags.url, tags.linkMark, tags.propertyName],
  quote: [tags.quote, tags.quoteMark],
  heading: tags.heading,
  emphasis: tags.emphasis,
  strong: tags.strong,
  monospace: tags.monospace,
  strikethrough: tags.strikethrough,
};

function resolveHighlightTags(names: string[]) {
  return names.flatMap(name => {
    const mapped = TAG_MAP[name];
    if (mapped !== undefined) {
      return Array.isArray(mapped) ? mapped : [mapped];
    }
    const direct = (tags as unknown as Record<string, typeof tags.keyword | undefined>)[name];
    return direct !== undefined ? [direct] : [];
  });
}

function buildCustomTheme(variant: CustomThemeVariant, scheme: 'light' | 'dark'): EditorTheme {
  const baseColors = scheme === 'dark' ? supermarkDarkColors : supermarkLightColors;
  const colors: EditorColors = {
    ...baseColors,
    ...variant.colors,
  };

  const specs = (variant.highlights ?? []).flatMap(rule => {
    const resolved = resolveHighlightTags(rule.tags);
    if (resolved.length === 0) {
      return [];
    }
    return [{
      tag: resolved,
      ...(rule.color !== undefined ? { color: rule.color } : {}),
      ...(rule.fontStyle !== undefined ? { fontStyle: rule.fontStyle } : {}),
      ...(rule.fontWeight !== undefined ? { fontWeight: rule.fontWeight } : {}),
    }];
  });

  const fallbackTheme = scheme === 'dark' ? SuperMarkDark() : SuperMarkLight();
  return {
    colors,
    extension: specs.length > 0
      ? [buildTheme(colors, scheme), buildHighlight(colors, specs, scheme)]
      : [buildTheme(colors, scheme), fallbackTheme.extension],
  };
}

export function loadTheme(name: string): EditorTheme {
  const scheme: 'light' | 'dark' = isDarkThemeId(name) ? 'dark' : 'light';
  const customVariant = getActiveCustomThemeVariant(scheme);
  if (customVariant !== undefined) {
    return buildCustomTheme(customVariant, scheme);
  }
  return (themes[name] ?? (scheme === 'dark' ? SuperMarkDark : SuperMarkLight))();
}

export type { EditorTheme };
