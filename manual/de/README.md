<p align="center">
  <img src="../../src-tauri/icons/128x128@2x.png" alt="SuperMark app icon" width="84" height="84">
</p>

# SuperMark Benutzerhandbuch (`v1.0.0`)

[English](../README.md) · [한국어](../ko/README.md) · [日本語](../ja/README.md) · [简体中文](../zh-CN/README.md) · [繁體中文](../zh-TW/README.md) · [Español](../es/README.md) · [Français](../fr/README.md) · **Deutsch** · [Zurück zur README](../../README.de.md)

Willkommen im offiziellen **SuperMark**-Benutzerhandbuch für **Windows 11**.
SuperMark verbindet eine schlanke native **Tauri-v2-Hülle (Rust + WebView2)** mit **CoreEditor (CodeMirror 6)**, der integrierten **SuperMark-Format**-Engine, Git-Quellcodeverwaltung im Arbeitsbereich, PKM-Wissensgraph, Leselesezeichen, integrierten PDF-/Bildbetrachtern und modularem Publishing über [`SuperMark-extensions`](https://github.com/firegong/SuperMark-extensions.git).

![SuperMark Geteilter Arbeitsbereich](../images/01-workspace-split.png)

---

## Kapitel

| # | Kapitel | Themen |
| --- | --- | --- |
| 01 | [Erste Schritte & Arbeitsbereich](01-getting-started-and-workspace.md) | Systemanforderungen, 8-Sprachen-UI & native Menüs, `44px`-Symbolleiste, ausblendbare/fixierbare 6-Tab-Seitenleiste, Tabs, Statusleiste, Schnell öffnen, Befehlspalette |
| 02 | [Schreiben, Hybridansicht & Gliederung](02-writing-editing-and-outline.md) | Bearbeiten / Hybridansicht (`livePreviewElements`) / Vorschau / Teilen, `/`-Befehle, visueller Tabelleneditor, interaktive Gliederung, Dunkelmodus, Suchen & Ersetzen |
| 03 | [Lesezeichen, Eigenschaften, Vorlagen & Referenzbereich](03-bookmarks-properties-templates-and-reference.md) | YAML-Dokumenteigenschaften, Nächste Leseposition & mehrfache Lese-Tags (`.supermark/bookmark.json`), Vorlagen, seitlicher Referenznotiz-Bereich, TextBundle/TextPack |
| 04 | [SuperMark Format, Diagramme & Code-Ausführung](04-supermark-format-diagrams-and-code.md) | Integrierter `super`-Parser, kopierfreundliche Callouts, 4-teilige Caption Guidelines, Mermaid/PlantUML/D2/Graphviz/draw.io, LaTeX, Zitate `@citekey`, ausführbare Blöcke (`{python run}`) |
| 05 | [PKM, Backlinks & Wissensgraph](05-pkm-and-knowledge-graph.md) | Wikilinks (`[[Note]]`), Einbettungen (`![[note]]`), Backlinks & unverknüpfte Erwähnungen, `#parent/child`-Tags, Arbeitsbereichs-/Lokaler Wissensgraph, Link- & Asset-Prüfung |
| 06 | [Git-Verwaltung, Dateisuche & Zuverlässigkeit](06-git-search-and-reliability.md) | Git-Klon, Auto-Pull im sauberen Zustand, Explorer-Abzeichen, Diff-Randleiste, Stage/Commit/Branches/Stash, 3-Wege-Konfliktlöser, Git Graph, lokaler Verlauf & Hot Exit |
| 07 | [Betrachter, Publishing & Externe Tools](07-viewers-publishing-and-external-tools.md) | Integrierte PDF- & Bildbetrachter, PDF-Export (6-Positionen-Kopf-/Fußzeilen mit Text & PNG/JPG, Trennlinien, Wasserzeichen), PNG/JPG/HTML, Exporter (`Manage Exporters...`), externe Pfade |
| 08 | [Einstellungen, Themes, Erweiterungen & Kürzel](08-settings-themes-extensions-and-shortcuts.md) | 5 Einstellungs-Tabs (`Allgemein` standardmäßig), UI-/Seitenleisten-Schriften, gekoppelte Hell/Dunkel-Themes, `SuperMark-extensions`, Hilfe-Links & Tastenkürzel |

---

## Schnellorientierung

```mermaid
flowchart LR
  A["Datei, Ordner oder Git-Repo öffnen"] --> B["In Bearbeiten, Hybrid oder Teilen schreiben"]
  B --> C["Mit Gliederung, Lesezeichen, Links & Graph strukturieren"]
  C --> D["Mit Git-Panel, Git Graph & Dateisuche zusammenarbeiten"]
  D --> E["Als PDF, PNG, JPG, HTML oder über Exporter veröffentlichen"]
```

- **Einstellungen (`Strg+,`)**: Öffnet standardmäßig **Allgemein**, unterstützt **8 Sprachen** (inklusive sofortiger Übersetzung von UI, nativem Menü sowie **Hilfe → Benutzerhandbuch... / SuperMark-Webseite**).

---

Weiter: [01. Erste Schritte & Arbeitsbereich →](01-getting-started-and-workspace.md)
