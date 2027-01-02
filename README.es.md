<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="SuperMark app icon" width="96" height="96">
</p>

# SuperMark

[English](README.md) · [한국어](README.ko.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · **Español** · [Français](README.fr.md) · [Deutsch](README.de.md)

**SuperMark** es un editor de Markdown rápido y nativo para **Windows 11**, construido con **Tauri v2 (Rust + WebView2)** y **CoreEditor (CodeMirror 6)**.

Reúne toma de notas diaria, documentación técnica, Gestión del Conocimiento Personal (PKM), control de versiones Git del espacio de trabajo, diagramas, citas académicas, marcadores de lectura, visores integrados de PDF/imágenes y publicación multiformato en una aplicación de escritorio ligera.

<p align="center">
  <img src="manual/images/01-workspace-split.png" alt="Espacio de trabajo dividido de SuperMark v1.0.0" width="900">
</p>

---

## Documentación y Manual de Usuario

Todas las guías paso a paso, capturas de pantalla de la interfaz, tablas de configuración y atajos de teclado están disponibles en la carpeta dedicada **[`manual/es/`](manual/es/README.md)**:

- **Manual de usuario (Español)**: **[manual/es/README.md](manual/es/README.md)**
- **Otros idiomas del manual**: [English](manual/README.md) · [한국어](manual/ko/README.md) · [日本語](manual/ja/README.md) · [简体中文](manual/zh-CN/README.md) · [繁體中文](manual/zh-TW/README.md) · [Français](manual/fr/README.md) · [Deutsch](manual/de/README.md)
- **Especificación SuperMark Format**: **[firegong/Markdown-Super-Set-Format](https://github.com/firegong/Markdown-Super-Set-Format)**
- **Temas, analizadores y exportadores**: **[https://github.com/firegong/SuperMark-extensions.git](https://github.com/firegong/SuperMark-extensions.git)**

| Capítulo | Contenido |
| --- | --- |
| 01 | [Primeros pasos y diseño del espacio de trabajo](manual/es/01-getting-started-and-workspace.md) |
| 02 | [Escritura, edición, vista híbrida y esquema](manual/es/02-writing-editing-and-outline.md) |
| 03 | [Marcadores, propiedades, plantillas y panel de referencia](manual/es/03-bookmarks-properties-templates-and-reference.md) |
| 04 | [SuperMark Format, diagramas y ejecución de código](manual/es/04-supermark-format-diagrams-and-code.md) |
| 05 | [PKM, vínculos entrantes y grafo de conocimiento](manual/es/05-pkm-and-knowledge-graph.md) |
| 06 | [Control Git, búsqueda en archivos y fiabilidad](manual/es/06-git-search-and-reliability.md) |
| 07 | [Visores, publicación y herramientas externas](manual/es/07-viewers-publishing-and-external-tools.md) |
| 08 | [Configuración, temas, extensiones y atajos](manual/es/08-settings-themes-extensions-and-shortcuts.md) |

---

## Aspectos destacados (`v1.0.0`)

- **Espacio de trabajo limpio y localización en 8 idiomas**: barra superior SuperBook de `44px` (`Alternar barra lateral` con pulsación larga de 450 ms para fijar, accesos rápidos de archivo/carpeta/Git, `Editar / Vista previa / Dividir`, `Híbrido`, `Herramientas`), barra lateral segmentada de 6 pestañas con ocultación automática/fijado (`Archivos`, `Esquema`, `Buscar`, `Git`, `Enlaces`, `Marcadores`), pestañas con restauración de sesión e **interfaz + menús nativos en 8 idiomas** (`English`, `한국어`, `日本語`, `简体中文`, `繁體中文`, `Español`, `Français`, `Deutsch` + `Seguir el sistema`).
- **CoreEditor rápido y `SuperMark Format`**: impulsado por CodeMirror 6 con **Vista híbrida** por elemento (`livePreviewElements`), comandos `/` (Slash Commands), editor visual de tablas con pegado desde Excel/TSV y fusión `^^`/`<<`, avisos copiables, **Caption Guidelines** de 4 tipos, diagramas Mermaid/PlantUML/D2/Graphviz/draw.io, matemáticas LaTeX, citas `@citekey` y bloques ejecutables opcionales `{python run}` / `{node run}` / `{sh run}`.
- **Marcadores, propiedades, plantillas y panel de referencia**: editor estructurado de **Propiedades YAML**, marcador único de «Próxima lectura» + etiquetas de lectura en varias ubicaciones (`.supermark/bookmark.json`) con reubicación por texto ancla, **Plantillas** reutilizables (`{{date}}`, `{{title}}`, `{{cursor}}`), **Panel de nota de referencia** en paralelo y compatibilidad nativa con `.textbundle`/`.textpack`.
- **PKM y diagnóstico del espacio de trabajo**: indexación Rust automática de `[[wikilinks]]`, incrustaciones `![[nota]]`, **Vínculos entrantes y menciones sin enlazar**, etiquetas anidadas `#parent/child`, **Grafo de conocimiento del espacio de trabajo / local**, **Panel de nota de referencia**, marcadores por texto ancla con `.supermark/bookmark.json` y **Comprobación de enlaces y recursos**.
- **Flujo Git completo y fiabilidad**: clonación Git directa y autopull en estado limpio, insignias en vivo del Explorador (`A` / `M` / `D` / `!`), **margen de diferencias**, **Git Graph**, resolvedor de conflictos de 3 vías, almacenamiento cifrado de tokens (Windows DPAPI), búsqueda y reemplazo en archivos, preservación de codificación/fines de línea, `Versions/` locales y recuperación Hot Exit.
- **Visores integrados y publicación modular**: abre archivos `.pdf` (con texto seleccionable) e imágenes directamente en pestañas; exporta de forma integrada a **PDF** (cabeceras/pies de 6 posiciones con texto e imágenes PNG/JPG, líneas divisorias y marcas de agua), **PNG**, **JPG** y **HTML**; e instala exportadores para **HWPX**, **Word (`.docx`)**, **EPUB**, **Pandoc HTML**, **Obsidian Markdown**, **Diapositivas** y **AsciiDoc** desde `https://github.com/firegong/SuperMark-extensions.git`, junto con temas emparejados Claro/Oscuro y analizadores adicionales.

---

## Arquitectura principal

- **Carcasa nativa (Tauri v2 / Rust)**: usa `WebView2` de Windows 11 en lugar de Electron, con comandos Rust asíncronos y módulos dedicados para sesiones de documentos, Git, búsqueda mult archivo, indexación PKM, citas, diagramas CLI/Kroki, Pandoc y exportación PDF.
- **Núcleo CodeMirror 6 (`CoreEditor`)**: análisis Markdown con Lezer, **Vista híbrida** granular, decoraciones del margen de diferencias Git, entorno de extensiones compatible con `MarkEdit` y frontend empaquetado (`dist/index.html` + recursos bajo demanda).
- **Ciclo de vida completo (`DocumentManager`)**: preservación de codificaciones (`UTF-8`, `UTF-8 BOM`, `UTF-16LE`, `UTF-16BE`, `EUC-KR/CP949`) y finales de línea (`CRLF`/`LF`/`CR`), `.textbundle`/`.textpack`, visores `.pdf`/imagen, vigilancia `notify`, `Versions/` locales y fusión interactiva de 3 vías ante conflictos externos.
- **Extensiones unificadas y actualizaciones**: temas emparejados Claro/Oscuro (`colorScheme: "both"`), analizadores y exportadores con verificación SHA-256 desde [`https://github.com/firegong/SuperMark-extensions.git`](https://github.com/firegong/SuperMark-extensions.git), además de `MarkEdit.secretStorage` con Windows DPAPI y actualizaciones automáticas firmadas (`latest.json`).

---

## Estructura del repositorio

```text
SuperMark/
├── README.md                                 # Introducción del proyecto (inglés)
├── README.ko.md, README.ja.md, README.zh-CN.md, README.zh-TW.md, README.es.md, README.fr.md, README.de.md
│                                             # Introducciones multilingües (8 idiomas)
├── manual/                                   # Manual de usuario detallado (8 idiomas + capturas UI)
│   ├── README.md, en/01..08.md               # Manual en inglés (8 capítulos)
│   ├── ko/, ja/, zh-CN/, zh-TW/, es/, fr/, de/ # Manuales traducidos (8 capítulos c/u)
│   └── images/                               # Capturas de pantalla UI (14 PNG)
├── LICENSE                                   # Licencia MIT
├── THIRD_PARTY_NOTICES.md                    # Avisos de licencias de terceros
├── .github/workflows/                        # Flujos CI y lanzamiento (Windows 11)
├── packages/
│   └── core-editor/                          # CoreEditor (CodeMirror 6, Vista híbrida, Chrome UI, Vista previa y temas)
├── src-tauri/                                # Host nativo (Rust / Tauri v2)
│   └── src/                                  # bridge, document, extensions, git, knowledge, markdown, menu, pdf, pandoc, search, settings
└── scripts/                                  # Utilidades de compilación y automatización
```

---

## Compilación y verificación

### 1. Compilar y probar `CoreEditor`
```bash
cd packages/core-editor
yarn install
yarn build         # ESLint + comprobación TypeScript + HTML y recursos empaquetados (dist/)
yarn test:features # Ejecutar suites de regresión de funcionalidades
yarn test          # Ejecutar todas las suites Jest de CoreEditor
```

### 2. Probar y compilar el host nativo Tauri v2 (Rust)
```bash
cargo test --manifest-path src-tauri/Cargo.toml
cargo build --release --features tauri/custom-protocol --manifest-path src-tauri/Cargo.toml
```

---

## Licencia y créditos

- Autor: **firegong** (MIT License)
- Inspirado en: [MarkEdit-app/MarkEdit](https://github.com/MarkEdit-app/MarkEdit) (MIT License, Copyright (c) 2023 cyanzhong and contributors)
- Consulta `LICENSE`, `THIRD_PARTY_NOTICES.md` o **Ayuda → Licencias...** dentro de la aplicación.
