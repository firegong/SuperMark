<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="SuperMark app icon" width="96" height="96">
</p>

# SuperMark

[English](README.md) · [한국어](README.ko.md) · [日本語](README.ja.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · **Español** · [Français](README.fr.md) · [Deutsch](README.de.md)

**SuperMark** es un editor de Markdown para **Windows 11** construido con **Tauri v2 (Rust + WebView2)**.

SuperMark combina una ligera carcasa nativa con **CoreEditor (CodeMirror 6)**, **SuperMark Format**, control de código fuente Git del espacio de trabajo, navegación por grafos de conocimiento, citas BibTeX/CSL, marcadores de lectura, publicación con Pandoc y PDF/imágenes, visor de PDF integrado, diagramas y bloques de código ejecutables en una sola aplicación de escritorio rápida.

Consulta [README.ko.md](README.ko.md) para la guía de usuario en coreano y el [repositorio de SuperMark Format](https://github.com/firegong/Markdown-Super-Set-Format) para la especificación completa del marcado.

---

## Aspectos destacados y novedades (`v1.0.0`)

- **Barra de herramientas de escritorio SuperBook y barra lateral segmentada con ocultación automática/fijado**: barra superior de 44 px de ancho completo con acciones rápidas a la izquierda (`Alternar barra lateral` con **pulsación larga de 450 ms para fijar/desfijar**, `Abrir archivo`, `Abrir carpeta`, `Abrir desde servidor Git`, `Apertura rápida`, `Configuración`), selector central de modo `Editar / Vista previa / Dividir` y botones a la derecha (`Números de línea`, `Propiedades`, `Marcadores`, `Híbrido`, `Herramientas`). La barra lateral horizontal de 6 pestañas (`Archivos`, `Esquema`, `Buscar`, `Git`, `Enlaces`, `Marcadores`) se oculta automáticamente al enfocar el editor o hacer clic fuera, a menos que esté fijada.
- **Visores integrados de PDF e imágenes + publicación multipropósito extensible**: abre documentos `.pdf` con texto seleccionable y archivos de imagen (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.bmp`, `.ico`, `.avif`, `.tiff`) directamente en pestañas de visor de SuperMark (`Ajustar` / `100%` / zoom, `Recargar`, `Abrir externamente`). Exporta de forma integrada a **PDF / PNG / JPG / HTML** (incluidas cabeceras/pies de 6 posiciones con texto e imágenes PNG/JPG), o instala exportadores opcionales desde **Extensiones → Gestionar exportadores...** (`firegong/SuperMark-extensions`) para **HWPX (`.hwpx`)**, **Word (`.docx`)**, **EPUB (`.epub`)**, **HTML independiente (Pandoc)**, **Obsidian Markdown**, **Diapositivas interactivas**, **Artículo web con estilo** y **AsciiDoc**.
- **Gestión completa de Git, autopull, insignias en el explorador, Git Graph y margen de diferencias**: clona repositorios directamente desde la barra de herramientas o **Archivo → Abrir desde servidor Git...**, realiza un pull automático de ramas limpias atrasadas respecto a origin al abrir la carpeta (`git_auto_pull_on_open`), muestra insignias de estado Git **`A` / `M` / `D` / `!`** en vivo en el explorador, inspecciona marcadores en línea del **margen de diferencias de Git** y gestiona **Preparar / Despreparar / Commit / Amend / Deshacer / Ramas / Stash / Fetch / Pull / Push / Sync / Conflictos / Tokens y remotos**, además de un **Git Graph** al estilo de VS Code.
- **Marcadores del espacio de trabajo y configuración de etiquetas JSON (`.supermark/bookmark.json`)**: realiza el seguimiento de tu «Próxima posición de lectura» (una por documento) junto con etiquetas de lectura en varias ubicaciones (`reading`, `revisit`, `important`, `todo` o etiquetas personalizadas) con reubicación de líneas por texto ancla, marcado y formato de selección de texto en vista previa (`Resaltar`, `Negrita`, `Cursiva`) y definiciones de etiquetas editables en `<carpeta>/.supermark/bookmark.json`.
- **Edición interactiva del esquema, PKM y publicación académica**: reordena y sube/baja niveles de secciones de encabezado desde el panel **Esquema**, explora **Vínculos entrantes** indexados, **Etiquetas anidadas `#parent/child`**, **Grafo de conocimiento** (Espacio de trabajo / Local 1 salto y 2 saltos), **Panel de nota de referencia**, **Comprobación de enlaces y recursos del espacio de trabajo**, autocompletado de `@citekey` en `.bib`/CSL-JSON, **Vista híbrida** con conmutadores por elemento (`livePreviewElements`), bloques de ejecución de **SuperMark Format** (`{python run}`, `{node run}`, `{sh run}` + `.cache/<label>`) y **Acerca de SuperMark** / **Ayuda → Licencias...**.

---

## Descripción general de la arquitectura principal

- **Carcasa nativa (Tauri v2 / Rust)**: usa `WebView2` de Windows 11 en lugar de Electron, respaldada por comandos Rust asíncronos (`AsyncFileDialog` / `AsyncMessageDialog`) y módulos nativos para sesiones de documentos, búsqueda, Git, indexación del grafo de conocimiento, citas, Pandoc, renderizado de PDF y ejecución de diagramas por CLI.
- **Núcleo de CodeMirror 6 (`CoreEditor`)**: análisis de Markdown con Lezer y **Vista híbrida** granular (`livePreview` y `livePreviewElements`), decoraciones del margen de diferencias de Git, entorno de ejecución de extensiones de CodeMirror (API `MarkEdit`) y un frontend empaquetado en un solo archivo (`dist/index.html` + `dist/vendor/`, `dist/fonts/`, `dist/assets/` bajo demanda).
- **Ciclo de vida completo de documentos (`DocumentManager`)**:
  - Detección y preservación automática de codificaciones (`UTF-8`, `UTF-8 BOM`, `UTF-16LE`, `UTF-16BE`, `EUC-KR/CP949`) y finales de línea (`CRLF`/`LF`/`CR`)
  - Directorios nativos `.textbundle`, archivos `.textpack` (`Archivo → Abrir TextBundle...`) y pestañas de visor `.pdf`
  - Observación en tiempo real de archivos externos, carpetas del espacio de trabajo y `settings.json` (`notify`), recuperación de fallos por salida en caliente, historial local `Versions/` con limpieza por retención y **fusión de 3 vías** interactiva ante conflictos de edición externa
- **Integración con el sistema operativo, extensiones y actualizador**: integración del menú contextual del Explorador de Windows 11, pareja integrada de temas Claro/Oscuro de **SuperMark** + temas extensibles de usuario/GitHub (`scripts/*.js`, `styles/*.css`, generador de muestras personalizable), `MarkEdit.secretStorage` protegido por el sistema operativo (Windows DPAPI) y actualizaciones automáticas firmadas dentro de la aplicación (`latest.json`).

---

## Guía de usuario (v1.0.0)

### 1. Diseño de escritorio, barra de herramientas superior, pestañas y barra lateral

- **Barra de herramientas superior (`44px`)**:
  - **Grupo izquierdo**: **Alternar barra lateral** (clic corto muestra/oculta; **pulsación larga ~450 ms** fija/desfija la barra lateral con una insignia de chincheta), **Abrir archivo**, **Abrir carpeta**, **Apertura rápida** y **Configuración**.
  - **Selector segmentado central**: cambia entre los modos **Editar**, **Vista previa** y **Dividir** de un vistazo.
  - **Grupo derecho**: activar **Números de línea** (visibles en Editar/Dividir), abrir **Propiedades del documento**, abrir el panel emergente **Marcadores**, activar **Vista híbrida** o abrir el menú desplegable **Herramientas** (`Propiedades`, `Vista híbrida`, `Posición de lectura`, `Grafo`, `Panel de referencia`, `Paleta de comandos`, `Clonar Git`, `Gestionar tema`, `Exportar PDF`, `Configuración`).
- **Barra lateral segmentada de 6 pestañas**:
  - Cambia entre **Archivos**, **Esquema**, **Buscar**, **Git**, **Enlaces** y **Marcadores** desde la barra segmentada superior.
  - De forma predeterminada, una barra lateral sin fijar se oculta automáticamente al hacer clic fuera o al escribir en el editor; pulsa de forma larga **Alternar barra lateral** (o usa el fijado en **Ver / Ventana**) para mantenerla acoplada de forma permanente.
- **Explorador y ciclo de vida del espacio de trabajo**:
  - Abre Markdown (`.md`), texto plano (`.txt`), código fuente (`.rs`, `.py`, `.ts`, `.js`, `.c`, `.cpp`, `.json`, `.yaml`, etc.), paquetes `.textbundle`/`.textpack`, documentos `.pdf` o archivos de imagen (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.bmp`, `.ico`, `.avif`, `.tiff`) mediante **Archivo → Abrir...** (`Ctrl+O`), **Archivo → Abrir TextBundle...**, clic/menú contextual del Explorador o arrastrar y soltar.
  - **Archivo → Abrir carpeta...** abre una carpeta de espacio de trabajo (mostrando carpetas con punto como `.supermark`, `.github`, `.obsidian`), realiza un pull automático de cambios de Git con avance rápido cuando está limpia, muestra insignias **`A` / `M` / `D` / `!`** en archivos y carpetas modificados y se actualiza automáticamente ante cambios de archivos externos. Cierra la carpeta activa en cualquier momento con **Archivo → Cerrar carpeta**.
  - Haz clic derecho en elementos del Explorador para **Nuevo archivo**, **Nueva carpeta**, **Renombrar**, **Eliminar**, **Abrir como nota de referencia** y **Revelar en el gestor de archivos**.
- **Pestañas redondeadas de documentos y restauración de sesión**:
  - Gestiona varias notas abiertas en pestañas de estilo navegador en la parte superior conservando la posición de desplazamiento, la pila de deshacer y el estado sin guardar de cada pestaña (`Ctrl+T` nueva pestaña, `Ctrl+Alt+W` cerrar pestaña, `Ctrl+Shift+T` reabrir pestaña cerrada, `Ctrl+Tab` / `Ctrl+PageDown` / `Ctrl+PageUp` cambiar de pestaña, clic derecho para fijar/cerrar otras). Activa **General → Comportamiento de inicio → Última sesión** para restaurar automáticamente las pestañas abiertas y la última carpeta del espacio de trabajo.
- **Barra de estado inferior interactiva**:
  - A la izquierda muestra el idioma activo (`Markdown`, idioma de origen, etc.); a la derecha ofrece **`Ln X, Col Y`** (Ir a línea), **`LF`/`CRLF`/`CR`** (cambiar finales de línea), codificación, tiempo de lectura (`~N min de lectura`) y progreso de palabras/objetivo, todos enlazables.

---

### 2. Modos de editor, vista híbrida, editor de esquema y herramientas de productividad

- **Modos de vista y vista híbrida**:
  - **Editar**: editor de código puro de CodeMirror 6 con resaltado de línea activa a todo el ancho e indicador de desplazamiento superpuesto.
  - **Vista híbrida** (alternable mediante **Configuración → Editor → Vista híbrida** o el botón **Híbrido** de arriba a la derecha): renderizado en línea en vivo dentro del editor que oculta la sintaxis de Markdown en las líneas inactivas y muestra tablas interactivas (`+ Fila`, `+ Col`, `Alinear`, `Editar`), imágenes, diagramas, incrustaciones `![[note]]`, matemáticas, avisos y casillas de tareas. Ajusta qué elementos se renderizan en línea mediante `livePreviewElements` en **Configuración → Editor**. *(Los widgets en línea de la vista híbrida se pausan ordenadamente en **Vista dividida** para que ambos paneles permanezcan despejados.)*
  - **Vista previa** (`Ctrl+Shift+V`) y **Vista dividida** (`Ctrl+Shift+P`): sincronización de desplazamiento bidireccional (**Ver → Sincronizar desplazamiento de vista previa**) y desplazamiento sincronizado de resultados de **Buscar**.
- **Editor interactivo de esquema**:
  - Abre la pestaña lateral **Esquema** para saltar entre encabezados, reordenar secciones/encabezados hacia arriba o abajo, o promover/degradar niveles de encabezado directamente en tu documento.
- **Apertura rápida (`Ctrl+Alt+P`), paleta de comandos (`F1`) y comandos de barra (`/`)**:
  - `Ctrl+Alt+P` abre archivos del espacio de trabajo con búsqueda difusa (`@heading` salta a encabezados; `:line` salta a un número de línea). `F1` (o `>` en Apertura rápida) busca todos los comandos con insignias de atajos en vivo.
  - Escribe `/` en una línea nueva o después de un espacio para insertar encabezados, avisos, diagramas Mermaid/PlantUML/D2/Graphviz, bloques de matemáticas, tablas, `TabSet`, títulos o saltos de página.
- **Autocompletado de palabras, barra de selección y propiedades YAML**:
  - **Configuración → Asistente → Sugerir al escribir** proporciona sugerencias automáticas de palabras dentro del documento (incluidos términos Unicode/CJK).
  - Al resaltar texto aparece una **barra de selección** flotante; el frontmatter YAML se renderiza como una **tarjeta de propiedades** editable (`title`, `author`, `date`, `tags`, `execute`, campos personalizados), accesible desde la barra superior o la cabecera del editor.
- **Editor visual de tablas y pegado de Excel/TSV**:
  - Navega por las celdas con `Tab` / `Shift+Tab` / `Enter` con alineación de caracteres anchos CJK conservando las fusiones `^^` y `<<` de SuperMark; pegar tablas HTML o TSV las convierte automáticamente a Markdown (`Ctrl+Shift+V` pega texto plano).

---

### 3. Marcadores y etiquetas de lectura (`.supermark/bookmark.json`)

- **Guardar y navegar por posiciones de lectura**:
  - Haz clic en la cápsula **Marcadores** de arriba a la derecha, usa la pestaña lateral **Marcadores**, haz clic derecho en el Editor/Vista previa (**Marcador / Etiqueta…**) o selecciona texto en **Vista previa** (que también ofrece las acciones de formato **Resaltar**, **Negrita** y **Cursiva**) para guardar una posición de lectura etiquetada.
  - La **Próxima posición de lectura (`reading`)** integrada y única por documento registra dónde dejaste de leer; las etiquetas de múltiples posiciones (`revisit`, `important`, `todo`) y las personalizadas reúnen pasajes clave con notas opcionales.
  - **Reubicación de líneas resistente**: cuando las líneas se desplazan por ediciones, SuperMark reubica los marcadores usando fragmentos de texto ancla guardados.
- **Almacenamiento JSON del espacio de trabajo y etiquetas personalizadas (`.supermark/bookmark.json`)**:
  - Al abrir una carpeta de espacio de trabajo se inicializa `<carpeta>/.supermark/bookmark.json` (migrando automáticamente cualquier `.supermark/bookmarks.json` heredado) con preajustes `"tags"` y entradas `"bookmarks"` configurables:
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
  - Haz clic en **`⚙️ bookmark.json`** en el panel de Marcadores para abrir `.supermark/bookmark.json` en una pestaña del editor; al guardar se actualizan inmediatamente los preajustes y filtros de etiquetas.

---

### 4. SuperMark Format: avisos, títulos, diagramas, bloques de ejecución y citas

- **Analizadores de Markdown**: **SuperMark Format** (`super`, acelerado con renderizado nativo en Rust) se incluye como analizador predeterminado. Instala analizadores opcionales (**Extended Markdown**, **GitHub Flavored Markdown**, **CommonMark**, **micromark**, **gMarkdown**) a demanda desde **Extensiones → Gestionar analizadores...** (`firegong/SuperMark-extensions`) y cámbialos en **Ver → Analizador de Markdown** o **Configuración**.
- **Avisos fáciles de copiar y estilo de citas en bloque**:
  - `> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]`, `> [!CAUTION]`, alias de Obsidian y avisos plegables `> [!tip]+` / `> [!bug]-` se renderizan con símbolos Unicode (`ⓘ`, `✦`, `‼︎`, `⚠︎`, `⊘`) para que copiar a Word, Google Docs o Notion conserve los iconos limpiamente. Las tablas anidadas, negritas y cursivas dentro de citas en bloque siguen la paleta del tema de citas.
- **Guía de títulos de SuperMark (4 tipos de bloque)**:
  - Activa **Configuración → Vista previa → Guía de títulos de SuperMark** para una numeración unificada en **diagramas**, **tablas**, **bloques de código** y **figuras** (`<!-- diagram/table/code/figure title="..." -->`, `Diagram:`/`Table:`/`Code:`/`Figure:` o localizados `도표:`/`표:`/`코드:`/`그림:`, `[Diagram: ...]`, en línea `{title="..."}` / `{caption="..."}`).
- **Diagramas (`SVG` y `format: png`) y matemáticas LaTeX**:
  - Renderiza **Mermaid**, **PlantUML**, **D2**, **Graphviz (`dot`)**, **draw.io** y **LaTeX** (`$...$`, `$$...$$`, incluidas ecuaciones numeradas de una sola línea como `$$...$$ (8.1)` sin filtrarse a bloques posteriores).
  - Las tarjetas de diagrama ofrecen **`Fuente`** (con `Copiar` arriba a la derecha) y **`Copiar imagen`** (copia PNG al portapapeles); `#| format: png` o `{plantuml format=png}` renderiza el diagrama como `<img>` PNG. Configura rutas de CLI locales (`plantuml`, `d2`, `javaHome`) o Kroki en **Configuración → General → Diagramas**.
- **Bloques de código ejecutables (§13) y `.cache/<label>` (§13.5, §14.4)**:
  - Los bloques de código (`{python run}`, `{node run}`, `{sh run}`, `{pwsh run}`) se ejecutan **solo cuando** tanto `execute: true` en el frontmatter **como** **Configuración → Vista previa → Ejecutar bloques de código** están habilitados (tiempo de espera de 1 a 60 s; límite de salida de 256 KB). Añade `#| label: my_result` (`cache: true`) para persistir salidas validadas por hash en `<docDir>/.cache/<label>.json`.
- **Citas académicas (`@citekey`) e incrustaciones**:
  - Autocompleta `@citekey` desde archivos `.bib` / CSL-JSON del espacio de trabajo, renderiza citas `(Autor, Año)` y `# References`, incrusta notas/secciones con `![[note]]` / `![[note#Heading]]`, construye bloques `::::{.tabset}`, inserta teclas `kbd:[...]` y usa `<!-- pb -->` / `.only-pdf` / `.only-html`.

---

### 5. Grafo de conocimiento, vínculos entrantes, etiquetas anidadas, panel de referencia y diagnósticos

- **Vínculos entrantes y `#tags` anidadas (pestaña `Enlaces`)**: explora **Vínculos entrantes**, **Menciones sin enlazar** y **Etiquetas anidadas `#parent/child`** jerárquicas (con **Renombrar etiqueta** en todo el espacio de trabajo).
- **Grafo de conocimiento interactivo (`Ver → Grafo de conocimiento...`)**: cambia entre las vistas **Espacio de trabajo**, **Local (1 salto)** y **Local (2 saltos)** con filtrado de búsqueda, conmutadores de etiquetas/huérfanos, arrastrar/desplazar/zoom y navegación de clic para abrir.
- **Panel de nota de referencia lado a lado (`Ver → Alternar panel de nota de referencia`)**: fija cualquier nota junto a tu editor activo con conmutador **Renderizado / Fuente** (también desde clic derecho en el Explorador → **Abrir como nota de referencia**).
- **Refactorización de enlaces y diagnósticos**: renombrar un archivo `.md` actualiza automáticamente los enlaces del espacio de trabajo; **Ver → Comprobación de enlaces y recursos del espacio de trabajo...** informa de enlaces rotos, imágenes faltantes y recursos huérfanos sin referenciar (con limpieza segura).

---

### 6. Búsqueda, control de código fuente (Git), Git Graph e integridad de archivos

- **Buscar y reemplazar (`Ctrl+F`, `Ctrl+H`) y buscar en archivos (`Ctrl+Shift+F`)**: mayúsculas/minúsculas (`Aa`), palabra completa (`ab`), regex (`.*` con `$0`/`$1`), buscar en selección, desplazamiento sincronizado en Vista previa/Vista dividida y **Reemplazar todo** en todo el espacio de trabajo.
- **Git integrado, clonación de Git y Git Graph (pestaña `Git`)**:
  - Clona mediante **Archivo → Abrir desde servidor Git...** (URL HTTPS/SSH normalizadas e historial de repositorios recientes).
  - Gestiona **Cambios preparados / Cambios**, vista previa de diferencias en línea, **Commit / Amend / Deshacer último commit**, **Ramas**, **Stashes**, **Fetch / Pull / Push / Sync**, **Remotos / Configuración de Git / Tokens de acceso**, asistente de conflictos de 3 vías, **margen de diferencias de Git** en el editor y **Git Graph** visual.
- **Protección ante cambios externos y fusión de 3 vías**: los archivos limpios se recargan automáticamente cuando cambian en disco; los archivos modificados ofrecen **Fusión de 3 vías** (`Usar el mío`, `Usar el disco`, `Conservar ambos`) o comparación de diferencias.

---

### 7. Visores integrados de PDF e imágenes, extensiones de exportación, diapositivas e impresión

- **Pestañas integradas de visor de PDF e imágenes**:
  - Abrir cualquier archivo `.pdf` lo muestra en una pestaña de visor dedicada con texto seleccionable y recarga automática en vivo cuando se actualiza en disco.
  - Abrir cualquier archivo de imagen (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.bmp`, `.ico`, `.avif`, `.tiff`) abre la pestaña de visor de imágenes de solo lectura (insignia `IMG`) con controles de zoom (`−`, `+`, `Ajustar`, `100%`), lectura de dimensiones naturales, `Recargar` y `Abrir externamente`.
- **Exportación integrada (`Archivo → Exportar → PDF / PNG / JPG / HTML`)**:
  - Modal de vista previa multipágina de PDF/imagen con **Tamaño de papel** exacto (`A4` / `Letter`), **Orientación**, **Rangos de páginas** (`1-3, 5`), saltos de página `<!-- pb -->`, **cabeceras y pies** de 6 posiciones Izquierda/Centro/Derecha (tokens de texto + imágenes `PNG`/`JPG`) con finas líneas divisorias sin bordes, marcas de agua y miniaturas.
- **Extensiones modulares de exportación (`Extensiones → Gestionar exportadores...`)**:
  - Instala formatos adicionales a demanda desde **`firegong/SuperMark-extensions`**: **HWPX (`.hwpx`)**, **Word (`.docx`)**, **EPUB (`.epub`)**, **HTML independiente (Pandoc)**, **Obsidian Markdown (`.md`)**, **Diapositivas interactivas (`.html`)**, **Artículo web con estilo (`.html`)** y **AsciiDoc (`.adoc`)**. Los exportadores instalados aparecen dinámicamente en **Archivo → Exportar** y en la **Paleta de comandos**.
- **Rutas de herramientas externas (`Configuración → General / Diagramas`)**: detecta automáticamente `pandoc`, `java`, `plantuml`, `d2`, `graphviz` (`dot`) y `git` con indicadores de estado de conexión y anulaciones manuales de ruta.
- **Vista previa de diapositivas (`Ver → Vista previa de diapositivas`) e impresión sin recortes (`Ctrl+P`)**.

---

### 8. Temas, tipografía, plantillas, extensiones y Acerca de / Licencias

- **Temas emparejados y tipografía**:
  - Incluye la pareja integrada de temas Claro/Oscuro de **SuperMark**; instala extensiones de temas emparejados Claro y Oscuro mediante **Extensiones → Gestionar tema...** (los temas de un solo modo se filtran y un generador inicial dual crea `supermark-theme-sample.js`), luego cambia **Ver → Modo claro / Modo oscuro**.
  - Personaliza las fuentes de la interfaz y la barra lateral (`window.uiFontSize`, `window.uiFontFamily`, `window.sidebarFontSize`, `window.sidebarFontFamily`), las fuentes del editor y la tipografía CSS de la vista previa por tema en **Configuración**.
- **Pegado de imágenes del portapapeles, plantillas y reemplazos de texto**: pega imágenes del portapapeles directamente en `assets/` (o `${documentBaseName}` / `.textbundle`), crea documentos a partir de plantillas `.md` (`Archivo → Nuevo desde plantilla...` con `{{date}}`, `{{title}}`, `{{cursor}}`, etc.) y configura reemplazos de símbolos o `editor.keybindings` personalizados.
- **Extensiones modulares (`Gestionar tema`, `Gestionar analizadores`, `Gestionar exportadores`) y API para desarrolladores**:
  - Gestiona temas emparejados, analizadores opcionales y extensiones de exportación desde `firegong/SuperMark-extensions` (`https://github.com/firegong/SuperMark-extensions.git`), o escribe scripts personalizados `supermark-*.js` (`MarkEdit.registerTheme`, `MarkEdit.registerMarkdownRenderer`, `MarkEdit.registerExporter`, `MarkEdit.secretStorage`). Las URL heredadas del registro `MarkEdit-app/extensions` y `SuperMark-export-extensions` en `extensions.json` se migran automáticamente.
  - Abre **SuperMark → Acerca de SuperMark** para ver la insignia de versión y la atribución/ilustración del autor `firegong`, y **Ayuda → Licencias...** para avisos completos de MIT, fuentes y código abierto de terceros.

---

### 9. Referencia de atajos de teclado

| Acción | Atajo (`Windows 11`) |
| --- | --- |
| Nuevo / Abrir / Guardar / Guardar como | `Ctrl+N`, `Ctrl+O`, `Ctrl+S`, `Ctrl+Shift+S` |
| Nueva pestaña / Cerrar pestaña / Reabrir pestaña cerrada | `Ctrl+T`, `Ctrl+Alt+W`, `Ctrl+Shift+T` |
| Cambiar pestañas | `Ctrl+Tab`, `Ctrl+PageDown`, `Ctrl+PageUp` |
| Apertura rápida (`Archivo`, `@heading`, `:line`) / Paleta de comandos | `Ctrl+Alt+P`, `F1` |
| Vista dividida / Vista previa | `Ctrl+Shift+P`, `Ctrl+Shift+V` |
| Alternar barra lateral / Explorador / Buscar en archivos | `Ctrl+Shift+B` (`Ctrl+B`), `Ctrl+Shift+E`, `Ctrl+Shift+F` |
| Buscar / Reemplazar / Ir a línea | `Ctrl+F`, `Ctrl+H`, `Ctrl+G` |
| Tabla de contenido / Estadísticas del documento | `Ctrl+Shift+O`, `Ctrl+Shift+I` |
| Configuración | `Ctrl+,` |
| Exportar / Imprimir | **Archivo → Exportar** / `Ctrl+P` |

---

## Estructura del repositorio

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

## Compilación y verificación

### 1. Compilación y pruebas del paquete frontend `CoreEditor`
```bash
cd packages/core-editor
yarn install
yarn build         # ESLint + TypeScript check + bundled HTML & static assets (dist/)
yarn test:features # Run feature regression suites (test/frontend & core feature suites)
yarn test          # Run full CoreEditor Jest test suites
```

### 2. Pruebas y compilación del host nativo Tauri v2 (Rust)
```bash
cargo test --manifest-path src-tauri/Cargo.toml      # Run Rust unit tests (173 tests)
cargo build --release --features tauri/custom-protocol --manifest-path src-tauri/Cargo.toml
```

---

## Licencia y créditos

- Autor: **firegong** (MIT License)
- Proyecto base: [MarkEdit-app/MarkEdit](https://github.com/MarkEdit-app/MarkEdit) (MIT License, Copyright (c) 2023 cyanzhong and contributors)
- Consulta `LICENSE`, `THIRD_PARTY_NOTICES.md` o **Ayuda → Licencias...** dentro de la aplicación para ver la licencia completa y los avisos de terceros.
