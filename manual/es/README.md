<p align="center">
  <img src="../../src-tauri/icons/128x128@2x.png" alt="SuperMark app icon" width="84" height="84">
</p>

# Manual de usuario de SuperMark (`v1.0.0`)

[English](../README.md) · [한국어](../ko/README.md) · [日本語](../ja/README.md) · [简体中文](../zh-CN/README.md) · [繁體中文](../zh-TW/README.md) · **Español** · [Français](../fr/README.md) · [Deutsch](../de/README.md) · [Volver al README](../../README.es.md)

Bienvenido al manual oficial de **SuperMark** para **Windows 11**.
SuperMark combina una carcasa nativa rápida en **Tauri v2 (Rust + WebView2)** con **CoreEditor (CodeMirror 6)**, el motor integrado **SuperMark Format**, control Git del espacio de trabajo, grafo de conocimiento PKM, marcadores de lectura, visores integrados de PDF/imágenes y publicación extensible mediante [`SuperMark-extensions`](https://github.com/firegong/SuperMark-extensions.git).

![Espacio de trabajo dividido de SuperMark](../images/01-workspace-split.png)

---

## Capítulos

| # | Capítulo | Contenidos |
| --- | --- | --- |
| 01 | [Primeros pasos y diseño del espacio de trabajo](01-getting-started-and-workspace.md) | Requisitos, 8 idiomas en interfaz y menús, barra superior de `44px`, barra lateral de 6 pestañas con ocultación automática/fijado, pestañas, barra de estado, Apertura rápida, Paleta de comandos |
| 02 | [Escritura, edición, vista híbrida y esquema](02-writing-editing-and-outline.md) | Modos Editar / Vista híbrida (`livePreviewElements`) / Vista previa / Dividir, comandos `/`, editor visual de tablas, esquema interactivo, modo oscuro, buscar/reemplazar, asistentes |
| 03 | [Marcadores, propiedades, plantillas y panel de referencia](03-bookmarks-properties-templates-and-reference.md) | Propiedades YAML, Próxima lectura y etiquetas en múltiples líneas (`.supermark/bookmark.json`), plantillas, panel paralelo de nota de referencia, TextBundle/TextPack |
| 04 | [SuperMark Format, diagramas y ejecución de código](04-supermark-format-diagrams-and-code.md) | Analizador integrado `super`, avisos copiables, Caption Guidelines de 4 tipos, Mermaid/PlantUML/D2/Graphviz/draw.io, LaTeX, citas `@citekey`, bloques ejecutables (`{python run}`) |
| 05 | [PKM, vínculos entrantes y grafo de conocimiento](05-pkm-and-knowledge-graph.md) | Wikilinks (`[[Note]]`), incrustaciones (`![[note]]`), vínculos entrantes y menciones sin enlazar, etiquetas `#parent/child`, grafo del espacio/local, diagnóstico de enlaces |
| 06 | [Control Git, búsqueda en archivos y fiabilidad](06-git-search-and-reliability.md) | Clonar desde servidor Git, autopull limpio, insignias en el Explorador, Diff Gutter, Stage/Commit/Ramas/Stash, resolución de conflictos en 3 vías, Git Graph, historial local y Hot Exit |
| 07 | [Visores, publicación y herramientas externas](07-viewers-publishing-and-external-tools.md) | Visores PDF e imagen integrados, exportación PDF (6 posiciones de cabecera/pie con texto y PNG/JPG, líneas divisorias, marcas de agua), PNG/JPG/HTML, exportadores (`Manage Exporters...`), rutas externas |
| 08 | [Configuración, temas, extensiones y atajos](08-settings-themes-extensions-and-shortcuts.md) | 5 pestañas de Configuración (`General` predeterminada), tipografía UI y barra lateral, temas Claro/Oscuro emparejados, `SuperMark-extensions`, enlaces de Ayuda y atajos |

---

## Guía rápida

```mermaid
flowchart LR
  A["Abrir archivo, carpeta o repo Git"] --> B["Escribir en Editar, Híbrido o Dividir"]
  B --> C["Organizar con Esquema, Marcadores, Enlaces y Grafo"]
  C --> D["Colaborar con Git, Git Graph y Búsqueda en archivos"]
  D --> E["Exportar a PDF, PNG, JPG, HTML o extensiones"]
```

- **Configuración (`Ctrl+,`)**: Abre por defecto la pestaña **General**, donde puedes elegir entre **8 idiomas** (con traducción instantánea de UI, menús y enlaces de **Ayuda → Manual de usuario... / Página principal de SuperMark**).

---

Siguiente: [01. Primeros pasos y diseño del espacio de trabajo →](01-getting-started-and-workspace.md)
