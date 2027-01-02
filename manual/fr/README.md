<p align="center">
  <img src="../../src-tauri/icons/128x128@2x.png" alt="SuperMark app icon" width="84" height="84">
</p>

# Manuel d'utilisation de SuperMark (`v1.0.0`)

[English](../README.md) · [한국어](../ko/README.md) · [日本語](../ja/README.md) · [简体中文](../zh-CN/README.md) · [繁體中文](../zh-TW/README.md) · [Español](../es/README.md) · **Français** · [Deutsch](../de/README.md) · [Retour au README](../../README.fr.md)

Bienvenue dans le manuel officiel de **SuperMark** pour **Windows 11**.
SuperMark associe une enveloppe native rapide **Tauri v2 (Rust + WebView2)** à **CoreEditor (CodeMirror 6)**, au moteur intégré **SuperMark Format**, à la gestion Git d'espace de travail, au graphe de connaissances PKM, aux marque-pages de lecture, aux visualiseurs PDF/images intégrés et à une publication modulaire via [`SuperMark-extensions`](https://github.com/firegong/SuperMark-extensions.git).

![Espace de travail scindé de SuperMark](../images/01-workspace-split.png)

---

## Chapitres

| # | Chapitre | Contenu |
| --- | --- | --- |
| 01 | [Prise en main et disposition de l'espace de travail](01-getting-started-and-workspace.md) | Configuration requise, traduction en 8 langues (interface et menus natifs), barre supérieure `44px`, barre latérale à 6 onglets avec masquage automatique/épinglage, onglets, barre d'état, Ouverture rapide, Palette de commandes |
| 02 | [Rédaction, édition, vue hybride et plan](02-writing-editing-and-outline.md) | Modes Modifier / Vue hybride (`livePreviewElements`) / Aperçu / Fractionner, commandes `/`, éditeur visuel de tableaux, plan interactif, mode sombre, rechercher/remplacer, assistants |
| 03 | [Marque-pages, propriétés, modèles et panneau de référence](03-bookmarks-properties-templates-and-reference.md) | Propriétés YAML, Prochaine lecture et étiquettes multi-lignes (`.supermark/bookmark.json`), modèles, panneau de note de référence côte à côte, TextBundle/TextPack |
| 04 | [SuperMark Format, diagrammes et exécution de code](04-supermark-format-diagrams-and-code.md) | Parseur intégré `super`, encadrés copiables, Caption Guidelines à 4 catégories, Mermaid/PlantUML/D2/Graphviz/draw.io, LaTeX, citations `@citekey`, blocs exécutables (`{python run}`) |
| 05 | [PKM, rétroliens et graphe de connaissances](05-pkm-and-knowledge-graph.md) | Liens wiki (`[[Note]]`), inclusions (`![[note]]`), rétroliens et mentions non liées, étiquettes `#parent/child`, graphe global/local, diagnostic des liens et ressources |
| 06 | [Contrôle Git, recherche et fiabilité](06-git-search-and-reliability.md) | Clonage Git, pull automatique à l'ouverture, badges Explorateur, gouttière Diff, Stage/Commit/Branches/Stash, résolution de conflits 3 voies, Git Graph, historique local et Hot Exit |
| 07 | [Visualiseurs, publication et outils externes](07-viewers-publishing-and-external-tools.md) | Visualiseurs PDF et image intégrés, export PDF (6 emplacements en-tête/pied avec texte et PNG/JPG, filets de séparation, filigranes), PNG/JPG/HTML, exportateurs (`Manage Exporters...`), chemins externes |
| 08 | [Réglages, thèmes, extensions et raccourcis](08-settings-themes-extensions-and-shortcuts.md) | 5 onglets de Réglages (`Général` par défaut), typographie UI/barre latérale, thèmes Clair/Sombre appariés, `SuperMark-extensions`, liens d'Aide et raccourcis |

---

## Aperçu rapide

```mermaid
flowchart LR
  A["Ouvrir fichier, dossier ou dépôt Git"] --> B["Rédiger en Modifier, Hybride ou Fractionner"]
  B --> C["Organiser via Plan, Marque-pages, Liens et Graphe"]
  C --> D["Collaborer avec Git, Git Graph et Recherche"]
  D --> E["Publier en PDF, PNG, JPG, HTML ou extensions"]
```

- **Réglages (`Ctrl+,`)** : Ouvre l'onglet **Général** par défaut avec **8 langues** (traduction immédiate de l'interface, des menus natifs et des liens **Aide → Manuel d'utilisation... / Site web de SuperMark**).

---

Suivant : [01. Prise en main et disposition de l'espace de travail →](01-getting-started-and-workspace.md)
