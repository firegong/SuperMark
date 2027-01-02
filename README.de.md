<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="SuperMark app icon" width="96" height="96">
</p>

# SuperMark

[English](README.md) · [한국어](README.ko.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [Español](README.es.md) · [Français](README.fr.md) · **Deutsch**

**SuperMark** ist ein **Windows-11**-Markdown-Editor, entwickelt mit **Tauri v2 (Rust + WebView2)**.

SuperMark kombiniert eine schlanke native Hülle mit **CoreEditor (CodeMirror 6)**, **SuperMark Format**, Git-Quellcodeverwaltung für den Arbeitsbereich, Navigation über den Wissensgraphen, BibTeX/CSL-Zitaten, Lesevermerken, Pandoc- sowie PDF-/Bild-Veröffentlichung, integriertem PDF-Viewer, Diagrammen und ausführbaren Codeblöcken in einer schnellen Desktop-App.

Die koreanische Benutzeranleitung finden Sie in [README.ko.md](README.ko.md), die vollständige Markup-Spezifikation im [SuperMark-Format-Repository](https://github.com/firegong/Markdown-Super-Set-Format).

---

## Highlights & Neuerungen (`v1.0.0`)

- **SuperBook-Desktop-Symbolleiste & segmentierte Seitenleiste mit automatischem Ausblenden/Fixieren**: 44 px hohe Symbolleiste über die volle Breite mit schnellen Aktionen links (`Seitenleiste umschalten` mit **450-ms-Langdruck zum Fixieren/Lösen**, `Datei öffnen`, `Ordner öffnen`, `Von Git-Server öffnen`, `Schnell öffnen`, `Einstellungen`), zentriertem Modusumschalter `Bearbeiten / Vorschau / Teilen` und Aktions-Chips rechts (`Zeilennummern`, `Eigenschaften`, `Lesezeichen`, `Hybrid`, `Werkzeuge`). Die horizontale Seitenleiste mit 6 Registerkarten (`Dateien`, `Gliederung`, `Suchen`, `Git`, `Links`, `Lesezeichen`) blendet sich automatisch aus, wenn der Editor den Fokus erhält oder außerhalb geklickt wird, sofern sie nicht fixiert ist.
- **Integrierte PDF- und Bildbetrachter + erweiterbare Multi-Format-Veröffentlichung**: Öffnen Sie `.pdf`-Dokumente mit auswählbarem Text und Bilddateien (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.bmp`, `.ico`, `.avif`, `.tiff`) direkt in SuperMark-Viewer-Registerkarten (`Anpassen` / `100%` / Zoom, `Neu laden`, `Extern öffnen`). Exportieren Sie integriert nach **PDF / PNG / JPG / HTML** (einschließlich 6-Positionen-Kopf-/Fußzeilen mit Text und PNG/JPG-Bildern) oder installieren Sie optionale Exporter über **Erweiterungen → Exporter verwalten...** (`firegong/SuperMark-extensions`) für **HWPX (`.hwpx`)**, **Word (`.docx`)**, **EPUB (`.epub`)**, **Eigenständiges HTML (Pandoc)**, **Obsidian Markdown**, **Interaktive Folien**, **Gestalteter Webartikel** und **AsciiDoc**.
- **Vollständige Git-Verwaltung, Auto-Pull, Explorer-Abzeichen, Git Graph & Diff-Randleiste**: Klonen Sie Repositories direkt über die Symbolleiste oder **Datei → Von Git-Server öffnen...**, ziehen Sie saubere Branches hinter origin beim Öffnen eines Ordners automatisch nach (`git_auto_pull_on_open`), sehen Sie Live-Abzeichen für den Git-Status **`A` / `M` / `D` / `!`** im Explorer, prüfen Sie Inline-Markierungen der **Git-Diff-Randleiste** und verwalten Sie **Stagen / Unstagen / Commit / Amend / Rückgängig / Branches / Stash / Fetch / Pull / Push / Sync / Konflikte / Tokens & Remotes** sowie einen **Git Graph** im VS-Code-Stil.
- **Arbeitsbereich-Lesezeichen & JSON-Tag-Konfiguration (`.supermark/bookmark.json`)**: Verfolgen Sie Ihre „Nächste Leseposition“ (eine pro Dokument) zusammen mit mehrfachen Lese-Tags (`reading`, `revisit`, `important`, `todo` oder benutzerdefinierten Tags) mit Zeilenwiederherstellung über Ankertext, Lesezeichen und Formatierung für Textauswahl in der Vorschau (`Hervorheben`, `Fett`, `Kursiv`) sowie bearbeitbaren Tag-Definitionen in `<Ordner>/.supermark/bookmark.json`.
- **Interaktive Gliederungsbearbeitung, PKM & akademisches Publizieren**: Ordnen Sie Überschriftenabschnitte im **Gliederung**-Bereich neu an und stufen Sie sie hoch/herab, durchsuchen Sie indizierte **Backlinks**, **Verschachtelte `#parent/child`-Tags**, den **Wissensgraphen** (Arbeitsbereich / Lokal 1-Hop & 2-Hop), den **Referenznotiz-Bereich**, die **Prüfung von Links und Assets im Arbeitsbereich**, die `.bib`/CSL-JSON-Autovervollständigung für `@citekey`, die **Hybridansicht** mit Schaltern pro Element (`livePreviewElements`), **SuperMark Format**-Ausführungsblöcke (`{python run}`, `{node run}`, `{sh run}` + `.cache/<label>`) sowie **Über SuperMark** / **Hilfe → Lizenzen...**.

---

## Überblick über die Kernarchitektur

- **Native Hülle (Tauri v2 / Rust)**: Verwendet Windows 11 `WebView2` statt Electron, angetrieben von asynchronen Rust-Befehlen (`AsyncFileDialog` / `AsyncMessageDialog`) und nativen Modulen für Dokumentsitzungen, Suche, Git, Wissensgraphen-Indizierung, Zitate, Pandoc, PDF-Rendering und CLI-Ausführung von Diagrammen.
- **CodeMirror-6-Kern (`CoreEditor`)**: Lezer-Markdown-Parsing mit granulärer **Hybridansicht** (`livePreview` & `livePreviewElements`), Git-Diff-Randleisten-Dekorationen, CodeMirror-Erweiterungslaufzeit (`MarkEdit`-API) und ein in einer Datei gebündeltes Frontend (`dist/index.html` + bei Bedarf geladene `dist/vendor/`, `dist/fonts/`, `dist/assets/`).
- **Vollständiger Dokument-Lebenszyklus (`DocumentManager`)**:
  - Automatische Erkennung und Beibehaltung von Kodierungen (`UTF-8`, `UTF-8 BOM`, `UTF-16LE`, `UTF-16BE`, `EUC-KR/CP949`) und Zeilenenden (`CRLF`/`LF`/`CR`)
  - Native `.textbundle`-Verzeichnisse, `.textpack`-Archive (`Datei → TextBundle öffnen...`) und `.pdf`-Viewer-Registerkarten
  - Echtzeit-Überwachung externer Dateien, des Arbeitsbereichsordners und von `settings.json` (`notify`), Absturzwiederherstellung nach Hot-Exit, lokaler `Versions/`-Verlauf mit Aufbewahrungsbereinigung und interaktiver **3-Wege-Merge** bei externen Bearbeitungskonflikten
- **Betriebssystem-Integration, Erweiterungen & Updater**: Kontextmenü-Integration im Windows-11-Explorer, integrierte **SuperMark**-Hell/Dunkel-Theme-Paarung + erweiterbare Benutzer-/GitHub-Themes (`scripts/*.js`, `styles/*.css`, anpassbarer Beispielgenerator), vom OS geschützter `MarkEdit.secretStorage` (Windows DPAPI) und signierte automatische In-App-Updates (`latest.json`).

---

## Benutzerhandbuch (v1.0.0)

### 1. Desktop-Layout, obere Symbolleiste, Registerkarten & Seitenleiste

- **Obere Symbolleiste (`44px`)**:
  - **Linke Gruppe**: **Seitenleiste umschalten** (kurzer Klick zeigt/verbirgt; **Langdruck ~450 ms** fixiert/löst die Seitenleiste mit Pin-Abzeichen), **Datei öffnen**, **Ordner öffnen**, **Schnell öffnen** und **Einstellungen**.
  - **Zentrierter segmentierter Umschalter**: Wechseln Sie mit einem Klick zwischen **Bearbeiten**, **Vorschau** und **Teilen**.
  - **Rechte Gruppe**: **Zeilennummern** umschalten (sichtbar in Bearbeiten/Teilen), **Dokumenteigenschaften** öffnen, **Lesezeichen**-Popover öffnen, **Hybridansicht** umschalten oder das **Werkzeuge**-Menü (`Eigenschaften`, `Hybridansicht`, `Leseposition`, `Graph`, `Referenzbereich`, `Befehlspalette`, `Git-Klon`, `Theme verwalten`, `PDF exportieren`, `Einstellungen`) öffnen.
- **Segmentierte Seitenleiste mit 6 Registerkarten**:
  - Wechseln Sie über die obere segmentierte Leiste zwischen **Dateien**, **Gliederung**, **Suchen**, **Git**, **Links** und **Lesezeichen**.
  - Standardmäßig blendet sich eine nicht fixierte Seitenleiste automatisch aus, wenn Sie außerhalb klicken oder im Editor tippen; halten Sie **Seitenleiste umschalten** gedrückt (oder verwenden Sie das Fixieren unter **Ansicht / Fenster**), um sie dauerhaft angedockt zu halten.
- **Explorer & Lebenszyklus des Arbeitsbereichs**:
  - Öffnen Sie Markdown (`.md`), Klartext (`.txt`), Quellcode (`.rs`, `.py`, `.ts`, `.js`, `.c`, `.cpp`, `.json`, `.yaml` usw.), `.textbundle`/`.textpack`-Pakete, `.pdf`-Dokumente oder Bilddateien (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.bmp`, `.ico`, `.avif`, `.tiff`) über **Datei → Öffnen...** (`Ctrl+O`), **Datei → TextBundle öffnen...**, Klick/Rechtsklick im Explorer oder Drag & Drop.
  - **Datei → Ordner öffnen...** öffnet einen Arbeitsbereichsordner (zeigt punktpräfixierte Ordner wie `.supermark`, `.github`, `.obsidian`), führt bei sauberem Zustand automatisch Fast-Forward-Git-Änderungen nach, zeigt **`A` / `M` / `D` / `!`**-Git-Status-Abzeichen an geänderten Dateien und Ordnern und aktualisiert sich bei externen Dateiänderungen automatisch. Den aktiven Ordner können Sie jederzeit mit **Datei → Ordner schließen** schließen.
  - Rechtsklick auf Explorer-Elemente für **Neue Datei**, **Neuer Ordner**, **Umbenennen**, **Löschen**, **Als Referenznotiz öffnen** und **Im Dateimanager anzeigen**.
- **Abgerundete Dokument-Registerkarten & Sitzungswiederherstellung**:
  - Verwalten Sie mehrere geöffnete Notizen in browserähnlichen Registerkarten oben und behalten Sie pro Registerkarte Scrollposition, Undo-Stack und ungespeicherten Zustand bei (`Ctrl+T` neue Registerkarte, `Ctrl+Alt+W` Registerkarte schließen, `Ctrl+Shift+T` geschlossene Registerkarte erneut öffnen, `Ctrl+Tab` / `Ctrl+PageDown` / `Ctrl+PageUp` Registerkarte wechseln, Rechtsklick zum Fixieren/Schließen anderer). Aktivieren Sie **Allgemein → Startverhalten → Letzte Sitzung**, um geöffnete Registerkarten und den letzten Arbeitsbereichsordner automatisch wiederherzustellen.
- **Interaktive untere Statusleiste**:
  - Links wird die aktive Sprache angezeigt (`Markdown`, Quellsprache usw.); rechts finden Sie anklickbare **`Ln X, Col Y`** (Gehe zu Zeile), **`LF`/`CRLF`/`CR`** (Zeilenenden ändern), Kodierung, Lesezeit (`~N min Lesezeit`) und Wort-/Zielfortschritt.

---

### 2. Editor-Modi, Hybridansicht, Gliederungseditor & Produktivitätswerkzeuge

- **Ansichtsmodi & Hybridansicht**:
  - **Bearbeiten**: Reiner CodeMirror-6-Quellcode-Editor mit vollbreiter Hervorhebung der aktiven Zeile und überlagertem Scroll-Indikator.
  - **Hybridansicht** (umschaltbar über **Einstellungen → Editor → Hybridansicht** oder die Schaltfläche **Hybrid** oben rechts): Live-Inline-Rendering innerhalb des Editors, das Markdown-Syntax in inaktiven Zeilen ausblendet und interaktive Tabellen (`+ Zeile`, `+ Spalte`, `Ausrichten`, `Bearbeiten`), Bilder, Diagramme, `![[note]]`-Einbettungen, Mathematik, Callouts und Aufgaben-Checkboxen anzeigt. Feinabstimmung der inline gerenderten Elemente über `livePreviewElements` unter **Einstellungen → Editor**. *(Inline-Widgets der Hybridansicht werden in der **Geteilten Ansicht** sauber pausiert, damit beide Bereiche übersichtlich bleiben.)*
  - **Vorschau** (`Ctrl+Shift+V`) und **Geteilte Ansicht** (`Ctrl+Shift+P`): bidirektionale Scroll-Synchronisierung (**Ansicht → Vorschau-Scroll synchronisieren**) und synchronisiertes Scrollen der **Suchen**-Treffer.
- **Interaktiver Gliederungseditor**:
  - Öffnen Sie die Registerkarte **Gliederung** in der Seitenleiste, um zwischen Überschriften zu springen, Abschnitte/Überschriften nach oben oder unten zu verschieben oder Überschriftsebenen direkt im Dokument hoch-/herabzustufen.
- **Schnell öffnen (`Ctrl+Alt+P`), Befehlspalette (`F1`) & Slash-Befehle (`/`)**:
  - `Ctrl+Alt+P` öffnet Arbeitsbereichsdateien mit unscharfer Suche (`@heading` springt zu Überschriften; `:line` springt zu einer Zeilennummer). `F1` (oder `>` in Schnell öffnen) durchsucht alle Befehle mit Live-Tastenkürzel-Abzeichen.
  - Geben Sie `/` in einer neuen Zeile oder nach einem Leerzeichen ein, um Überschriften, Callouts, Mermaid/PlantUML/D2/Graphviz-Diagramme, Mathematikblöcke, Tabellen, `TabSet`, Bildunterschriften oder Seitenumbrüche einzufügen.
- **Wort-Autovervollständigung, Auswahlleiste & YAML-Eigenschaften**:
  - **Einstellungen → Assistent → Beim Tippen vorschlagen** bietet automatische Wortvervollständigung aus dem Dokument (einschließlich Unicode-/CJK-Begriffe).
  - Bei Textauswahl erscheint eine schwebende **Auswahlleiste**; YAML-Frontmatter wird als bearbeitbare **Eigenschaftskarte** dargestellt (`title`, `author`, `date`, `tags`, `execute`, benutzerdefinierte Felder), erreichbar über die obere Symbolleiste oder die Editor-Kopfzeile.
- **Visueller Tabelleneditor & Excel/TSV-Einfügen**:
  - Navigieren Sie mit `Tab` / `Shift+Tab` / `Enter` zwischen Tabellenzellen mit CJK-Vollbreiten-Ausrichtung und Beibehaltung der SuperMark-Verbindungen `^^` und `<<`; das Einfügen von HTML-Tabellen oder TSV konvertiert automatisch zu Markdown (`Ctrl+Shift+V` fügt Klartext ein).

---

### 3. Lesezeichen & Lese-Tags (`.supermark/bookmark.json`)

- **Lesepositionen speichern & ansteuern**:
  - Klicken Sie auf den **Lesezeichen**-Chip oben rechts, verwenden Sie die Registerkarte **Lesezeichen**, klicken Sie mit der rechten Maustaste in Editor/Vorschau (**Lesezeichen / Tag…**) oder wählen Sie Text in der **Vorschau** aus (bietet auch die Formatierungsaktionen **Hervorheben**, **Fett** und **Kursiv**), um eine getaggte Leseposition zu speichern.
  - Die integrierte, pro Dokument einmalige **Nächste Leseposition (`reading`)** verfolgt, wo Sie aufgehört haben zu lesen; Mehrfach-Tags (`revisit`, `important`, `todo`) und benutzerdefinierte Tags sammeln wichtige Passagen mit optionalen Notizen.
  - **Robuste Zeilenwiederherstellung**: Wenn Zeilen durch Bearbeitungen verrutschen, positioniert SuperMark Lesezeichen mithilfe gespeicherter Ankertext-Fragmente automatisch neu.
- **Arbeitsbereich-JSON-Speicher & benutzerdefinierte Tags (`.supermark/bookmark.json`)**:
  - Beim Öffnen eines Arbeitsbereichsordners wird `<Ordner>/.supermark/bookmark.json` initialisiert (ältere `.supermark/bookmarks.json` werden automatisch migriert), mit konfigurierbaren `"tags"`-Voreinstellungen und `"bookmarks"`-Einträgen:
    ```json
    {
      "version": 1,
      "tags": [
        { "id": "reading", "label": "다음 읽을 곳", "icon": "📍", "mode": "single", "color": "#2563eb" },
        { "id": "revisit", "label": "다시 보기", "icon": "🔖", "mode": "multi", "color": "#d97706" },
        { "id": "important", "label": "중요", "icon": "⭐", "mode": "multi", "color": "#dc2626" },
        { "id": "todo", "label": "확인 필요", "icon": "❓", "mode": "multi", "color": "#7c3aed" }
      ],
      "bookmarks": []
    }
    ```
  - Klicken Sie im Lesezeichen-Bereich auf **`⚙️ bookmark.json`**, um `.supermark/bookmark.json` in einer Editor-Registerkarte zu öffnen; beim Speichern werden Tag-Voreinstellungen und Filter sofort aktualisiert.

---

### 4. SuperMark Format: Callouts, Bildunterschriften, Diagramme, Ausführungsblöcke & Zitate

- **Markdown-Parser**: **SuperMark Format** (`super`, beschleunigt durch natives Rust-Rendering) ist als Standardparser integriert. Installieren Sie optionale Parser (**Extended Markdown**, **GitHub Flavored Markdown**, **CommonMark**, **micromark**, **gMarkdown**) bei Bedarf über **Erweiterungen → Parser verwalten...** (`firegong/SuperMark-extensions`) und wechseln Sie sie unter **Ansicht → Markdown-Parser** oder **Einstellungen**.
- **Leicht kopierbare Callouts & Blockzitat-Stile**:
  - `> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]`, `> [!CAUTION]`, Obsidian-Aliase und faltbare Callouts `> [!tip]+` / `> [!bug]-` werden mit Unicode-Symbolen (`ⓘ`, `✦`, `‼︎`, `⚠︎`, `⊘`) gerendert, damit Symbole beim Kopieren nach Word, Google Docs oder Notion sauber erhalten bleiben. Verschachtelte Tabellen, Fett- und Kursivschrift in Blockzitaten folgen der Palette des Zitatthemas.
- **SuperMark-Bildunterschriften-Richtlinien (4 Blocktypen)**:
  - Aktivieren Sie **Einstellungen → Vorschau → SuperMark-Bildunterschriften-Richtlinien** für eine einheitliche Nummerierung über **Diagramme**, **Tabellen**, **Codeblöcke** und **Abbildungen** (`<!-- diagram/table/code/figure title="..." -->`, `Diagram:`/`Table:`/`Code:`/`Figure:` oder lokalisierte `도표:`/`표:`/`코드:`/`그림:`, `[Diagram: ...]`, inline `{title="..."}` / `{caption="..."}`).
- **Diagramme (`SVG` & `format: png`) & LaTeX-Mathematik**:
  - Rendert **Mermaid**, **PlantUML**, **D2**, **Graphviz (`dot`)**, **draw.io** und **LaTeX** (`$...$`, `$$...$$`, einschließlich einzeiliger nummerierter Gleichungen wie `$$...$$ (8.1)`, ohne in nachfolgende Blöcke zu lecken).
  - Diagrammkarten bieten **`Quelle`** (mit `Kopieren` oben rechts) und **`Bild kopieren`** (kopiert PNG in die Zwischenablage); `#| format: png` oder `{plantuml format=png}` rendert das Diagramm als PNG-`<img>`. Konfigurieren Sie lokale CLI-Pfade (`plantuml`, `d2`, `javaHome`) oder Kroki unter **Einstellungen → Allgemein → Diagramme**.
- **Ausführbare Codeblöcke (§13) & `.cache/<label>` (§13.5, §14.4)**:
  - Codeblöcke (`{python run}`, `{node run}`, `{sh run}`, `{pwsh run}`) werden **nur dann** ausgeführt, wenn sowohl `execute: true` im Frontmatter **als auch** **Einstellungen → Vorschau → Codeblöcke ausführen** aktiviert sind (Zeitlimit 1–60 s; Ausgabelimit 256 KB). Fügen Sie `#| label: my_result` (`cache: true`) hinzu, um hash-geprüfte Ausgaben in `<docDir>/.cache/<label>.json` zu speichern.
- **Akademische Zitate (`@citekey`) & Einbettungen**:
  - Autovervollständigen von `@citekey` aus `.bib`- / CSL-JSON-Dateien im Arbeitsbereich, Rendern von `(Autor, Jahr)`-Zitaten und `# References`, Einbetten von Notizen/Abschnitten über `![[note]]` / `![[note#Heading]]`, Erstellen von `::::{.tabset}`-Blöcken, Einfügen von `kbd:[...]`-Tastenkappen und Verwenden von `<!-- pb -->` / `.only-pdf` / `.only-html`.

---

### 5. Wissensgraph, Backlinks, verschachtelte Tags, Referenzbereich & Diagnosen

- **Backlinks & verschachtelte `#tags` (Registerkarte `Links`)**: Durchsuchen Sie eingehende **Backlinks**, **Unverlinkte Erwähnungen** und hierarchische **verschachtelte `#parent/child`-Tags** (mit **Tag umbenennen** im gesamten Arbeitsbereich).
- **Interaktiver Wissensgraph (`Ansicht → Wissensgraph...`)**: Wechseln Sie zwischen **Arbeitsbereich**, **Lokal (1 Hop)** und **Lokal (2 Hops)** mit Suchfilter, Tag-/Waisen-Schaltern, Ziehen/Verschieben/Zoomen und Klick-zum-Öffnen-Navigation.
- **Seitlicher Referenznotiz-Bereich (`Ansicht → Referenznotiz-Bereich umschalten`)**: Fixieren Sie beliebige Notizen neben dem aktiven Editor mit Umschalter **Gerendert / Quelle** (auch über Rechtsklick im Explorer → **Als Referenznotiz öffnen**).
- **Link-Refactoring & Diagnosen**: Das Umbenennen einer `.md`-Datei aktualisiert automatisch Links im Arbeitsbereich; **Ansicht → Links & Assets im Arbeitsbereich prüfen...** meldet defekte Links, fehlende Bilder und unreferenzierte Waisen-Assets (mit sicherer Bereinigung).

---

### 6. Suche, Quellcodeverwaltung (Git), Git Graph & Dateiintegrität

- **Suchen und Ersetzen (`Ctrl+F`, `Ctrl+H`) & Suche in Dateien (`Ctrl+Shift+F`)**: Groß-/Kleinschreibung (`Aa`), ganzes Wort (`ab`), regulärer Ausdruck (`.*` mit `$0`/`$1`), Suche in Auswahl, synchrones Scrollen in Vorschau/Geteilter Ansicht und **Alle ersetzen** im gesamten Arbeitsbereich.
- **Integriertes Git, Git-Klon & Git Graph (Registerkarte `Git`)**:
  - Klonen Sie über **Datei → Von Git-Server öffnen...** (normalisierte HTTPS-/SSH-URLs und Verlauf kürzlicher Repositorys).
  - Verwalten Sie **Gestagte Änderungen / Änderungen**, Inline-Diff-Vorschau, **Commit / Amend / Letzten Commit rückgängig machen**, **Branches**, **Stashes**, **Fetch / Pull / Push / Sync**, **Remotes / Git-Konfiguration / Zugriffstokens**, 3-Wege-Konflikthelfer, die **Git-Diff-Randleiste** im Editor sowie einen visuellen **Git Graph**.
- **Schutz vor externen Änderungen & 3-Wege-Merge**: Saubere Dateien werden bei Aktualisierungen auf der Festplatte automatisch neu geladen; geänderte Dateien bieten einen **3-Wege-Merge** (`Meins verwenden`, `Disc verwenden`, `Beide behalten`) oder Diff-Vergleich.

---

### 7. Integrierte PDF- & Bildbetrachter, Export-Erweiterungen, Folien & Drucken

- **Integrierte PDF- und Bildbetrachter-Registerkarten**:
  - Das Öffnen einer `.pdf`-Datei zeigt sie in einer dedizierten Viewer-Registerkarte mit auswählbarem Text und automatischem Neuladen, wenn sie auf der Festplatte aktualisiert wird.
  - Das Öffnen einer Bilddatei (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.bmp`, `.ico`, `.avif`, `.tiff`) öffnet die schreibgeschützte Bildbetrachter-Registerkarte (Abzeichen `IMG`) mit Zoomsteuerung (`−`, `+`, `Anpassen`, `100%`), Anzeige der Originalgröße, `Neu laden` und `Extern öffnen`.
- **Integrierter Export (`Datei → Exportieren → PDF / PNG / JPG / HTML`)**:
  - Mehrseitiger PDF-/Bildvorschau-Dialog mit exakter **Papiergröße** (`A4` / `Letter`), **Ausrichtung**, **Seitenbereichen** (`1-3, 5`), `<!-- pb -->`-Seitenumbrüchen, 6-Positionen-**Kopf- und Fußzeilen** Links/Mitte/Rechts (Text-Tokens + `PNG`/`JPG`-Bilder) mit feinen randlosen Trennlinien, Wasserzeichen und Miniaturansichten.
- **Modulare Export-Erweiterungen (`Erweiterungen → Exporter verwalten...`)**:
  - Installieren Sie zusätzliche Formate bei Bedarf über **`firegong/SuperMark-extensions`**: **HWPX (`.hwpx`)**, **Word (`.docx`)**, **EPUB (`.epub`)**, **Eigenständiges HTML (Pandoc)**, **Obsidian Markdown (`.md`)**, **Interaktive Folien (`.html`)**, **Gestalteter Webartikel (`.html`)** und **AsciiDoc (`.adoc`)**. Installierte Exporter erscheinen dynamisch unter **Datei → Exportieren** und in der **Befehlspalette**.
- **Pfade externer Werkzeuge (`Einstellungen → Allgemein / Diagramme`)**: Erkennt `pandoc`, `java`, `plantuml`, `d2`, `graphviz` (`dot`) und `git` automatisch mit Verbindungsstatus-Indikatoren und manuellen Pfadüberschreibungen.
- **Foliendvorschau (`Ansicht → Foliendvorschau`) & nicht abgeschnittener Druck (`Ctrl+P`)**.

---

### 8. Themes, Typografie, Vorlagen, Erweiterungen & Über / Lizenzen

- **Gepaarte Themes & Typografie**:
  - Enthält das integrierte **SuperMark**-Hell/Dunkel-Theme-Paar; installieren Sie gepaarte Hell- und Dunkel-Theme-Erweiterungen über **Erweiterungen → Theme verwalten...** (Einzelmodus-Themes werden gefiltert, und ein Dual-Modus-Starter-Generator erstellt `supermark-theme-sample.js`), wechseln Sie dann über **Ansicht → Heller Modus / Dunkler Modus**.
  - Passen Sie UI- und Seitenleisten-Schriften (`window.uiFontSize`, `window.uiFontFamily`, `window.sidebarFontSize`, `window.sidebarFontFamily`), Editor-Schriften und die CSS-Typografie der Vorschau pro Theme unter **Einstellungen** an.
- **Einfügen von Zwischenablagebildern, Vorlagen & Textersetzungen**: Fügen Sie Zwischenablagebilder direkt in `assets/` ein (oder `${documentBaseName}` / `.textbundle`), erstellen Sie Dokumente aus `.md`-Vorlagen (`Datei → Neu aus Vorlage...` mit `{{date}}`, `{{title}}`, `{{cursor}}` usw.) und konfigurieren Sie Symbolersetzungen oder benutzerdefinierte `editor.keybindings`.
- **Modulare Erweiterungen (`Theme verwalten`, `Parser verwalten`, `Exporter verwalten`) & Entwickler-API**:
  - Verwalten Sie gepaarte Themes, optionale Parser und Export-Erweiterungen aus `firegong/SuperMark-extensions` (`https://github.com/firegong/SuperMark-extensions.git`) oder schreiben Sie benutzerdefinierte `supermark-*.js`-Skripte (`MarkEdit.registerTheme`, `MarkEdit.registerMarkdownRenderer`, `MarkEdit.registerExporter`, `MarkEdit.secretStorage`). Veraltete `MarkEdit-app/extensions`- und `SuperMark-export-extensions`-Registry-URLs in `extensions.json` werden automatisch migriert.
  - Öffnen Sie **SuperMark → Über SuperMark**, um Versionsabzeichen und `firegong`-Autorenangabe/Artwork zu sehen, und **Hilfe → Lizenzen...** für vollständige MIT-, Schrift- und Drittanbieter-Open-Source-Hinweise.

---

### 9. Tastenkürzel-Referenz

| Aktion | Kürzel (`Windows 11`) |
| --- | --- |
| Neu / Öffnen / Speichern / Speichern unter | `Ctrl+N`, `Ctrl+O`, `Ctrl+S`, `Ctrl+Shift+S` |
| Neue Registerkarte / Registerkarte schließen / Geschlossene Registerkarte wieder öffnen | `Ctrl+T`, `Ctrl+Alt+W`, `Ctrl+Shift+T` |
| Registerkarten wechseln | `Ctrl+Tab`, `Ctrl+PageDown`, `Ctrl+PageUp` |
| Schnell öffnen (`Datei`, `@heading`, `:line`) / Befehlspalette | `Ctrl+Alt+P`, `F1` |
| Geteilte Ansicht / Vorschau | `Ctrl+Shift+P`, `Ctrl+Shift+V` |
| Seitenleiste / Explorer / In Dateien suchen umschalten | `Ctrl+Shift+B` (`Ctrl+B`), `Ctrl+Shift+E`, `Ctrl+Shift+F` |
| Suchen / Ersetzen / Gehe zu Zeile | `Ctrl+F`, `Ctrl+H`, `Ctrl+G` |
| Inhaltsverzeichnis / Dokumentstatistik | `Ctrl+Shift+O`, `Ctrl+Shift+I` |
| Einstellungen | `Ctrl+,` |
| Exportieren / Drucken | **Datei → Exportieren** / `Ctrl+P` |

---

## Repository-Struktur

```text
SuperMark/
├── README.md                                 # Project overview & v1.0.0 User Guide (English)
├── README.ko.md                              # Project overview & v1.0.0 User Guide (Korean)
├── README.ja.md, README.zh-CN.md, README.zh-TW.md, README.es.md, README.fr.md, README.de.md
│                                             # Translations (Japanese, Chinese, Spanish, French, German)
├── LICENSE                                   # MIT License
├── .github/workflows/                        # CI and release workflows (Windows 11)
├── packages/
│   └── core-editor/                          # CoreEditor (CodeMirror 6, Hybrid View, Chrome UI, ts-gyb codegen)
│       ├── src/chrome/                       # Top toolbar, Tabs, Sidebar, Bookmarks, Git Graph, Graph, Settings, About
│       └── src/modules/                      # Markdown/SuperMark renderers, diagram plugins, completions
├── src-tauri/                                # Native host (Rust / Tauri v2)
│   ├── src/bridge/                           # Native↔Web bridge dispatcher, generated DTOs, SecretStorage
│   ├── src/citations.rs                      # BibTeX (.bib) & CSL-JSON indexer
│   ├── src/code_exec.rs                      # Opt-in code chunk runner & .cache/<label> disk cache
│   ├── src/diagrams/                         # Local CLI / Kroki diagram renderer & Java/tool resolver
│   ├── src/document/                         # Session state, encodings, TextBundle/TextPack, versions, watcher
│   ├── src/extensions/                       # User JS/CSS extensions & registry installer
│   ├── src/git.rs                            # Git status, diff, commit, branches, stash, remote sync, clone, graph
│   ├── src/hwpx.rs                           # Native OWPML (.hwpx) generator
│   ├── src/knowledge.rs                      # Backlinks, nested #tags, Knowledge Graph, link refactor, diagnostics
│   ├── src/licenses.rs                       # SuperMark & third-party open-source license notices
│   ├── src/markdown.rs                       # Fast native Rust SuperMark Format parser
│   ├── src/menu/                             # Native menus & dynamic parser/exporter routing
│   ├── src/pages.rs                          # Optional .pages exporter module
│   ├── src/pandoc.rs                         # Pandoc exporter (DOCX/EPUB/HTML + --citeproc)
│   ├── src/pdf.rs                            # Multi-page PDF / PNG / JPG exporter
│   ├── src/platform_integration.rs           # Windows 11 Explorer integration
│   ├── src/search.rs                         # Workspace Search & Replace in Files
│   ├── src/settings/                         # UserSettings & live settings.json synchronization
│   ├── src/templates.rs                      # Document templates backend
│   └── src/updates.rs                        # In-app updater handler
└── scripts/                                  # Build and automation utilities
```

---

## Build & Verifikation

### 1. `CoreEditor`-Frontend-Bundle bauen und testen
```bash
cd packages/core-editor
yarn install
yarn build         # ESLint + TypeScript check + bundled HTML & static assets (dist/)
yarn test:features # Run feature regression suites (test/frontend & core feature suites)
yarn test          # Run full CoreEditor Jest test suites
```

### 2. Tauri-v2-Host (Rust) testen und bauen
```bash
cargo test --manifest-path src-tauri/Cargo.toml      # Run Rust unit tests (173 tests)
cargo build --release --features tauri/custom-protocol --manifest-path src-tauri/Cargo.toml
```

---

## Lizenz & Credits

- Autor: **firegong** (MIT License)
- Basisprojekt: [MarkEdit-app/MarkEdit](https://github.com/MarkEdit-app/MarkEdit) (MIT License, Copyright (c) 2023 cyanzhong and contributors)
- Die vollständige Lizenz und Drittanbieter-Hinweise finden Sie in `LICENSE`, `THIRD_PARTY_NOTICES.md` oder in der App unter **Hilfe → Lizenzen...**.
