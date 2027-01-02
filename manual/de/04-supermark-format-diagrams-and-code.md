[English](../en/04-supermark-format-diagrams-and-code.md) · [한국어](../ko/04-supermark-format-diagrams-and-code.md) · [日本語](../ja/04-supermark-format-diagrams-and-code.md) · [简体中文](../zh-CN/04-supermark-format-diagrams-and-code.md) · [繁體中文](../zh-TW/04-supermark-format-diagrams-and-code.md) · [Español](../es/04-supermark-format-diagrams-and-code.md) · [Français](../fr/04-supermark-format-diagrams-and-code.md) · **Deutsch** · [Inhalt](README.md)

# 04. SuperMark Format, Diagramme & Code-Ausführung

![SuperMark Format Vorschau](../images/08-supermark-format-preview.png)

> Vollständige Spezifikation: [firegong/Markdown-Super-Set-Format](https://github.com/firegong/Markdown-Super-Set-Format).

---

## 1. Parser, Callouts & Caption Guidelines

- Native Rust-Engine **SuperMark Format (`super`)**; optionale Parser (`Extended`, `GFM`, `CommonMark`, `micromark`, `gMarkdown`) über **Erweiterungen → Parser verwalten…**.
- Kopierfreundliche Unicode-Callouts (`ⓘ`, `✦`, `!!`, `⚠`, `⊘`), faltbare Blöcke (`:::callout{collapse}`) und 4-teilige **Caption Guidelines** (`Diagrams`, `Tables`, `Code Blocks`, `Figures`).

---

## 2. Diagramme, LaTeX, Zitate & ausführbare Blöcke

- **Diagramme**: Mermaid (offline integriert), PlantUML, D2, Graphviz (`dot`), draw.io mit **`Source`**, **`Copy Image`** (PNG), `format: png` sowie `Auto` / `Local Only` / `Server Only` (Kroki).
- **LaTeX, Tab-Gruppen, Zitate & ausführbare Codeblöcke (`{python run}`, `{node run}`, `{sh run}`)**: erfordert **Einstellungen → Vorschau → Codeblöcke ausführen** plus `execute: true` im YAML-Header; Caching unter `.cache/<label>`.

---

[← 03. Lesezeichen, Eigenschaften, Vorlagen & Referenzbereich](03-bookmarks-properties-templates-and-reference.md) · **Kapitel 04** · [05. PKM, Backlinks & Wissensgraph →](05-pkm-and-knowledge-graph.md)
