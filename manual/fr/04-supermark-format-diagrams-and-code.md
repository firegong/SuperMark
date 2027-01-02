[English](../en/04-supermark-format-diagrams-and-code.md) · [한국어](../ko/04-supermark-format-diagrams-and-code.md) · [日本語](../ja/04-supermark-format-diagrams-and-code.md) · [简体中文](../zh-CN/04-supermark-format-diagrams-and-code.md) · [繁體中文](../zh-TW/04-supermark-format-diagrams-and-code.md) · [Español](../es/04-supermark-format-diagrams-and-code.md) · **Français** · [Deutsch](../de/04-supermark-format-diagrams-and-code.md) · [Sommaire](README.md)

# 04. SuperMark Format, diagrammes et exécution de code

![Aperçu SuperMark Format](../images/08-supermark-format-preview.png)

> Spécification complète : [firegong/Markdown-Super-Set-Format](https://github.com/firegong/Markdown-Super-Set-Format).

---

## 1. Parseurs, encadrés copiables et Caption Guidelines

- Moteur Rust natif **SuperMark Format (`super`)** ; parseurs optionnels (`Extended`, `GFM`, `CommonMark`, `micromark`, `gMarkdown`) via **Extensions → Gérer les parseurs…**.
- Encadrés avec symboles Unicode copiables (`ⓘ`, `✦`, `!!`, `⚠`, `⊘`) et **Caption Guidelines** à 4 catégories (`Diagrams`, `Tables`, `Code Blocks`, `Figures`).

---

## 2. Diagrammes, LaTeX, citations et blocs exécutables

- **Diagrammes** : Mermaid (hors ligne), PlantUML, D2, Graphviz (`dot`), draw.io avec boutons **`Source`** et **`Copy Image`** (PNG), `format: png` et modes `Auto` / `Local Only` / `Server Only` (Kroki).
- **LaTeX, onglets, citations et code exécutable (`{python run}`, `{node run}`, `{sh run}`)** : nécessite l'option **Réglages → Aperçu → Exécuter les blocs de code** et `execute: true` dans le YAML ; mise en cache `.cache/<label>`.

---

[← 03. Marque-pages, propriétés, modèles et panneau de référence](03-bookmarks-properties-templates-and-reference.md) · **Chapitre 04** · [05. PKM, rétroliens et graphe de connaissances →](05-pkm-and-knowledge-graph.md)
