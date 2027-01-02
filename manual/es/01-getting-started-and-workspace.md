[English](../en/01-getting-started-and-workspace.md) · [한국어](../ko/01-getting-started-and-workspace.md) · [日本語](../ja/01-getting-started-and-workspace.md) · [简体中文](../zh-CN/01-getting-started-and-workspace.md) · [繁體中文](../zh-TW/01-getting-started-and-workspace.md) · **Español** · [Français](../fr/01-getting-started-and-workspace.md) · [Deutsch](../de/01-getting-started-and-workspace.md) · [Índice](README.md)

# 01. Primeros pasos y diseño del espacio de trabajo

![Espacio de trabajo dividido y Explorador de SuperMark](../images/01-workspace-split.png)

---

## 1. Requisitos, archivos compatibles e inicio

- **Sistema operativo**: Windows 11 (64 bits, con WebView2 integrado).
- **Formatos compatibles**: `.md`, `.markdown`, `.txt`, código fuente (`.rs`, `.py`, `.ts`, `.js`, `.json`, `.yaml`, etc.), paquetes `.textbundle`/`.textpack` (**Archivo → Abrir TextBundle...**), documentos `.pdf` (texto seleccionable) e imágenes (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.bmp`, `.ico`, `.avif`, `.tiff`).
- **Inicio**: En **Configuración → General → Al iniciar**, elige entre **Nuevo documento** o **Última sesión** (restaura pestañas, archivo activo, fijado y carpeta del espacio de trabajo).

---

## 2. Localización en 8 idiomas y barra superior (`44px`)

- **8 idiomas sincronizados**: `Seguir el sistema`, `English`, `한국어`, `日本語`, `简体中文`, `繁體中文`, `Español`, `Français`, `Deutsch`. Cambia interfaz, menús nativos y enlaces de **Ayuda → Manual de usuario... / Página principal de SuperMark** al instante.
- **Barra superior (`44px`)**:
  - **Izquierda**: **Alternar barra lateral** (clic corto muestra/oculta; **pulsación larga ~450 ms** fija/desfija con insignia de chincheta), **Abrir archivo**, **Abrir carpeta**, **Abrir desde servidor Git**, **Apertura rápida**, **Configuración**.
  - **Centro**: **Editar · Vista previa · Dividir**.
  - **Derecha**: **Números de línea**, **Propiedades**, **Marcadores**, **Híbrido** y menú **Herramientas** (`Guardar`, `Vista híbrida`, `Propiedades (YAML)…`, `Marcar como próxima lectura`, `Marcador / Etiqueta…`, `Mostrar marcadores`, `Grafo de conocimiento`, `Panel de nota de referencia`, `Paleta de comandos`, `Abrir desde servidor Git…`, `Gestionar temas…`, `Exportar PDF…`, `Imprimir…`, `Configuración…`).

---

## 3. Barra lateral de 6 pestañas, pestañas de documentos y barra de estado

- **6 pestañas**: **Archivos** (muestra carpetas con punto `.supermark` e insignias Git `A`/`M`/`D`/`!`; cierra con **Archivo → Cerrar carpeta**), **Esquema**, **Buscar**, **Git**, **Enlaces** y **Marcadores**.
- **Pestañas redondeadas**: Conservan desplazamiento, historial de deshacer y cambios (`Ctrl+T`, `Ctrl+Alt+W`, `Ctrl+Shift+T`, `Ctrl+Tab` / `Ctrl+PageDown` / `Ctrl+PageUp`; clic derecho para fijar o cerrar otras).
- **Barra de estado**: Izquierda (`Markdown`, rama `main ↑1`); derecha clicable (**`Ln X, Col Y`** Ir a línea, **`LF`/`CRLF`/`CR`**, codificación, palabras/tiempo de lectura y **`Set Goal`** para objetivo de palabras).

---

## 4. Apertura rápida (`Ctrl+Alt+P`) y Paleta de comandos (`F1`)

![Paleta de comandos y Apertura rápida](../images/02-quick-open-palette.png)

- Sin prefijo / `Ctrl+Alt+P`: abrir archivos recientes y del espacio de trabajo; `>` / `F1`: ejecutar comandos con atajos visibles; `@`: saltar a encabezados; `:42`: ir a la línea exacta.

---

[← Índice del manual](README.md) · **Capítulo 01** · [02. Escritura, edición, vista híbrida y esquema →](02-writing-editing-and-outline.md)
