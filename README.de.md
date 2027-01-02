<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="SuperMark app icon" width="96" height="96">
</p>

# SuperMark

[English](README.md) · [한국어](README.ko.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [Español](README.es.md) · [Français](README.fr.md) · **Deutsch**

**SuperMark** ist ein schneller, nativer **Markdown-Editor für Windows 11**, entwickelt mit **Tauri v2 (Rust + WebView2)** und **CoreEditor (CodeMirror 6)**.

Die Anwendung vereint tägliches Notizschreiben, technische Dokumentation, Personal Knowledge Management (PKM), Git-Quellcodeverwaltung im Arbeitsbereich, Diagramme, akademische Zitate, Lesezeichen, integrierte PDF-/Bildbetrachter und Multi-Format-Publikation in einer schlanken Desktop-App.

<p align="center">
  <img src="manual/images/01-workspace-split.png" alt="SuperMark v1.0.0 Geteilter Arbeitsbereich" width="900">
</p>

---

## Dokumentation & Benutzerhandbuch

Alle Schritt-für-Schritt-Anleitungen, UI-Screenshots, Einstellungsübersichten und Tastaturkürzel befinden sich nun im eigenen Ordner **[`manual/de/`](manual/de/README.md)**:

- **Benutzerhandbuch (Deutsch)**: **[manual/de/README.md](manual/de/README.md)**
- **Weitere Handbuchsprachen**: [English](manual/README.md) · [한국어](manual/ko/README.md) · [日本語](manual/ja/README.md) · [简体中文](manual/zh-CN/README.md) · [繁體中文](manual/zh-TW/README.md) · [Español](manual/es/README.md) · [Français](manual/fr/README.md)
- **SuperMark-Format-Spezifikation**: **[firegong/Markdown-Super-Set-Format](https://github.com/firegong/Markdown-Super-Set-Format)**
- **Themes, Parser & Exporter**: **[https://github.com/firegong/SuperMark-extensions.git](https://github.com/firegong/SuperMark-extensions.git)**

| Kapitel | Themen |
| --- | --- |
| 01 | [Erste Schritte & Arbeitsbereich](manual/de/01-getting-started-and-workspace.md) |
| 02 | [Schreiben, Hybridansicht & Gliederung](manual/de/02-writing-editing-and-outline.md) |
| 03 | [Lesezeichen, Eigenschaften, Vorlagen & Referenzbereich](manual/de/03-bookmarks-properties-templates-and-reference.md) |
| 04 | [SuperMark Format, Diagramme & Code-Ausführung](manual/de/04-supermark-format-diagrams-and-code.md) |
| 05 | [PKM, Backlinks & Wissensgraph](manual/de/05-pkm-and-knowledge-graph.md) |
| 06 | [Git-Verwaltung, Dateisuche & Zuverlässigkeit](manual/de/06-git-search-and-reliability.md) |
| 07 | [Betrachter, Publishing & Externe Tools](manual/de/07-viewers-publishing-and-external-tools.md) |
| 08 | [Einstellungen, Themes, Erweiterungen & Kürzel](manual/de/08-settings-themes-extensions-and-shortcuts.md) |

---

## Highlights (`v1.0.0`)

- **Aufgeräumter Arbeitsbereich & Lokalisierung in 8 Sprachen**: durchgehende `44px`-SuperBook-Symbolleiste (`Seitenleiste umschalten` mit 450-ms-Langdruck zum Fixieren, Schnellaktionen für Datei/Ordner/Git, `Bearbeiten / Vorschau / Teilen`, `Hybrid`, `Werkzeuge`), automatisch ausblendbare/fixierbare 6-Tab-Seitenleiste (`Dateien`, `Gliederung`, `Suchen`, `Git`, `Links`, `Lesezeichen`), Registerkarten mit Sitzungswiederherstellung sowie **synchronisierte 8-Sprachen-UI & native Menüs** (`English`, `한국어`, `日本語`, `简体中文`, `繁體中文`, `Español`, `Français`, `Deutsch` + `Systemsprache`).
- **Schneller CoreEditor & `SuperMark Format`**: angetrieben von CodeMirror 6 mit granularer **Hybridansicht** (`livePreviewElements`), Slash-Befehlen (`/`), visuellem Tabelleneditor samt Excel-/TSV-Einfügen und `^^`/`<<`-Zellzusammenführung, kopierfreundlichen Callouts, 4-teiligen **Caption Guidelines**, Mermaid-/PlantUML-/D2-/Graphviz-/draw.io-Diagrammen, LaTeX-Mathematik, `@citekey`-Zitaten und optionalen `{python run}`-/`{node run}`-/`{sh run}`-Codeblöcken.
- **Lesezeichen, Eigenschaften, Vorlagen & Referenzbereich**: Strukturierter **YAML-Eigenschaften**-Editor, „Nächste Leseposition“ plus mehrfache Lese-Tags (`.supermark/bookmark.json`) mit Ankertext-Wiederherstellung, **Dokumentvorlagen** (`{{date}}`, `{{title}}`, `{{cursor}}`), seitlicher **Referenznotiz-Bereich** und `.textbundle`/`.textpack`-Unterstützung.
- **PKM & Arbeitsbereichs-Diagnose**: automatische Rust-Indizierung für `[[Wikilinks]]`, `![[Notiz]]`-Einbettungen, **Backlinks & unverknüpfte Erwähnungen**, verschachtelte `#parent/child`-Tags, **Arbeitsbereichs-/Lokalen Wissensgraphen**, **Referenznotiz-Bereich**, ankertextgestützte Lesezeichen (`.supermark/bookmark.json`) und **Link- & Asset-Prüfung**.
- **Vollständiger Git-Workflow & Ausfallsicherheit**: direktes Git-Klonen und Auto-Pull bei sauberem Zustand, Live-Explorer-Abzeichen (`A` / `M` / `D` / `!`), **Diff-Randleiste**, **Git Graph**, 3-Wege-Konfliktlöser, OS-geschützte Token-Speicherung (Windows DPAPI), dateiübergreifendes Suchen & Ersetzen, Erhalt von Kodierung/Zeilenenden, lokaler `Versions/`-Verlauf und Hot-Exit-Wiederherstellung.
- **Integrierte Betrachter & modulares Publizieren**: `.pdf`-Dokumente (mit auswählbarem Text) und Bilder direkt in Registerkarten öffnen; integrierter Export nach **PDF** (6-Positionen-Kopf-/Fußzeilen mit Text & PNG/JPG-Bildern, Trennlinien und Wasserzeichen), **PNG**, **JPG** und **HTML**; sowie Installation optionaler Exporter für **HWPX**, **Word (`.docx`)**, **EPUB**, **Pandoc HTML**, **Obsidian Markdown**, **Folien** und **AsciiDoc** über `https://github.com/firegong/SuperMark-extensions.git` zusammen mit gekoppelten Hell/Dunkel-Themes und weiteren Parsern.

---

## Überblick über die Kernarchitektur

- **Native Hülle (Tauri v2 / Rust)**: setzt unter Windows 11 auf `WebView2` statt Electron, gestützt auf asynchrone Rust-Module für Dokumentsitzungen, Git, Dateisuche, PKM-Graph-Indizierung, Zitate, Diagramm-CLI/Kroki-Steuerung, Pandoc und PDF-Export.
- **CodeMirror-6-Kern (`CoreEditor`)**: Lezer-Markdown-Analyse, granulare **Hybridansicht**, Git-Diff-Randleisten-Dekorationen, `MarkEdit`-kompatible Erweiterungslaufzeit und ein gebündeltes Frontend (`dist/index.html` + bedarfsgeladene Assets).
- **Dokument-Lebenszyklus (`DocumentManager`)**: Erhalt von Kodierungen (`UTF-8`, `UTF-8 BOM`, `UTF-16LE`, `UTF-16BE`, `EUC-KR/CP949`) und Zeilenenden (`CRLF`/`LF`/`CR`), `.textbundle`/`.textpack`, `.pdf`/Bild-Tabs, `notify`-Überwachung, lokale `Versions/` und interaktiver 3-Wege-Merge bei externen Änderungen.
- **Vereinheitlichte Erweiterungen & Updater**: gekoppelte Hell/Dunkel-Themes (`colorScheme: "both"`), Parser und Exporter mit SHA-256-Prüfung von [`https://github.com/firegong/SuperMark-extensions.git`](https://github.com/firegong/SuperMark-extensions.git), Windows-DPAPI-geschütztes `MarkEdit.secretStorage` sowie signierte In-App-Updates (`latest.json`).

---

## Repository-Struktur

```text
SuperMark/
├── README.md                                 # Projektvorstellung (Englisch)
├── README.ko.md, README.ja.md, README.zh-CN.md, README.zh-TW.md, README.es.md, README.fr.md, README.de.md
│                                             # Mehrsprachige Projektvorstellungen (8 Sprachen)
├── manual/                                   # Ausführliches Benutzerhandbuch (8 Sprachen + UI-Screenshots)
│   ├── README.md, en/01..08.md               # Englisches Handbuch (8 Kapitel)
│   ├── ko/, ja/, zh-CN/, zh-TW/, es/, fr/, de/ # Übersetzte Handbücher (je 8 Kapitel)
│   └── images/                               # App-UI-Screenshots (14 PNGs)
├── LICENSE                                   # MIT-Lizenz
├── THIRD_PARTY_NOTICES.md                    # Lizenzhinweise von Drittanbietern
├── .github/workflows/                        # CI- und Release-Workflows (Windows 11)
├── packages/
│   └── core-editor/                          # CoreEditor (CodeMirror 6, Hybridansicht, Chrome-UI, Vorschau & Themes)
├── src-tauri/                                # Nativer Host (Rust / Tauri v2)
│   └── src/                                  # bridge, document, extensions, git, knowledge, markdown, menu, pdf, pandoc, search, settings
└── scripts/                                  # Build- und Automatisierungsskripte
```

---

## Build & Verifizierung

### 1. `CoreEditor` bauen und testen
```bash
cd packages/core-editor
yarn install
yarn build         # ESLint + TypeScript-Prüfung + gebündeltes HTML & statische Assets (dist/)
yarn test:features # Feature-Regressionstests ausführen
yarn test          # Gesamte CoreEditor-Jest-Testsuite ausführen
```

### 2. Tauri-v2-Host (Rust) testen und bauen
```bash
cargo test --manifest-path src-tauri/Cargo.toml
cargo build --release --features tauri/custom-protocol --manifest-path src-tauri/Cargo.toml
```

---

## Lizenz & Danksagung

- Autor: **firegong** (MIT-Lizenz)
- Inspiriert von: [MarkEdit-app/MarkEdit](https://github.com/MarkEdit-app/MarkEdit) (MIT-Lizenz, Copyright (c) 2023 cyanzhong und Mitwirkende)
- Vollständige Lizenztexte finden Sie in `LICENSE`, `THIRD_PARTY_NOTICES.md` oder in der App unter **Hilfe → Lizenzen...**.
