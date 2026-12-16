import { EditorColors, EditorTheme } from '../types';
import { buildTheme } from '../builder';
import { highlight } from './solarized-light';

const palette = {
  gray: '#073642',
  grass: '#9eb314',
  green: '#3bc4b8',
  red: '#f47673',
  yellow: '#cca01d',
  cyan: '#3bc4b8',
  orange: '#eb7847',
  magenta: '#f26eb0',
};

const colors: EditorColors = {
  accent: '#4aa8eb',
  text: '#93a1a1',
  comment: '#8d9ea0',
  background: '#002b36',
  caret: '#93a1a1',
  selection: palette.gray,
  activeLine: palette.gray,
  matchingBracket: '#083d3d',
  lineNumber: '#7e9396',
  searchMatch: '#3f2d14',
  selectionHighlight: '#005a6faa',
  visibleSpace: '#93a1a180',
  lighterBackground: '#93a1a11a',
  bracketBorder: '#888888',
};

function theme() {
  return buildTheme(colors, 'dark');
}

export default function SolarizedDark(): EditorTheme {
  return {
    colors,
    extension: [theme(), highlight(palette, colors)],
  };
}

export { colors };
