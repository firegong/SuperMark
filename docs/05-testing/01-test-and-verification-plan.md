# Test & Verification Plan

- **Document ID**: `TEST-001`
- **Date**: 2026-11-08
- **Status**: v1.0
- **Related Documents**: `REQ-002`, `ARCH-001`

---

## 1. Verification Hierarchy

### 1.1 `CoreEditor` Unit Tests (Jest + JSDOM)
- **Execution Command**: `yarn --cwd packages/core-editor test` (or `yarn --cwd packages/core-editor build && yarn --cwd packages/core-editor test`)
- **Verification Scope**:
  - Validates that the full test suite (~58 suites covering `basic`, `commands`, `codegen`, `search`, `toc`, `api`, `sidebar`, `parsersAndPreviews`, etc.) passes 100% after Windows compatibility patches and UI enhancements.
  - Verifies mocked WebView2 / Tauri IPC bridge interactions.

### 1.2 Bridge Code Generation (`ts-gyb`) Consistency
- **Execution Command**: `yarn --cwd packages/core-editor codegen && cargo check --manifest-path src-tauri/Cargo.toml`
- **Verification Scope**:
  - Ensures Rust structures and bridge contracts generated from TypeScript interfaces (`bridge/native/*.ts`, `bridge/web/*.ts`, `config.ts`) compile without warnings or errors and pass `serde` serialization/deserialization.

### 1.3 Rust Host Unit Tests (`cargo test`)
- **Execution Command**: `cargo test --manifest-path src-tauri/Cargo.toml`
- **Verification Scope**:
  - File encoding detection (UTF-8, UTF-8 with BOM, UTF-16LE, EUC-KR/CP949) and line ending (CRLF/LF) preservation tests.
  - `DocumentSession` state transitions (Clean → Dirty → Save → Clean) and draft recovery logic.
  - `settings.json` parsing, validation, and default fallback handling.

### 1.4 Windows Integration & Performance Verification (E2E Checklist)
- **Functional Checklist**:
  - [ ] Double-clicking a `.md` file in File Explorer renders content within 300ms.
  - [ ] Korean (Hangul) IME composition works smoothly without font corruption, cursor jumping, or duplicated characters, correctly firing `notifyCompositionEnded`.
  - [ ] Closing an unsaved document via `Alt+F4` or close button (`X`) triggers a confirmation save prompt.
  - [ ] Searching and replacing via `Ctrl+F` / `Ctrl+H` immediately updates highlights and match counters.
  - [ ] Community MarkEdit extension scripts (`markedit-preview`, `markedit-theming`, etc.) load without errors.
  - [ ] VS Code style Activity Bar and Side Bar operate seamlessly across Edit, Split, and Preview Markdown modes.
- **Large Document Performance Testing**:
  - [ ] Opening a 10 MB Markdown file maintains memory footprint under 150 MB and sustains 60fps scrolling.
