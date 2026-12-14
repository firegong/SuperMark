# Large Document Rendering Performance

- **Document ID**: `PERF-001`
- **Date**: 2026-12-10
- **Status**: Phase 1 (block cache) & Phase 2 (DOM patching + delegated preview listeners) implemented
- **Scope**: Rendering of very large Markdown documents (`SuperMark Format` engine used by split preview and Markdown View)

## 1. Current State

### 1.1 Measured throughput

`superMarkdownEngine.render()` on a document made of `line\n` repetitions, measured in the Jest/jsdom
environment after a warm-up render:

| Input | Size | Time |
| :--- | ---: | ---: |
| 1,250 lines | 6 KB | 4 ms |
| 5,000 lines | 25 KB | 16 ms |
| 10,000 lines | 50 KB | 43 ms |
| 20,000 lines | 100 KB | 122 ms |
| 50,000 lines | 250 KB | 3,200 ms |

The effective throughput drops to roughly **0.08 MB/s** at 250 KB. For comparison, native streaming
parsers in Rust/C reach 100–300 MB/s (see §2.3), so there is a large constant-factor gap and a further
superlinear degradation caused by allocation and GC pressure on multi-megabyte intermediate strings.

### 1.2 Where the cost goes

- `packages/core-editor/src/chrome/markdownPreview.ts` (`updateContent`) debounces editor changes by
  50 ms and then renders the **entire document synchronously on the main thread** and replaces the
  preview with `body.innerHTML = …`.
- `renderBlocksAtDepth` (`formats/markdownSuperSet/blocks.ts`) tries roughly fifteen block parsers per
  line (tables, fenced code, math, fenced divs, HTML, blockquotes, lists, …), so every ordinary line pays
  a large constant cost.
- `toLines` splits the document and allocates one `SourceLine` object per line, and several whole-document
  `String.replace` normalization passes run before rendering.
- `resolvePlaceholders` then regex-scans the entire generated HTML.

The result is that a keystroke in a 250 KB document can block the UI for seconds even though nothing
visible changed.

## 2. Survey: What Fast Implementations Do

### 2.1 Block-level incremental parsing and rendering

Markdown is block-structured, so an edit only invalidates the block(s) it touches.

- `lprhodes/typewright` — keeps a block prefix, reparses only dirty blocks, re-offsets the unchanged
  suffix. Reported **1.6× (mid-document) to 8.6× (append)** faster than a full reparse on a 50 KB
  document, with a one-way property test proving equality with a full parse.
- Mintlify (2026-10 engineering post) — immutable block tree, two-pointer prefix/suffix diff, serialize
  only the changed window. 6,000 paragraphs: 1.4 s → 22 ms (63×); 20,000 paragraphs: 13.9 s → 69 ms
  (**200×**); first keystroke in a 50,000-line page: 13 s → 80 ms (160×).

### 2.2 Viewport virtualization

Render only the blocks intersecting the viewport (plus overscan); represent off-screen content with
height-reserving placeholders.

- `lin037/jot-md-engine` — CodeMirror 6 for input, Rust/WASM worker for parsing, viewport-scoped DOM.
  1 MiB document: first visible frame **17.6–29.9 ms**, full parse 241–323 ms.
- Mintlify — “don’t build what you can’t see”: 5,000 React views reduced to 2, an order-of-magnitude
  improvement in open time.
- `typewright` `SPEC.md` §4.5 — measured line heights, scroll anchoring, overscan.

### 2.3 Faster parser engines

| Engine | Language | Notes | Reported throughput |
| :--- | :--- | :--- | :--- |
| **pulldown-cmark** | Rust | event stream, no AST | 132–301 MB/s |
| **md4c** | C | callback streaming, used by Qt | several times faster than `cmark` |
| **sparkdown** (2026) | Rust | zero-copy + SIMD, optional GFM | 200 KB CommonMark spec file in 0.59 ms |
| **comrak** | Rust | closest to GitHub/cmark-gfm | 47–130 MB/s |
| **markdown-rs** | Rust | full AST | ~6 MB/s |

`sparkdown`’s own comparison on the ~200 KB CommonMark fixture: sparkdown 0.59 ms, pulldown-cmark
0.68 ms, comrak 2.00 ms, markdown-rs 33.5 ms.

A Rust parser is attractive because SuperMark already ships a Rust (Tauri v2) host, but the custom
SuperMark Format extensions (merged table cells, fenced divs, includes, executable chunks, captions,
cross-references) would still need a custom implementation or pre/post-processing.

### 2.4 DOM update cost

- VS Code issue
  [#350708](https://github.com/microsoft/vscode/issues/350708) (2026-11): a single keystroke in a large
  file pinned the preview webview at 100% CPU for **~40 s**; the cause was `DOMParser` behaving
  quadratically under the wrapper `<div dir="auto">`. Replacing the whole preview HTML is itself a
  bottleneck, independent of parsing.
- Preferred approach: patch only changed block elements (idiomorph / morphdom style DOM morphing) or
  insert per-block HTML, and defer expensive sub-renders (syntax highlighting, KaTeX, Mermaid) to
  visible blocks only, caching their output.

## 3. Plan for SuperMark

| Phase | Work | Expected effect | Effort |
| :--- | :--- | :--- | :--- |
| 1 | Top-level block HTML cache in the renderer; only re-rendered blocks do parsing work | Keystroke cost proportional to edited block, not document | M |
| 2 | Replace whole-preview `innerHTML` with block-level DOM patching | Removes the secondary quadratic cost seen in VS Code | M |
| 3 | Viewport virtualization above a block threshold (overscan + height cache) | Constant open/scroll cost for multi-megabyte documents | M–L |
| 4 | Optional native parser (`pulldown-cmark`/`md4c`) in the Rust host with incremental patches | 100–1,000× parsing throughput, main thread freed | L |

Micro-optimizations that help every phase:

- First-character dispatch instead of fifteen sequential parser attempts per line.
- Avoid one `SourceLine` object per line; keep offsets into the original string.
- Merge the whole-document normalization passes (`\r\n`, control markers, tab expansion) into one pass.
- Run parsing in a Web Worker while the renderer stays pure JavaScript.

### 3.1 Phase 1 implementation notes

Implemented in `formats/markdownSuperSet/blocks.ts`:

- `topLevelBlockSpans` computes conservative top-level block spans (blank-line separated, fence aware).
- `renderBlocksAtDepth` consults a module-level cache keyed by
  `global fingerprint + state token + block text hash` before dispatching a block.
- A block is stored only when the renderer consumed exactly the scanned span and the block did not
  mutate document-wide state (counters, labels, headings, slug de-duplication, footnotes).
- Blocks containing the same text but rendered under different numbering/label state therefore never
  share cache entries.

### 3.2 Phase 2 implementation notes

Implemented in `preview/htmlPreview.ts`, `formats/markdownSuperSet/preview.ts`, `preview/tabSets.ts`, and `chrome/markdownPreview.ts`:

- `patchPreviewHtml` parses incoming fragments in a `<template>`, matches unchanged prefix/suffix blocks by normalized shape hash (ignoring `data-line` shifts), updates shifted `data-line` attributes in place, and replaces only the modified range.
- `attachPreviewInteractions` and `attachTabSets` use one-time delegated listeners on the preview container instead of re-binding listeners across every block on each keystroke, keeping hydrated diagrams and decoded images intact across edits.

## 4. Sources

- 1Password markdown-benchmarks: <https://github.com/1Password/markdown-benchmarks>
- sparkdown (Rust CommonMark parser, benchmarks): <https://github.com/momiji-rs/sparkdown>
- Carve engine benchmarks (2026-12, MB/s per engine): <https://markup-carve.github.io/carve-bench/>
- typewright (incremental parsing, virtualization): <https://github.com/lprhodes/typewright>
- jot-md-engine (CodeMirror 6 + Rust/WASM worker + viewport DOM): <https://github.com/lin037/jot-md-engine>
- Mintlify, “Less is more: Improving editor performance”:
  <https://www.mintlify.com/blog/editor-performance>
- VS Code DOMParser quadratic issue: <https://github.com/microsoft/vscode/issues/350708>
