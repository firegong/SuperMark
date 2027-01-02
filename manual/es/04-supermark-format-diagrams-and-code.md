[English](../en/04-supermark-format-diagrams-and-code.md) · [한국어](../ko/04-supermark-format-diagrams-and-code.md) · [日本語](../ja/04-supermark-format-diagrams-and-code.md) · [简体中文](../zh-CN/04-supermark-format-diagrams-and-code.md) · [繁體中文](../zh-TW/04-supermark-format-diagrams-and-code.md) · **Español** · [Français](../fr/04-supermark-format-diagrams-and-code.md) · [Deutsch](../de/04-supermark-format-diagrams-and-code.md) · [Índice](README.md)

# 04. SuperMark Format, diagramas y ejecución de código

![Vista previa de SuperMark Format](../images/08-supermark-format-preview.png)

> Especificación completa en [firegong/Markdown-Super-Set-Format](https://github.com/firegong/Markdown-Super-Set-Format).

---

## 1. Analizadores, avisos copiables y Caption Guidelines

- Motor Rust integrado **SuperMark Format (`super`)**; instala analizadores adicionales (`Extended`, `GFM`, `CommonMark`, `micromark`, `gMarkdown`) desde **Extensiones → Gestionar analizadores…**.
- Avisos con símbolos Unicode copiables (`ⓘ`, `✦`, `!!`, `⚠`, `⊘`) y bloques plegables `:::callout{collapse}`.
- **Caption Guidelines** para 4 elementos: **Diagrams** (`<!-- diagram title="..." -->`), **Tables**, **Code Blocks** (con botón Copy) y **Figures**.

---

## 2. Diagramas, LaTeX, citas y bloques ejecutables

- **Diagramas**: Mermaid (sin conexión), PlantUML, D2, Graphviz (`dot`) y draw.io con botones **`Source`** y **`Copy Image`** (PNG), `format: png` y modo `Auto` / `Local Only` / `Server Only` (Kroki).
- **LaTeX, pestañas y citas**: Ecuaciones y numeración matemática, `::::{.tabset}`, `kbd:[Ctrl+S]`, inclusión de archivos, listas de definiciones y citas `@citekey` (`.bib`/`.csl.json`).
- **Bloques ejecutables (`{python run}`, `{node run}`, `{sh run}`)**: Requieren habilitar **Configuración → Vista previa → Ejecutar bloques de código** y declarar `execute: true` en el YAML del documento; los resultados con etiqueta se cachean en `.cache/<label>`.

---

[← 03. Marcadores, propiedades, plantillas y panel de referencia](03-bookmarks-properties-templates-and-reference.md) · **Capítulo 04** · [05. PKM, vínculos entrantes y grafo de conocimiento →](05-pkm-and-knowledge-graph.md)
