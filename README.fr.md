<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="SuperMark app icon" width="96" height="96">
</p>

# SuperMark

[English](README.md) · [한국어](README.ko.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [Español](README.es.md) · **Français** · [Deutsch](README.de.md)

**SuperMark** est un éditeur Markdown pour **Windows 11**, construit avec **Tauri v2 (Rust + WebView2)**.

SuperMark associe une enveloppe native légère à **CoreEditor (CodeMirror 6)**, **SuperMark Format**, la gestion de code source Git de l'espace de travail, la navigation par graphe de connaissances, les citations BibTeX/CSL, les marque-pages de lecture, la publication via Pandoc et PDF/images, un visualiseur PDF intégré, des diagrammes et des blocs de code exécutables dans une seule application de bureau rapide.

Consultez [README.ko.md](README.ko.md) pour le guide d'utilisation coréen et le [dépôt SuperMark Format](https://github.com/firegong/Markdown-Super-Set-Format) pour la spécification complète du balisage.

---

## Points forts et nouveautés (`v1.0.0`)

- **Barre d'outils de bureau SuperBook et barre latérale segmentée à masquage automatique/épinglage** : barre supérieure pleine largeur de 44 px avec actions rapides à gauche (`Basculer la barre latérale` avec **appui long de 450 ms pour épingler/désépingler**, `Ouvrir un fichier`, `Ouvrir un dossier`, `Ouvrir depuis un serveur Git`, `Ouverture rapide`, `Paramètres`), sélecteur central de mode `Modifier / Aperçu / Fractionner` et pastilles d'action à droite (`Numéros de ligne`, `Propriétés`, `Marque-pages`, `Hybride`, `Outils`). La barre latérale horizontale à 6 onglets (`Fichiers`, `Plan`, `Recherche`, `Git`, `Liens`, `Marque-pages`) se masque automatiquement lorsque l'éditeur prend le focus ou lorsque l'on clique à l'extérieur, sauf si elle est épinglée.
- **Visualiseurs PDF et d'images intégrés + publication multi-format extensible** : ouvrez des documents `.pdf` avec texte sélectionnable et des fichiers image (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.bmp`, `.ico`, `.avif`, `.tiff`) directement dans des onglets de visualisation SuperMark (`Ajuster` / `100%` / zoom, `Recharger`, `Ouvrir en externe`). Exportez nativement en **PDF / PNG / JPG / HTML** (y compris en-têtes/pieds de page à 6 emplacements avec texte et images PNG/JPG), ou installez des exportateurs optionnels depuis **Extensions → Gérer les exportateurs...** (`firegong/SuperMark-extensions`) pour **HWPX (`.hwpx`)**, **Word (`.docx`)**, **EPUB (`.epub`)**, **HTML autonome (Pandoc)**, **Obsidian Markdown**, **Diapositives interactives**, **Article web stylisé** et **AsciiDoc**.
- **Gestion complète de Git, pull automatique, badges de l'Explorateur, Git Graph et gouttière de différences** : clonez des dépôts directement via la barre d'outils ou **Fichier → Ouvrir depuis un serveur Git...**, effectuez un pull automatique des branches propres en retard sur origin à l'ouverture d'un dossier (`git_auto_pull_on_open`), affichez les badges de statut Git **`A` / `M` / `D` / `!`** en direct dans l'Explorateur, inspectez les marqueurs en ligne de la **gouttière de différences Git** et gérez **Indexer / Désindexer / Commit / Amend / Annuler / Branches / Stash / Fetch / Pull / Push / Sync / Conflits / Jetons et distants**, ainsi qu'un **Git Graph** à la VS Code.
- **Marque-pages d'espace de travail et configuration JSON des étiquettes (`.supermark/bookmark.json`)** : suivez votre « Prochaine position de lecture » (une par document) avec des étiquettes de lecture multi-emplacements (`reading`, `revisit`, `important`, `todo` ou étiquettes personnalisées), avec repositionnement des lignes par texte d'ancrage, mise en marque-page et mise en forme de la sélection dans l'Aperçu (`Surligner`, `Gras`, `Italique`), et définitions d'étiquettes modifiables dans `<dossier>/.supermark/bookmark.json`.
- **Édition interactive du plan, PKM et publication académique** : réorganisez et remontez/descendez les sections de titres depuis le panneau **Plan**, explorez les **Rétroliens** indexés, les **Étiquettes imbriquées `#parent/child`**, le **Graphe de connaissances** (Espace de travail / Local 1 saut et 2 sauts), le **Panneau de note de référence**, la **Vérification des liens et ressources de l'espace de travail**, l'autocomplétion `.bib`/CSL-JSON `@citekey`, la **Vue hybride** avec bascules par élément (`livePreviewElements`), les blocs exécutables **SuperMark Format** (`{python run}`, `{node run}`, `{sh run}` + `.cache/<label>`) et **À propos de SuperMark** / **Aide → Licences...**.

---

## Aperçu de l'architecture principale

- **Enveloppe native (Tauri v2 / Rust)** : utilise `WebView2` de Windows 11 au lieu d'Electron, propulsée par des commandes Rust asynchrones (`AsyncFileDialog` / `AsyncMessageDialog`) et des modules natifs pour les sessions de documents, la recherche, Git, l'indexation du graphe de connaissances, les citations, Pandoc, le rendu PDF et l'exécution de diagrammes en CLI.
- **Cœur CodeMirror 6 (`CoreEditor`)** : analyse Markdown via Lezer avec **Vue hybride** granulaire (`livePreview` et `livePreviewElements`), décorations de gouttière de différences Git, environnement d'exécution des extensions CodeMirror (API `MarkEdit`) et interface regroupée en un seul fichier (`dist/index.html` + `dist/vendor/`, `dist/fonts/`, `dist/assets/` chargés à la demande).
- **Cycle de vie complet des documents (`DocumentManager`)** :
  - Détection et préservation automatiques des encodages (`UTF-8`, `UTF-8 BOM`, `UTF-16LE`, `UTF-16BE`, `EUC-KR/CP949`) et des fins de ligne (`CRLF`/`LF`/`CR`)
  - Répertoires natifs `.textbundle`, archives `.textpack` (`Fichier → Ouvrir TextBundle...`) et onglets de visualisation `.pdf`
  - Surveillance en temps réel des fichiers externes, du dossier d'espace de travail et de `settings.json` (`notify`), récupération après fermeture brutale, historique local `Versions/` avec nettoyage selon la durée de rétention et **Fusion à 3 voies** interactive en cas de conflit d'édition externe
- **Intégration OS, extensions et mise à jour** : intégration au menu contextuel de l'Explorateur Windows 11, paire de thèmes Clair/Sombre **SuperMark** intégrée + thèmes utilisateur/GitHub extensibles (`scripts/*.js`, `styles/*.css`, générateur d'exemples personnalisable), `MarkEdit.secretStorage` protégé par l'OS (Windows DPAPI) et mises à jour automatiques signées dans l'application (`latest.json`).

---

## Guide d'utilisation (v1.0.0)

### 1. Disposition du bureau, barre supérieure, onglets et barre latérale

- **Barre d'outils supérieure (`44px`)** :
  - **Groupe gauche** : **Basculer la barre latérale** (clic court affiche/masque ; **appui long ~450 ms** épingle/désépingle la barre latérale avec un badge d'épingle), **Ouvrir un fichier**, **Ouvrir un dossier**, **Ouverture rapide** et **Paramètres**.
  - **Sélecteur segmenté central** : passez des modes **Modifier**, **Aperçu** et **Fractionner** en un clic.
  - **Groupe droit** : activer les **Numéros de ligne** (visibles en Modifier/Fractionner), ouvrir les **Propriétés du document**, ouvrir la fenêtre **Marque-pages**, activer la **Vue hybride** ou ouvrir le menu **Outils** (`Propriétés`, `Vue hybride`, `Position de lecture`, `Graphe`, `Panneau de référence`, `Palette de commandes`, `Clonage Git`, `Gérer le thème`, `Exporter en PDF`, `Paramètres`).
- **Barre latérale segmentée à 6 onglets** :
  - Basculez entre **Fichiers**, **Plan**, **Recherche**, **Git**, **Liens** et **Marque-pages** depuis la barre segmentée supérieure.
  - Par défaut, une barre latérale non épinglée se masque automatiquement lorsque l'on clique à l'extérieur ou que l'on saisit dans l'éditeur ; maintenez **Basculer la barre latérale** appuyée (ou utilisez l'épinglage dans **Affichage / Fenêtre**) pour la maintenir ancrée en permanence.
- **Explorateur et cycle de vie de l'espace de travail** :
  - Ouvrez des fichiers Markdown (`.md`), texte brut (`.txt`), code source (`.rs`, `.py`, `.ts`, `.js`, `.c`, `.cpp`, `.json`, `.yaml`, etc.), des paquets `.textbundle`/`.textpack`, des documents `.pdf` ou des fichiers image (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.bmp`, `.ico`, `.avif`, `.tiff`) via **Fichier → Ouvrir...** (`Ctrl+O`), **Fichier → Ouvrir TextBundle...**, un clic/menu contextuel dans l'Explorateur ou par glisser-déposer.
  - **Fichier → Ouvrir un dossier...** ouvre un dossier d'espace de travail (affichant les dossiers commençant par un point comme `.supermark`, `.github`, `.obsidian`), effectue automatiquement un pull des modifications Git en avance rapide lorsque l'état est propre, affiche des badges de statut Git **`A` / `M` / `D` / `!`** sur les fichiers et dossiers modifiés et s'actualise automatiquement en cas de changement de fichier externe. Fermez le dossier actif à tout moment avec **Fichier → Fermer le dossier**.
  - Clic droit sur les éléments de l'Explorateur pour **Nouveau fichier**, **Nouveau dossier**, **Renommer**, **Supprimer**, **Ouvrir comme note de référence** et **Afficher dans le gestionnaire de fichiers**.
- **Onglets de documents arrondis et restauration de session** :
  - Gérez plusieurs notes ouvertes dans des onglets de style navigateur en haut de la fenêtre, en conservant la position de défilement, la pile d'annulation et l'état non enregistré de chaque onglet (`Ctrl+T` nouvel onglet, `Ctrl+Alt+W` fermer l'onglet, `Ctrl+Shift+T` rouvrir l'onglet fermé, `Ctrl+Tab` / `Ctrl+PageDown` / `Ctrl+PageUp` changer d'onglet, clic droit pour épingler/fermer les autres). Activez **Général → Comportement au démarrage → Dernière session** pour restaurer automatiquement les onglets ouverts et le dernier dossier d'espace de travail.
- **Barre d'état inférieure interactive** :
  - À gauche, la langue active (`Markdown`, langue source, etc.) ; à droite, des éléments cliquables **`Ln X, Col Y`** (Aller à la ligne), **`LF`/`CRLF`/`CR`** (changer les fins de ligne), l'encodage, le temps de lecture (`~N min de lecture`) et la progression des mots/objectif.

---

### 2. Modes d'éditeur, vue hybride, éditeur de plan et outils de productivité

- **Modes d'affichage et vue hybride** :
  - **Modifier** : éditeur de source CodeMirror 6 pur avec surbrillance pleine largeur de la ligne active et indicateur de défilement superposé.
  - **Vue hybride** (basculable via **Paramètres → Éditeur → Vue hybride** ou le bouton **Hybride** en haut à droite) : rendu en ligne en direct dans l'éditeur qui masque la syntaxe Markdown des lignes inactives et affiche les tableaux interactifs (`+ Ligne`, `+ Colonne`, `Aligner`, `Modifier`), les images, les diagrammes, les inclusions `![[note]]`, les mathématiques, les encadrés et les cases à cocher. Ajustez finement les éléments rendus en ligne dans `livePreviewElements` sous **Paramètres → Éditeur**. *(Les widgets en ligne de la vue hybride sont suspendus proprement en **Vue fractionnée** pour garder les deux panneaux lisibles.)*
  - **Aperçu** (`Ctrl+Shift+V`) et **Vue fractionnée** (`Ctrl+Shift+P`) : synchronisation bidirectionnelle du défilement (**Affichage → Synchroniser le défilement de l'aperçu**) et défilement synchronisé des résultats de **Rechercher**.
- **Éditeur interactif de plan** :
  - Ouvrez l'onglet latéral **Plan** pour naviguer entre les titres, déplacer les sections/titres vers le haut ou le bas, ou promouvoir/rétrograder les niveaux de titre directement dans votre document.
- **Ouverture rapide (`Ctrl+Alt+P`), palette de commandes (`F1`) et commandes slash (`/`)** :
  - `Ctrl+Alt+P` ouvre les fichiers de l'espace de travail avec une recherche floue (`@heading` saute aux titres ; `:line` saute à un numéro de ligne). `F1` (ou `>` dans Ouverture rapide) recherche toutes les commandes avec des badges de raccourcis en direct.
  - Tapez `/` sur une nouvelle ligne ou après un espace pour insérer des titres, encadrés, diagrammes Mermaid/PlantUML/D2/Graphviz, blocs mathématiques, tableaux, `TabSet`, légendes ou sauts de page.
- **Autocomplétion de mots, barre de sélection et propriétés YAML** :
  - **Paramètres → Assistant → Suggérer en cours de frappe** fournit une autocomplétion des mots du document (y compris les termes Unicode/CJK).
  - La sélection de texte fait apparaître une **barre de sélection** flottante ; le frontmatter YAML est rendu sous forme de **carte de propriétés** modifiable (`title`, `author`, `date`, `tags`, `execute`, champs personnalisés), accessible depuis la barre supérieure ou l'en-tête de l'éditeur.
- **Éditeur visuel de tableaux et collage Excel/TSV** :
  - Naviguez entre les cellules avec `Tab` / `Shift+Tab` / `Enter`, avec alignement des caractères pleine largeur CJK et conservation des fusions `^^` et `<<` de SuperMark ; le collage de tableaux HTML ou TSV les convertit automatiquement en Markdown (`Ctrl+Shift+V` colle en texte brut).

---

### 3. Marque-pages et étiquettes de lecture (`.supermark/bookmark.json`)

- **Enregistrer et parcourir les positions de lecture** :
  - Cliquez sur la pastille **Marque-pages** en haut à droite, utilisez l'onglet latéral **Marque-pages**, faites un clic droit dans l'Éditeur/Aperçu (**Marque-page / Étiquette…**) ou sélectionnez du texte dans l'**Aperçu** (qui propose aussi les actions de mise en forme **Surligner**, **Gras** et **Italique**) pour enregistrer une position de lecture étiquetée.
  - La **Prochaine position de lecture (`reading`)** intégrée, unique par document, suit l'endroit où vous avez arrêté de lire ; les étiquettes multi-emplacements (`revisit`, `important`, `todo`) et personnalisées rassemblent des passages clés avec des notes facultatives.
  - **Repositionnement de lignes robuste** : lorsque les lignes se décalent suite à des modifications, SuperMark repositionne les marque-pages à l'aide des fragments de texte d'ancrage enregistrés.
- **Stockage JSON de l'espace de travail et étiquettes personnalisées (`.supermark/bookmark.json`)** :
  - L'ouverture d'un dossier d'espace de travail initialise `<dossier>/.supermark/bookmark.json` (en migrant automatiquement tout ancien `.supermark/bookmarks.json`), avec des préréglages `"tags"` et des entrées `"bookmarks"` configurables :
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
  - Cliquez sur **`⚙️ bookmark.json`** dans le panneau Marque-pages pour ouvrir `.supermark/bookmark.json` dans un onglet de l'éditeur ; l'enregistrement met immédiatement à jour les préréglages et filtres d'étiquettes.

---

### 4. SuperMark Format : encadrés, légendes, diagrammes, blocs exécutables et citations

- **Analyseurs Markdown** : **SuperMark Format** (`super`, accéléré par le rendu natif Rust) est inclus comme analyseur par défaut. Installez des analyseurs optionnels (**Extended Markdown**, **GitHub Flavored Markdown**, **CommonMark**, **micromark**, **gMarkdown**) à la demande depuis **Extensions → Gérer les analyseurs...** (`firegong/SuperMark-extensions`) et basculez-les dans **Affichage → Analyseur Markdown** ou **Paramètres**.
- **Encadrés faciles à copier et style des citations en bloc** :
  - `> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]`, `> [!CAUTION]`, les alias Obsidian et les encadrés repliables `> [!tip]+` / `> [!bug]-` sont rendus avec des symboles Unicode (`ⓘ`, `✦`, `‼︎`, `⚠︎`, `⊘`) afin que la copie vers Word, Google Docs ou Notion conserve proprement les icônes. Les tableaux imbriqués, le gras et l'italique à l'intérieur des citations en bloc suivent la palette du thème des citations.
- **Guide des légendes SuperMark (4 types de blocs)** :
  - Activez **Paramètres → Aperçu → Guide des légendes SuperMark** pour une numérotation unifiée sur les **diagrammes**, **tableaux**, **blocs de code** et **figures** (`<!-- diagram/table/code/figure title="..." -->`, `Diagram:`/`Table:`/`Code:`/`Figure:` ou les formes localisées `도표:`/`표:`/`코드:`/`그림:`, `[Diagram: ...]`, en ligne `{title="..."}` / `{caption="..."}`).
- **Diagrammes (`SVG` et `format: png`) et mathématiques LaTeX** :
  - Rendu de **Mermaid**, **PlantUML**, **D2**, **Graphviz (`dot`)**, **draw.io** et **LaTeX** (`$...$`, `$$...$$`, y compris les équations numérotées sur une ligne comme `$$...$$ (8.1)` sans fuite vers les blocs suivants).
  - Les cartes de diagramme proposent **`Source`** (avec `Copier` en haut à droite) et **`Copier l'image`** (copie le PNG dans le presse-papiers) ; `#| format: png` ou `{plantuml format=png}` rend le diagramme comme `<img>` PNG. Configurez les chemins CLI locaux (`plantuml`, `d2`, `javaHome`) ou Kroki dans **Paramètres → Général → Diagrammes**.
- **Blocs de code exécutables (§13) et `.cache/<label>` (§13.5, §14.4)** :
  - Les blocs de code (`{python run}`, `{node run}`, `{sh run}`, `{pwsh run}`) s'exécutent **uniquement lorsque** `execute: true` dans le frontmatter **et** **Paramètres → Aperçu → Exécuter les blocs de code** sont tous deux activés (délai d'expiration de 1 à 60 s ; limite de sortie de 256 Ko). Ajoutez `#| label: my_result` (`cache: true`) pour conserver les sorties vérifiées par hachage dans `<docDir>/.cache/<label>.json`.
- **Citations académiques (`@citekey`) et inclusions** :
  - Autocomplétez `@citekey` depuis les fichiers `.bib` / CSL-JSON de l'espace de travail, rendu des citations `(Auteur, Année)` et de `# References`, incluez des notes/sections via `![[note]]` / `![[note#Heading]]`, construisez des blocs `::::{.tabset}`, insérez des touches `kbd:[...]` et utilisez `<!-- pb -->` / `.only-pdf` / `.only-html`.

---

### 5. Graphe de connaissances, rétroliens, étiquettes imbriquées, panneau de référence et diagnostics

- **Rétroliens et `#tags` imbriquées (onglet `Liens`)** : parcourez les **Rétroliens** entrants, les **Mentions non liées** et les **Étiquettes imbriquées `#parent/child`** hiérarchiques (avec **Renommer l'étiquette** sur tout l'espace de travail).
- **Graphe de connaissances interactif (`Affichage → Graphe de connaissances...`)** : basculez entre les vues **Espace de travail**, **Local (1 saut)** et **Local (2 sauts)** avec filtrage par recherche, bascules étiquettes/orphelins, glisser/déplacer/zoom et navigation par clic pour ouvrir.
- **Panneau de note de référence côte à côte (`Affichage → Basculer le panneau de note de référence`)** : épinglez n'importe quelle note à côté de l'éditeur actif avec bascule **Rendu / Source** (également via clic droit dans l'Explorateur → **Ouvrir comme note de référence**).
- **Refactorisation des liens et diagnostics** : renommer un fichier `.md` met automatiquement à jour les liens de l'espace de travail ; **Affichage → Vérification des liens et ressources de l'espace de travail...** signale les liens cassés, les images manquantes et les ressources orphelines non référencées (avec nettoyage sûr).

---

### 6. Recherche, contrôle de code source (Git), Git Graph et intégrité des fichiers

- **Rechercher et remplacer (`Ctrl+F`, `Ctrl+H`) et rechercher dans les fichiers (`Ctrl+Shift+F`)** : respect de la casse (`Aa`), mot entier (`ab`), expressions régulières (`.*` avec `$0`/`$1`), rechercher dans la sélection, défilement synchronisé Aperçu/Fractionné et **Tout remplacer** sur tout l'espace de travail.
- **Git intégré, clonage Git et Git Graph (onglet `Git`)** :
  - Clonez via **Fichier → Ouvrir depuis un serveur Git...** (URL HTTPS/SSH normalisées et historique des dépôts récents).
  - Gérez **Modifications indexées / Modifications**, aperçu des différences en ligne, **Commit / Amend / Annuler le dernier commit**, **Branches**, **Stashes**, **Fetch / Pull / Push / Sync**, **Distants / Configuration Git / Jetons d'accès**, assistant de conflits à 3 voies, **gouttière de différences Git** dans l'éditeur et **Git Graph** visuel.
- **Protection contre les modifications externes et fusion à 3 voies** : les fichiers propres sont rechargés automatiquement lors d'une mise à jour sur le disque ; les fichiers modifiés proposent une **Fusion à 3 voies** (`Utiliser le mien`, `Utiliser le disque`, `Conserver les deux`) ou une comparaison de différences.

---

### 7. Visualiseurs PDF et d'images intégrés, extensions d'export, diapositives et impression

- **Onglets intégrés de visualisation PDF et d'images** :
  - L'ouverture de tout fichier `.pdf` l'affiche dans un onglet de visualisation dédié avec texte sélectionnable et rechargement automatique en direct lorsqu'il est mis à jour sur le disque.
  - L'ouverture de tout fichier image (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.bmp`, `.ico`, `.avif`, `.tiff`) ouvre l'onglet de visualisation d'images en lecture seule (badge `IMG`) avec contrôles de zoom (`−`, `+`, `Ajuster`, `100%`), lecture des dimensions naturelles, `Recharger` et `Ouvrir en externe`.
- **Export intégré (`Fichier → Exporter → PDF / PNG / JPG / HTML`)** :
  - Fenêtre modale d'aperçu multipage PDF/image avec **Format de papier** exact (`A4` / `Letter`), **Orientation**, **Plages de pages** (`1-3, 5`), sauts de page `<!-- pb -->`, **en-têtes et pieds de page** à 6 emplacements Gauche/Centre/Droite (jetons de texte + images `PNG`/`JPG`), avec fines lignes de séparation sans bordure, filigranes et vignettes.
- **Extensions d'export modulaires (`Extensions → Gérer les exportateurs...`)** :
  - Installez des formats supplémentaires à la demande depuis **`firegong/SuperMark-extensions`** : **HWPX (`.hwpx`)**, **Word (`.docx`)**, **EPUB (`.epub`)**, **HTML autonome (Pandoc)**, **Obsidian Markdown (`.md`)**, **Diapositives interactives (`.html`)**, **Article web stylisé (`.html`)** et **AsciiDoc (`.adoc`)**. Les exportateurs installés apparaissent dynamiquement dans **Fichier → Exporter** et la **Palette de commandes**.
- **Chemins des outils externes (`Paramètres → Général / Diagrammes`)** : détecte automatiquement `pandoc`, `java`, `plantuml`, `d2`, `graphviz` (`dot`) et `git` avec des indicateurs d'état de connexion et des remplacements manuels de chemin.
- **Aperçu des diapositives (`Affichage → Aperçu des diapositives`) et impression sans coupure (`Ctrl+P`)**.

---

### 8. Thèmes, typographie, modèles, extensions et À propos / Licences

- **Thèmes appariés et typographie** :
  - Inclut la paire de thèmes Clair/Sombre **SuperMark** intégrée ; installez des extensions de thèmes appariés Clair et Sombre via **Extensions → Gérer le thème...** (les thèmes en mode unique sont filtrés, et un générateur de départ à double mode crée `supermark-theme-sample.js`), puis basculez via **Affichage → Mode clair / Mode sombre**.
  - Personnalisez les polices de l'interface et de la barre latérale (`window.uiFontSize`, `window.uiFontFamily`, `window.sidebarFontSize`, `window.sidebarFontFamily`), les polices de l'éditeur et la typographie CSS de l'aperçu par thème dans **Paramètres**.
- **Collage d'images du presse-papiers, modèles et remplacements de texte** : collez des images du presse-papiers directement dans `assets/` (ou `${documentBaseName}` / `.textbundle`), créez des documents à partir de modèles `.md` (`Fichier → Nouveau depuis un modèle...` avec `{{date}}`, `{{title}}`, `{{cursor}}`, etc.) et configurez des remplacements de symboles ou des `editor.keybindings` personnalisés.
- **Extensions modulaires (`Gérer le thème`, `Gérer les analyseurs`, `Gérer les exportateurs`) et API développeur** :
  - Gérez les thèmes appariés, analyseurs optionnels et extensions d'export depuis `firegong/SuperMark-extensions` (`https://github.com/firegong/SuperMark-extensions.git`), ou écrivez des scripts personnalisés `supermark-*.js` (`MarkEdit.registerTheme`, `MarkEdit.registerMarkdownRenderer`, `MarkEdit.registerExporter`, `MarkEdit.secretStorage`). Les anciennes URL de registre `MarkEdit-app/extensions` et `SuperMark-export-extensions` dans `extensions.json` sont migrées automatiquement.
  - Ouvrez **SuperMark → À propos de SuperMark** pour voir le badge de version et l'attribution/illustration de l'auteur `firegong`, et **Aide → Licences...** pour les mentions complètes MIT, polices et licences open source tierces.

---

### 9. Référence des raccourcis clavier

| Action | Raccourci (`Windows 11`) |
| --- | --- |
| Nouveau / Ouvrir / Enregistrer / Enregistrer sous | `Ctrl+N`, `Ctrl+O`, `Ctrl+S`, `Ctrl+Shift+S` |
| Nouvel onglet / Fermer l'onglet / Rouvrir l'onglet fermé | `Ctrl+T`, `Ctrl+Alt+W`, `Ctrl+Shift+T` |
| Changer d'onglet | `Ctrl+Tab`, `Ctrl+PageDown`, `Ctrl+PageUp` |
| Ouverture rapide (`Fichier`, `@heading`, `:line`) / Palette de commandes | `Ctrl+Alt+P`, `F1` |
| Vue fractionnée / Aperçu | `Ctrl+Shift+P`, `Ctrl+Shift+V` |
| Basculer la barre latérale / l'Explorateur / Rechercher dans les fichiers | `Ctrl+Shift+B` (`Ctrl+B`), `Ctrl+Shift+E`, `Ctrl+Shift+F` |
| Rechercher / Remplacer / Aller à la ligne | `Ctrl+F`, `Ctrl+H`, `Ctrl+G` |
| Table des matières / Statistiques du document | `Ctrl+Shift+O`, `Ctrl+Shift+I` |
| Paramètres | `Ctrl+,` |
| Exporter / Imprimer | **Fichier → Exporter** / `Ctrl+P` |

---

## Structure du dépôt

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

## Compilation et vérification

### 1. Compilation et tests du bundle frontend `CoreEditor`
```bash
cd packages/core-editor
yarn install
yarn build         # ESLint + TypeScript check + bundled HTML & static assets (dist/)
yarn test:features # Run feature regression suites (test/frontend & core feature suites)
yarn test          # Run full CoreEditor Jest test suites
```

### 2. Tests et compilation de l'hôte natif Tauri v2 (Rust)
```bash
cargo test --manifest-path src-tauri/Cargo.toml      # Run Rust unit tests (173 tests)
cargo build --release --features tauri/custom-protocol --manifest-path src-tauri/Cargo.toml
```

---

## Licence et crédits

- Auteur : **firegong** (MIT License)
- Projet de base : [MarkEdit-app/MarkEdit](https://github.com/MarkEdit-app/MarkEdit) (MIT License, Copyright (c) 2023 cyanzhong and contributors)
- Consultez `LICENSE`, `THIRD_PARTY_NOTICES.md` ou **Aide → Licences...** dans l'application pour la licence complète et les mentions tierces.
