<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="SuperMark app icon" width="96" height="96">
</p>

# SuperMark

[English](README.md) · [한국어](README.ko.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [Español](README.es.md) · **Français** · [Deutsch](README.de.md)

**SuperMark** est un éditeur Markdown natif rapide pour **Windows 11**, conçu avec **Tauri v2 (Rust + WebView2)** et **CoreEditor (CodeMirror 6)**.

Il rassemble prise de notes quotidienne, documentation technique, gestion des connaissances personnelles (PKM), contrôle de source Git, diagrammes, citations académiques, marque-pages de lecture, visualiseurs PDF/images intégrés et publication multi-format dans une application de bureau légère.

<p align="center">
  <img src="manual/images/01-workspace-split.png" alt="Espace de travail scindé SuperMark v1.0.0" width="900">
</p>

---

## Documentation et Manuel d'utilisation

Tous les guides détaillés pas à pas, les captures d'écran de l'interface, la référence complète des paramètres et les raccourcis clavier sont regroupés dans le dossier **[`manual/fr/`](manual/fr/README.md)** :

- **Manuel d'utilisation (Français)** : **[manual/fr/README.md](manual/fr/README.md)**
- **Autres langues du manuel** : [English](manual/README.md) · [한국어](manual/ko/README.md) · [日本語](manual/ja/README.md) · [简体中文](manual/zh-CN/README.md) · [繁體中文](manual/zh-TW/README.md) · [Español](manual/es/README.md) · [Deutsch](manual/de/README.md)
- **Spécification SuperMark Format** : **[firegong/Markdown-Super-Set-Format](https://github.com/firegong/Markdown-Super-Set-Format)**
- **Thèmes, parseurs et exportateurs** : **[https://github.com/firegong/SuperMark-extensions.git](https://github.com/firegong/SuperMark-extensions.git)**

| Chapitre | Thèmes abordés |
| --- | --- |
| 01 | [Prise en main et disposition de l'espace de travail](manual/fr/01-getting-started-and-workspace.md) |
| 02 | [Rédaction, édition, vue hybride et plan](manual/fr/02-writing-editing-and-outline.md) |
| 03 | [Marque-pages, propriétés, modèles et panneau de référence](manual/fr/03-bookmarks-properties-templates-and-reference.md) |
| 04 | [SuperMark Format, diagrammes et exécution de code](manual/fr/04-supermark-format-diagrams-and-code.md) |
| 05 | [PKM, rétroliens et graphe de connaissances](manual/fr/05-pkm-and-knowledge-graph.md) |
| 06 | [Contrôle Git, recherche et fiabilité](manual/fr/06-git-search-and-reliability.md) |
| 07 | [Visualiseurs, publication et outils externes](manual/fr/07-viewers-publishing-and-external-tools.md) |
| 08 | [Réglages, thèmes, extensions et raccourcis](manual/fr/08-settings-themes-extensions-and-shortcuts.md) |

---

## Points forts (`v1.0.0`)

- **Espace de travail soigné et interface multilingue (8 langues)** : barre d'outils supérieure SuperBook de `44px` (`Basculer la barre latérale` avec appui long 450 ms pour épingler, accès rapides fichier/dossier/Git, `Modifier / Aperçu / Fractionner`, `Hybride`, `Outils`), barre latérale segmentée à 6 onglets avec masquage automatique/épinglage (`Fichiers`, `Plan`, `Recherche`, `Git`, `Liens`, `Marque-pages`), onglets avec restauration de session et **interface + menus natifs traduits en 8 langues** (`English`, `한국어`, `日本語`, `简体中文`, `繁體中文`, `Español`, `Français`, `Deutsch` + `Suivre le système`).
- **CoreEditor rapide et `SuperMark Format`** : propulsé par CodeMirror 6 avec **Vue hybride** par élément (`livePreviewElements`), commandes slash (`/`), éditeur visuel de tableaux avec collage Excel/TSV et fusion `^^`/`<<`, encadrés faciles à copier, **Caption Guidelines** à 4 catégories, diagrammes Mermaid/PlantUML/D2/Graphviz/draw.io, mathématiques LaTeX, citations `@citekey` et blocs exécutables optionnels `{python run}` / `{node run}` / `{sh run}`.
- **Marque-pages, propriétés, modèles et panneau de référence** : éditeur structuré de **Propriétés YAML**, marqueur unique « Prochaine lecture » + étiquettes multi-emplacements (`.supermark/bookmark.json`) avec repositionnement par texte d'ancrage, **Modèles** réutilisables (`{{date}}`, `{{title}}`, `{{cursor}}`), **Panneau de note de référence** côte à côte et prise en charge `.textbundle`/`.textpack`.
- **PKM et diagnostics de l'espace de travail** : indexation Rust en temps réel pour `[[liens wiki]]`, inclusions `![[note]]`, **Rétroliens et mentions non liées**, étiquettes imbriquées `#parent/child`, **Graphe de connaissances global / local**, **Panneau de note de référence**, marque-pages ancrés avec `.supermark/bookmark.json` et **Vérification des liens et ressources**.
- **Workflow Git complet et fiabilité** : clonage Git direct et pull automatique lorsque le dépôt est propre, badges Explorer (`A` / `M` / `D` / `!`), **gouttière de différences**, **Git Graph**, résolveur de conflits à 3 voies, stockage de jetons chiffré par l'OS (Windows DPAPI), recherche/remplacement multi-fichiers, préservation d'encodage/fins de ligne, `Versions/` locales et récupération Hot Exit.
- **Visualiseurs intégrés et publication modulaire** : ouvrez des `.pdf` (texte sélectionnable) et des images directement en onglets ; exportez nativement en **PDF** (en-têtes/pieds à 6 emplacements avec texte et images PNG/JPG, filets de séparation et filigranes), **PNG**, **JPG** et **HTML** ; et installez des exportateurs **HWPX**, **Word (`.docx`)**, **EPUB**, **Pandoc HTML**, **Obsidian Markdown**, **Diapositives** et **AsciiDoc** depuis `https://github.com/firegong/SuperMark-extensions.git`, ainsi que des thèmes appariés Clair/Sombre et des parseurs optionnels.

---

## Aperçu de l'architecture principale

- **Enveloppe native (Tauri v2 / Rust)** : utilise `WebView2` de Windows 11 à la place d'Electron, avec des commandes Rust asynchrones et des modules dédiés pour les sessions documentaires, Git, recherche multi-fichiers, indexation PKM, citations, diagrammes CLI/Kroki, Pandoc et export PDF.
- **Cœur CodeMirror 6 (`CoreEditor`)** : analyse Markdown Lezer, **Vue hybride** granulaire, décorations de gouttière Git, runtime d'extensions compatible `MarkEdit` et frontend groupé (`dist/index.html` + ressources à la demande).
- **Cycle de vie des documents (`DocumentManager`)** : préservation des encodages (`UTF-8`, `UTF-8 BOM`, `UTF-16LE`, `UTF-16BE`, `EUC-KR/CP949`) et fins de ligne (`CRLF`/`LF`/`CR`), `.textbundle`/`.textpack`, visualiseurs `.pdf`/image, surveillance `notify`, historique local `Versions/` et fusion à 3 voies interactive.
- **Extensions unifiées et mises à jour** : thèmes Clair/Sombre appariés (`colorScheme: "both"`), parseurs et exportateurs vérifiés par SHA-256 depuis [`https://github.com/firegong/SuperMark-extensions.git`](https://github.com/firegong/SuperMark-extensions.git), `MarkEdit.secretStorage` protégé par Windows DPAPI et mises à jour automatiques signées (`latest.json`).

---

## Structure du dépôt

```text
SuperMark/
├── README.md                                 # Présentation du projet (anglais)
├── README.ko.md, README.ja.md, README.zh-CN.md, README.zh-TW.md, README.es.md, README.fr.md, README.de.md
│                                             # Présentations multilingues (8 langues)
├── manual/                                   # Manuel détaillé pour GitHub (8 langues + captures UI)
│   ├── README.md, en/01..08.md               # Manuel en anglais (8 chapitres)
│   ├── ko/, ja/, zh-CN/, zh-TW/, es/, fr/, de/ # Manuels traduits (8 chapitres chacun)
│   └── images/                               # Captures d'écran UI (14 PNG)
├── LICENSE                                   # Licence MIT
├── THIRD_PARTY_NOTICES.md                    # Mentions de licences tierces
├── .github/workflows/                        # Workflows CI et publication (Windows 11)
├── packages/
│   └── core-editor/                          # CoreEditor (CodeMirror 6, Vue hybride, Chrome UI, Aperçu et thèmes)
├── src-tauri/                                # Hôte natif (Rust / Tauri v2)
│   └── src/                                  # bridge, document, extensions, git, knowledge, markdown, menu, pdf, pandoc, search, settings
└── scripts/                                  # Utilitaires de build et d'automatisation
```

---

## Compilation et vérification

### 1. Compiler et tester `CoreEditor`
```bash
cd packages/core-editor
yarn install
yarn build         # ESLint + vérification TypeScript + bundle HTML et ressources statiques (dist/)
yarn test:features # Exécuter les suites de régression fonctionnelle
yarn test          # Exécuter l'ensemble des tests Jest de CoreEditor
```

### 2. Tester et compiler l'hôte natif Tauri v2 (Rust)
```bash
cargo test --manifest-path src-tauri/Cargo.toml
cargo build --release --features tauri/custom-protocol --manifest-path src-tauri/Cargo.toml
```

---

## Licence et crédits

- Auteur : **firegong** (Licence MIT)
- Inspiré par : [MarkEdit-app/MarkEdit](https://github.com/MarkEdit-app/MarkEdit) (Licence MIT, Copyright (c) 2023 cyanzhong et contributeurs)
- Consultez `LICENSE`, `THIRD_PARTY_NOTICES.md` ou **Aide → Licences...** dans l'application.
