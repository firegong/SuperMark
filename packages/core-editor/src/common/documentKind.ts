const MARKDOWN_EXTENSIONS = new Set([
  'md',
  'markdown',
  'mdown',
  'mkd',
  'mkdn',
  'textbundle',
  'textpack',
]);

const EXTENSION_LANGUAGE_MAP: Record<string, string> = {
  // Plain text & tabular logs
  txt: 'text',
  text: 'text',
  log: 'text',
  csv: 'text',
  tsv: 'text',

  // Systems & compiled languages
  rs: 'rust',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  hh: 'cpp',
  hxx: 'cpp',
  ino: 'cpp',
  cs: 'csharp',
  go: 'go',
  java: 'java',
  kt: 'kotlin',
  kts: 'kotlin',
  scala: 'scala',
  sc: 'scala',
  m: 'objective-c',
  mm: 'objective-c',
  swift: 'swift',
  dart: 'dart',
  d: 'd',
  f90: 'fortran',
  f95: 'fortran',
  pas: 'pascal',
  v: 'verilog',
  sv: 'verilog',
  vhd: 'vhdl',
  vhdl: 'vhdl',

  // Scripting & dynamic languages
  py: 'python',
  pyw: 'python',
  pyi: 'python',
  py3: 'python',
  gyp: 'python',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  rb: 'ruby',
  php: 'php',
  lua: 'lua',
  pl: 'perl',
  pm: 'perl',
  r: 'r',
  jl: 'julia',
  hs: 'haskell',
  erl: 'erlang',
  elm: 'elm',
  clj: 'clojure',
  cljs: 'clojure',
  edn: 'clojure',
  lisp: 'lisp',
  el: 'lisp',
  rkt: 'scheme',
  ml: 'ocaml',
  fs: 'fsharp',
  tcl: 'tcl',

  // Shell, SQL, web & config
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  ksh: 'shell',
  fish: 'shell',
  ps1: 'powershell',
  psm1: 'powershell',
  sql: 'sql',
  json: 'json',
  jsonc: 'json',
  json5: 'json',
  geojson: 'json',
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'toml',
  ini: 'ini',
  cfg: 'ini',
  conf: 'ini',
  properties: 'ini',
  env: 'ini',
  html: 'html',
  htm: 'html',
  xhtml: 'html',
  vue: 'html',
  svelte: 'html',
  xml: 'xml',
  svg: 'xml',
  plist: 'xml',
  xsl: 'xml',
  xslt: 'xml',
  xaml: 'xml',
  csproj: 'xml',
  css: 'css',
  scss: 'scss',
  less: 'less',
  sass: 'sass',
  cmake: 'cmake',
  proto: 'protobuf',
  diff: 'diff',
  patch: 'diff',
  tex: 'latex',
};

const SPECIAL_BASENAME_LANGUAGE_MAP: Record<string, string> = {
  dockerfile: 'dockerfile',
  containerfile: 'dockerfile',
  makefile: 'cmake',
  'cmakelists.txt': 'cmake',
  '.gitignore': 'ini',
  '.gitattributes': 'ini',
  '.editorconfig': 'ini',
  '.env': 'ini',
  '.bashrc': 'shell',
  '.zshrc': 'shell',
  '.bash_profile': 'shell',
  '.profile': 'shell',
  'cargo.lock': 'toml',
  gemfile: 'ruby',
  rakefile: 'ruby',
  podfile: 'ruby',
  license: 'text',
  readme: 'text',
  changelog: 'text',
  notice: 'text',
  authors: 'text',
};

function basenameOf(filePath: string): string {
  return filePath.split(/[\\/]/).pop()?.trim() ?? '';
}

function extensionOf(basename: string): string {
  const dot = basename.lastIndexOf('.');
  if (dot <= 0 || dot === basename.length - 1) {
    return '';
  }
  return basename.slice(dot + 1).toLowerCase();
}

/**
 * True when `filePath` should be edited and previewed as Markdown.
 * Untitled buffers (`null` or empty path) default to Markdown.
 */
export function isMarkdownFilePath(filePath: string | null | undefined): boolean {
  if (filePath === null || filePath === undefined || filePath.trim() === '') {
    return true;
  }
  const base = basenameOf(filePath);
  if (base === '') {
    return true;
  }
  const ext = extensionOf(base);
  return MARKDOWN_EXTENSIONS.has(ext);
}

/**
 * True when `filePath` points to a PDF document (`.pdf`, case-insensitive).
 * Note: `isSupportedDocumentPath` intentionally remains `false` for PDFs because they are
 * opened in the read-only PDF viewer tab rather than the text editor.
 */
export function isPdfFilePath(filePath: string | null | undefined): boolean {
  if (filePath === null || filePath === undefined || filePath.trim() === '') {
    return false;
  }
  const base = basenameOf(filePath);
  return extensionOf(base) === 'pdf';
}

export const IMAGE_FILE_EXTENSIONS = new Set<string>([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'svg',
  'bmp',
  'ico',
  'avif',
  'tif',
  'tiff',
]);

const IMAGE_MIME_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  avif: 'image/avif',
  tif: 'image/tiff',
  tiff: 'image/tiff',
};

/**
 * True when `filePath` points to a viewable raster or SVG image file.
 * Note: `isSupportedDocumentPath` intentionally remains `false` for images because they are
 * opened in the read-only Image Viewer tab rather than loaded as UTF-8 text.
 */
export function isImageFilePath(filePath: string | null | undefined): boolean {
  if (filePath === null || filePath === undefined || filePath.trim() === '') {
    return false;
  }
  const base = basenameOf(filePath);
  return IMAGE_FILE_EXTENSIONS.has(extensionOf(base));
}

/**
 * Returns the MIME type for a supported image path, defaulting to `application/octet-stream`.
 */
export function imageMimeTypeForPath(filePath: string | null | undefined): string {
  if (filePath === null || filePath === undefined || filePath.trim() === '') {
    return 'application/octet-stream';
  }
  const ext = extensionOf(basenameOf(filePath));
  return IMAGE_MIME_TYPES[ext] ?? 'application/octet-stream';
}

/**
 * True when `filePath` is an editable Markdown, plain-text, or source-code file that SuperMark
 * can open in the editor (and should be selectable in the sidebar file tree).
 */
export function isSupportedDocumentPath(filePath: string | null | undefined): boolean {
  if (filePath === null || filePath === undefined || filePath.trim() === '') {
    return false;
  }
  const base = basenameOf(filePath);
  if (base === '') {
    return false;
  }
  const lowerBase = base.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(SPECIAL_BASENAME_LANGUAGE_MAP, lowerBase)) {
    return true;
  }
  const ext = extensionOf(base);
  if (ext === '') {
    return false;
  }
  return MARKDOWN_EXTENSIONS.has(ext)
    || Object.prototype.hasOwnProperty.call(EXTENSION_LANGUAGE_MAP, ext);
}

/**
 * Language identifier to use in Markdown View / Preview for non-Markdown text and source files,
 * or `null` when `filePath` should render as Markdown.
 */
export function previewCodeLanguageForPath(filePath: string | null | undefined): string | null {
  if (isMarkdownFilePath(filePath) || filePath === null || filePath === undefined) {
    return null;
  }
  const base = basenameOf(filePath);
  const lowerBase = base.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(SPECIAL_BASENAME_LANGUAGE_MAP, lowerBase)) {
    return SPECIAL_BASENAME_LANGUAGE_MAP[lowerBase];
  }
  const ext = extensionOf(base);
  if (ext !== '' && Object.prototype.hasOwnProperty.call(EXTENSION_LANGUAGE_MAP, ext)) {
    return EXTENSION_LANGUAGE_MAP[ext];
  }
  return ext !== '' ? ext : 'text';
}
