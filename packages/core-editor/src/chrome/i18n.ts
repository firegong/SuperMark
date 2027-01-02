/**
 * Multi-language UI localization for SuperMark CoreEditor.
 *
 * Supported languages:
 *   en (English), ko (한국어), ja (日本語), zh-Hans (简体中文),
 *   zh-Hant (繁體中文), es (Español), fr (Français), de (Deutsch),
 *   plus 'system' (auto-detected from host / navigator.language).
 */

export type UiLanguage =
  | 'en'
  | 'ko'
  | 'ja'
  | 'zh-Hans'
  | 'zh-Hant'
  | 'es'
  | 'fr'
  | 'de';

import { CORE_UI_MESSAGES } from './i18n/coreUiMessages';
import { SETTINGS_AND_EXT_MESSAGES } from './i18n/settingsAndExtMessages';
import { GIT_MESSAGES } from './i18n/gitMessages';
import { EXPORT_AND_RENDER_MESSAGES } from './i18n/exportAndRenderMessages';
import { AUTHORING_MESSAGES } from './i18n/authoringMessages';

export type UiLanguageSetting = 'system' | UiLanguage;

export const SUPPORTED_UI_LANGUAGES: ReadonlyArray<UiLanguage> = [
  'en',
  'ko',
  'ja',
  'zh-Hans',
  'zh-Hant',
  'es',
  'fr',
  'de',
];

export const LANGUAGE_OPTIONS: { value: UiLanguageSetting; label: string }[] = [
  { value: 'system', label: 'System Default' },
  { value: 'en', label: 'English' },
  { value: 'ko', label: '한국어 (Korean)' },
  { value: 'ja', label: '日本語 (Japanese)' },
  { value: 'zh-Hans', label: '简体中文 (Simplified Chinese)' },
  { value: 'zh-Hant', label: '繁體中文 (Traditional Chinese)' },
  { value: 'es', label: 'Español (Spanish)' },
  { value: 'fr', label: 'Français (French)' },
  { value: 'de', label: 'Deutsch (German)' },
];

export type TranslationMap = Partial<Record<Exclude<UiLanguage, 'en'>, string>>;

function parseUiLanguageCode(raw?: unknown): UiLanguage | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const norm = raw.trim().toLowerCase();
  if (norm.length === 0 || norm === 'system' || norm === 'auto') {
    return null;
  }
  if (norm === 'ko' || norm.startsWith('ko-')) {
    return 'ko';
  }
  if (norm === 'ja' || norm.startsWith('ja-')) {
    return 'ja';
  }
  if (
    norm.startsWith('zh-hant')
    || norm.startsWith('zh-tw')
    || norm.startsWith('zh-hk')
    || norm.startsWith('zh-mo')
  ) {
    return 'zh-Hant';
  }
  if (
    norm === 'zh'
    || norm.startsWith('zh-hans')
    || norm.startsWith('zh-cn')
    || norm.startsWith('zh-sg')
    || norm.startsWith('zh-')
  ) {
    return 'zh-Hans';
  }
  if (norm === 'es' || norm.startsWith('es-')) {
    return 'es';
  }
  if (norm === 'fr' || norm.startsWith('fr-')) {
    return 'fr';
  }
  if (norm === 'de' || norm.startsWith('de-')) {
    return 'de';
  }
  if (norm === 'en' || norm.startsWith('en-')) {
    return 'en';
  }
  return null;
}

export function resolveUiLanguage(raw?: unknown): UiLanguage {
  const explicit = parseUiLanguageCode(raw);
  if (explicit !== null) {
    return explicit;
  }
  if (typeof window !== 'undefined') {
    const hostSystemLang = (window as unknown as { __SUPERMARK_SYSTEM_UI_LANGUAGE__?: unknown })
      .__SUPERMARK_SYSTEM_UI_LANGUAGE__;
    const resolvedHost = parseUiLanguageCode(hostSystemLang);
    if (resolvedHost !== null) {
      return resolvedHost;
    }
  }
  const nav = typeof navigator !== 'undefined' ? navigator.language : '';
  return parseUiLanguageCode(nav) ?? 'en';
}

export function getUiLanguage(): UiLanguage {
  if (typeof window !== 'undefined') {
    const setting = (window as unknown as {
      MarkEdit?: { userSettings?: { language?: unknown } };
    }).MarkEdit?.userSettings?.language;
    const explicitSetting = parseUiLanguageCode(setting);
    if (explicitSetting !== null) {
      return explicitSetting;
    }
    const datasetLang = parseUiLanguageCode(document.documentElement.dataset.uiLanguage);
    if (datasetLang !== null) {
      return datasetLang;
    }
    if (setting === 'system') {
      return resolveUiLanguage('system');
    }
  }
  return resolveUiLanguage();
}

export function setUiLanguage(raw?: unknown): UiLanguage {
  const parsed = parseUiLanguageCode(raw);
  const setting: UiLanguageSetting = parsed ?? 'system';
  if (typeof window !== 'undefined') {
    const markEdit = (window as unknown as {
      MarkEdit?: { userSettings?: Record<string, unknown> };
    }).MarkEdit;
    if (markEdit?.userSettings !== undefined && raw !== undefined) {
      markEdit.userSettings.language = setting;
    }
  }
  const resolved = resolveUiLanguage(setting);
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.uiLanguage = resolved;
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('markedit-language-changed', {
      detail: { language: resolved, setting },
    }));
  }
  return resolved;
}

export function resolveSpeechLocale(text: string, uiLang: UiLanguage = getUiLanguage()): string {
  if (/[가-힣]/.test(text)) {
    return 'ko-KR';
  }
  if (/[\u3040-\u30ff]/.test(text)) {
    return 'ja-JP';
  }
  if (/[\u4e00-\u9fff]/.test(text)) {
    return uiLang === 'zh-Hant' ? 'zh-TW' : (uiLang === 'ja' ? 'ja-JP' : 'zh-CN');
  }
  switch (uiLang) {
    case 'ko': return 'ko-KR';
    case 'ja': return 'ja-JP';
    case 'zh-Hans': return 'zh-CN';
    case 'zh-Hant': return 'zh-TW';
    case 'es': return 'es-ES';
    case 'fr': return 'fr-FR';
    case 'de': return 'de-DE';
    case 'en':
    default:
      return 'en-US';
  }
}

/**
 * Shared translation dictionary keyed by exact English source text.
 * When the active language is 'en', `t(en)` always returns `en` verbatim.
 */
const MESSAGES: Record<string, TranslationMap> = {
  // --- Settings Modal ---
  Settings: { ko: '설정', ja: '設定', 'zh-Hans': '设置', 'zh-Hant': '設定', es: 'Ajustes', fr: 'Réglages', de: 'Einstellungen' },
  General: { ko: '일반', ja: '一般', 'zh-Hans': '常规', 'zh-Hant': '一般', es: 'General', fr: 'Général', de: 'Allgemein' },
  Editor: { ko: '에디터', ja: 'エディター', 'zh-Hans': '编辑器', 'zh-Hant': '編輯器', es: 'Editor', fr: 'Éditeur', de: 'Editor' },
  Assistant: { ko: '어시스턴트', ja: 'アシスタント', 'zh-Hans': '助手', 'zh-Hant': '助理', es: 'Asistente', fr: 'Assistant', de: 'Assistent' },
  Preview: { ko: '미리보기', ja: 'プレビュー', 'zh-Hans': '预览', 'zh-Hant': '預覽', es: 'Vista previa', fr: 'Aperçu', de: 'Vorschau' },
  Window: { ko: '창', ja: 'ウィンドウ', 'zh-Hans': '窗口', 'zh-Hant': '視窗', es: 'Ventana', fr: 'Fenêtre', de: 'Fenster' },
  Language: { ko: '언어', ja: '言語', 'zh-Hans': '语言', 'zh-Hant': '語言', es: 'Idioma', fr: 'Langue', de: 'Sprache' },
  'On Startup': { ko: '시작 시', ja: '起動時', 'zh-Hans': '启动时', 'zh-Hant': '啟動時', es: 'Al iniciar', fr: 'Au démarrage', de: 'Beim Start' },
  'Check for Updates Automatically': { ko: '자동으로 업데이트 확인', ja: 'アップデートを自動確認', 'zh-Hans': '自动检查更新', 'zh-Hant': '自動檢查更新', es: 'Buscar actualizaciones automáticamente', fr: 'Rechercher les mises à jour automatiquement', de: 'Automatisch nach Updates suchen' },
  Appearance: { ko: '화면 모드', ja: '外観', 'zh-Hans': '外观', 'zh-Hant': '外觀', es: 'Apariencia', fr: 'Apparence', de: 'Erscheinungsbild' },
  'New Filename Extension': { ko: '새 파일 확장자', ja: '新規ファイル拡張子', 'zh-Hans': '新建文件扩展名', 'zh-Hant': '新檔案副檔名', es: 'Extensión de archivo nuevo', fr: 'Extension des nouveaux fichiers', de: 'Dateiendung für neue Dateien' },
  'Default Text Encoding': { ko: '기본 텍스트 인코딩', ja: 'デフォルト文字エンコーディング', 'zh-Hans': '默认文本编码', 'zh-Hant': '預設文字編碼', es: 'Codificación de texto predeterminada', fr: 'Encodage texte par défaut', de: 'Standard-Textcodierung' },
  'Default Line Endings': { ko: '기본 줄바꿈 방식', ja: 'デフォルト改行コード', 'zh-Hans': '默认换行符', 'zh-Hant': '預設換行符號', es: 'Fin de línea predeterminado', fr: 'Fins de ligne par défaut', de: 'Standard-Zeilenenden' },
  'Markdown Parser': { ko: '마크다운 파서', ja: 'Markdown パーサー', 'zh-Hans': 'Markdown 解析器', 'zh-Hant': 'Markdown 解析器', es: 'Analizador Markdown', fr: 'Parseur Markdown', de: 'Markdown-Parser' },

  // --- Common Actions ---
  Close: { ko: '닫기', ja: '閉じる', 'zh-Hans': '关闭', 'zh-Hant': '關閉', es: 'Cerrar', fr: 'Fermer', de: 'Schließen' },
  Done: { ko: '완료', ja: '完了', 'zh-Hans': '完成', 'zh-Hant': '完成', es: 'Hecho', fr: 'Terminé', de: 'Fertig' },
  Cancel: { ko: '취소', ja: 'キャンセル', 'zh-Hans': '取消', 'zh-Hant': '取消', es: 'Cancelar', fr: 'Annuler', de: 'Abbrechen' },
  Refresh: { ko: '새로고침', ja: '更新', 'zh-Hans': '刷新', 'zh-Hant': '重新整理', es: 'Actualizar', fr: 'Actualiser', de: 'Aktualisieren' },
  Add: { ko: '추가', ja: '追加', 'zh-Hans': '添加', 'zh-Hant': '新增', es: 'Añadir', fr: 'Ajouter', de: 'Hinzufügen' },
  Delete: { ko: '삭제', ja: '削除', 'zh-Hans': '删除', 'zh-Hant': '刪除', es: 'Eliminar', fr: 'Supprimer', de: 'Löschen' },
  Open: { ko: '열기', ja: '開く', 'zh-Hans': '打开', 'zh-Hant': '開啟', es: 'Abrir', fr: 'Ouvrir', de: 'Öffnen' },
  Save: { ko: '저장', ja: '保存', 'zh-Hans': '保存', 'zh-Hant': '儲存', es: 'Guardar', fr: 'Enregistrer', de: 'Sichern' },
  'Loading…': { ko: '불러오는 중…', ja: '読み込み中…', 'zh-Hans': '加载中…', 'zh-Hant': '載入中…', es: 'Cargando…', fr: 'Chargement…', de: 'Laden…' },

  // --- Sidebar ---
  'Explorer (Ctrl+Shift+E)': { ko: '탐색기 (Ctrl+Shift+E)', ja: 'エクスプローラー (Ctrl+Shift+E)', 'zh-Hans': '资源管理器 (Ctrl+Shift+E)', 'zh-Hant': '檔案總管 (Ctrl+Shift+E)', es: 'Explorador (Ctrl+Shift+E)', fr: 'Explorateur (Ctrl+Shift+E)', de: 'Explorer (Ctrl+Shift+E)' },
  'Collapse All': { ko: '모두 접기', ja: 'すべて折りたたむ', 'zh-Hans': '全部折叠', 'zh-Hant': '全部摺疊', es: 'Contraer todo', fr: 'Tout réduire', de: 'Alle einklappen' },
  'Refresh Explorer': { ko: '탐색기 새로고침', ja: 'エクスプローラーを更新', 'zh-Hans': '刷新资源管理器', 'zh-Hant': '重新整理檔案總管', es: 'Actualizar explorador', fr: 'Actualiser l’explorateur', de: 'Explorer aktualisieren' },
  'Close Side Bar': { ko: '사이드바 닫기', ja: 'サイドバーを閉じる', 'zh-Hans': '关闭侧边栏', 'zh-Hant': '關閉側邊欄', es: 'Cerrar barra lateral', fr: 'Fermer la barre latérale', de: 'Seitenleiste schließen' },
  Outline: { ko: '목차', ja: 'アウトライン', 'zh-Hans': '大纲', 'zh-Hant': '大綱', es: 'Esquema', fr: 'Plan', de: 'Gliederung' },
  'Add Heading': { ko: '제목 추가', ja: '見出しを追加', 'zh-Hans': '添加标题', 'zh-Hant': '新增標題', es: 'Añadir título', fr: 'Ajouter un titre', de: 'Überschrift hinzufügen' },
  'Refresh Outline': { ko: '목차 새로고침', ja: 'アウトラインを更新', 'zh-Hans': '刷新大纲', 'zh-Hant': '重新整理大綱', es: 'Actualizar esquema', fr: 'Actualiser le plan', de: 'Gliederung aktualisieren' },
  'Search in Files (Ctrl+Shift+F)': { ko: '파일에서 검색 (Ctrl+Shift+F)', ja: 'ファイル内検索 (Ctrl+Shift+F)', 'zh-Hans': '在文件中搜索 (Ctrl+Shift+F)', 'zh-Hant': '在檔案中搜尋 (Ctrl+Shift+F)', es: 'Buscar en archivos (Ctrl+Shift+F)', fr: 'Rechercher dans les fichiers (Ctrl+Shift+F)', de: 'In Dateien suchen (Ctrl+Shift+F)' },
  'Source Control (Git)': { ko: '소스 제어 (Git)', ja: 'ソース管理 (Git)', 'zh-Hans': '源代码管理 (Git)', 'zh-Hant': '原始碼管理 (Git)', es: 'Control de código (Git)', fr: 'Contrôle de version (Git)', de: 'Quellcodeverwaltung (Git)' },
  'Backlinks & #tags': { ko: '백링크 및 #태그', ja: 'バックリンクと #タグ', 'zh-Hans': '反向链接与 #标签', 'zh-Hant': '反向連結與 #標籤', es: 'Enlaces inversos y #etiquetas', fr: 'Rétroliens et #étiquettes', de: 'Backlinks & #Tags' },
  'Refresh Backlinks & Tags': { ko: '백링크/태그 새로고침', ja: 'バックリンクとタグを更新', 'zh-Hans': '刷新反向链接与标签', 'zh-Hant': '重新整理反向連結與標籤', es: 'Actualizar enlaces y etiquetas', fr: 'Actualiser rétroliens et étiquettes', de: 'Backlinks & Tags aktualisieren' },
  'Bookmarks & Reading Tags': { ko: '책갈피 및 읽기 태그', ja: 'ブックマークと読書タグ', 'zh-Hans': '书签与阅读标签', 'zh-Hant': '書籤與閱讀標籤', es: 'Marcadores y etiquetas de lectura', fr: 'Signets et étiquettes de lecture', de: 'Lesezeichen & Lesetags' },
  'Add Bookmark / Tag': { ko: '책갈피 / 태그 추가', ja: 'ブックマーク / タグを追加', 'zh-Hans': '添加书签 / 标签', 'zh-Hant': '新增書籤 / 標籤', es: 'Añadir marcador / etiqueta', fr: 'Ajouter signet / étiquette', de: 'Lesezeichen / Tag hinzufügen' },
  'Open bookmark.json': { ko: 'bookmark.json 열기', ja: 'bookmark.json を開く', 'zh-Hans': '打开 bookmark.json', 'zh-Hant': '開啟 bookmark.json', es: 'Abrir bookmark.json', fr: 'Ouvrir bookmark.json', de: 'bookmark.json öffnen' },
  'Refresh Bookmarks': { ko: '책갈피 새로고침', ja: 'ブックマークを更新', 'zh-Hans': '刷新书签', 'zh-Hant': '重新整理書籤', es: 'Actualizar marcadores', fr: 'Actualiser les signets', de: 'Lesezeichen aktualisieren' },

  // --- Extensions Modal ---
  'Manage Theme': { ko: '테마 관리', ja: 'テーマ管理', 'zh-Hans': '管理主题', 'zh-Hant': '管理主題', es: 'Gestionar temas', fr: 'Gérer les thèmes', de: 'Themes verwalten' },
  'Manage Parsers': { ko: '파서 관리', ja: 'パーサー管理', 'zh-Hans': '管理解析器', 'zh-Hant': '管理解析器', es: 'Gestionar analizadores', fr: 'Gérer les parseurs', de: 'Parser verwalten' },
  'Manage Exporters': { ko: '내보내기 도구 관리', ja: 'エクスポーター管理', 'zh-Hans': '管理导出器', 'zh-Hant': '管理匯出工具', es: 'Gestionar exportadores', fr: 'Gérer les exportateurs', de: 'Exporter verwalten' },
  Discover: { ko: '탐색', ja: '見つける', 'zh-Hans': '发现', 'zh-Hant': '探索', es: 'Descubrir', fr: 'Découvrir', de: 'Entdecken' },
  Installed: { ko: '설치됨', ja: 'インストール済み', 'zh-Hans': '已安装', 'zh-Hant': '已安裝', es: 'Instaladas', fr: 'Installées', de: 'Installiert' },
  Updates: { ko: '업데이트', ja: 'アップデート', 'zh-Hans': '更新', 'zh-Hant': '更新', es: 'Actualizaciones', fr: 'Mises à jour', de: 'Updates' },
  Install: { ko: '설치', ja: 'インストール', 'zh-Hans': '安装', 'zh-Hant': '安裝', es: 'Instalar', fr: 'Installer', de: 'Installieren' },
  Uninstall: { ko: '제거', ja: 'アンインストール', 'zh-Hans': '卸载', 'zh-Hant': '解除安裝', es: 'Desinstalar', fr: 'Désinstaller', de: 'Deinstallieren' },
  Update: { ko: '업데이트', ja: 'アップデート', 'zh-Hans': '更新', 'zh-Hant': '更新', es: 'Actualizar', fr: 'Mettre à jour', de: 'Aktualisieren' },
  Homepage: { ko: '홈페이지', ja: 'ホームページ', 'zh-Hans': '主页', 'zh-Hant': '首頁', es: 'Sitio web', fr: 'Page d’accueil', de: 'Webseite' },
  'Install from URL...': { ko: 'URL에서 설치…', ja: 'URL からインストール…', 'zh-Hans': '从 URL 安装…', 'zh-Hant': '從 URL 安裝…', es: 'Instalar desde URL…', fr: 'Installer depuis une URL…', de: 'Per URL installieren…' },
  'Sample Theme': { ko: '샘플 테마', ja: 'サンプルテーマ', 'zh-Hans': '示例主题', 'zh-Hant': '範例主題', es: 'Tema de ejemplo', fr: 'Thème d’exemple', de: 'Beispiel-Theme' },
  'Open Folder': { ko: '폴더 열기', ja: 'フォルダを開く', 'zh-Hans': '打开文件夹', 'zh-Hant': '開啟資料夾', es: 'Abrir carpeta', fr: 'Ouvrir le dossier', de: 'Ordner öffnen' },
  'No themes found.': { ko: '테마를 찾을 수 없습니다.', ja: 'テーマが見つかりません。', 'zh-Hans': '未找到主题。', 'zh-Hant': '找不到主題。', es: 'No se encontraron temas.', fr: 'Aucun thème trouvé.', de: 'Keine Themes gefunden.' },
  'No installed themes.': { ko: '설치된 테마가 없습니다.', ja: 'インストール済みのテーマはありません。', 'zh-Hans': '没有已安装的主题。', 'zh-Hant': '沒有已安裝的主題。', es: 'No hay temas instalados.', fr: 'Aucun thème installé.', de: 'Keine Themes installiert.' },
  'All themes are up to date.': { ko: '모든 테마가 최신 상태입니다.', ja: 'すべてのテーマは最新です。', 'zh-Hans': '所有主题均为最新版本。', 'zh-Hant': '所有主題皆為最新版本。', es: 'Todos los temas están actualizados.', fr: 'Tous les thèmes sont à jour.', de: 'Alle Themes sind aktuell.' },
  'No parsers found.': { ko: '파서를 찾을 수 없습니다.', ja: 'パーサーが見つかりません。', 'zh-Hans': '未找到解析器。', 'zh-Hant': '找不到解析器。', es: 'No se encontraron analizadores.', fr: 'Aucun parseur trouvé.', de: 'Keine Parser gefunden.' },
  'No installed parsers.': { ko: '설치된 파서가 없습니다.', ja: 'インストール済みのパーサーはありません。', 'zh-Hans': '没有已安装的解析器。', 'zh-Hant': '沒有已安裝的解析器。', es: 'No hay analizadores instalados.', fr: 'Aucun parseur installé.', de: 'Keine Parser installiert.' },
  'All parsers are up to date.': { ko: '모든 파서가 최신 상태입니다.', ja: 'すべてのパーサーは最新です。', 'zh-Hans': '所有解析器均为最新版本。', 'zh-Hant': '所有解析器皆為最新版本。', es: 'Todos los analizadores están actualizados.', fr: 'Tous les parseurs sont à jour.', de: 'Alle Parser sind aktuell.' },
  'No exporters found.': { ko: '내보내기 도구를 찾을 수 없습니다.', ja: 'エクスポーターが見つかりません。', 'zh-Hans': '未找到导出器。', 'zh-Hant': '找不到匯出工具。', es: 'No se encontraron exportadores.', fr: 'Aucun exportateur trouvé.', de: 'Keine Exporter gefunden.' },
  'No installed exporters.': { ko: '설치된 내보내기 도구가 없습니다.', ja: 'インストール済みのエクスポーターはありません。', 'zh-Hans': '没有已安装的导出器。', 'zh-Hant': '沒有已安裝的匯出工具。', es: 'No hay exportadores instalados.', fr: 'Aucun exportateur installé.', de: 'Keine Exporter installiert.' },
  'All exporters are up to date.': { ko: '모든 내보내기 도구가 최신 상태입니다.', ja: 'すべてのエクスポーターは最新です。', 'zh-Hans': '所有导出器均为最新版本。', 'zh-Hant': '所有匯出工具皆為最新版本。', es: 'Todos los exportadores están actualizados.', fr: 'Tous les exportateurs sont à jour.', de: 'Alle Exporter sind aktuell.' },

  // --- PDF Viewer ---
  Fit: { ko: '맞춤', ja: '幅に合わせる', 'zh-Hans': '适应', 'zh-Hant': '符合', es: 'Ajustar', fr: 'Ajuster', de: 'Einpassen' },
  'Fit Width': { ko: '너비 맞춤', ja: '幅に合わせる', 'zh-Hans': '适应宽度', 'zh-Hant': '符合寬度', es: 'Ajustar al ancho', fr: 'Ajuster à la largeur', de: 'An Breite anpassen' },
  'Cite Selection': { ko: '선택 인용 복사', ja: '選択を引用コピー', 'zh-Hans': '引用选中内容', 'zh-Hant': '引用選取內容', es: 'Citar selección', fr: 'Citer la sélection', de: 'Auswahl zitieren' },
  'Copied!': { ko: '복사됨!', ja: 'コピーしました！', 'zh-Hans': '已复制！', 'zh-Hant': '已複製！', es: '¡Copiado!', fr: 'Copié !', de: 'Kopiert!' },
  'Copy selected PDF text as Markdown citation and add to Project Notes': {
    ko: '선택한 PDF 텍스트를 마크다운 인용문으로 복사하고 프로젝트 메모에 추가',
    ja: '選択した PDF テキストを Markdown 引用としてコピーしプロジェクトメモに追加',
    'zh-Hans': '将选中的 PDF 文本复制为 Markdown 引用并添加到项目备注',
    'zh-Hant': '將選取的 PDF 文字複製為 Markdown 引用並加入專案備註',
    es: 'Copiar el texto PDF seleccionado como cita Markdown y añadirlo a notas del proyecto',
    fr: 'Copier le texte PDF sélectionné en citation Markdown et l’ajouter aux notes du projet',
    de: 'Ausgewählten PDF-Text als Markdown-Zitat kopieren und zu Projektnotizen hinzufügen',
  },
  Reload: { ko: '다시 불러오기', ja: '再読み込み', 'zh-Hans': '重新加载', 'zh-Hant': '重新載入', es: 'Recargar', fr: 'Recharger', de: 'Neu laden' },
  'Open Externally': { ko: '외부 앱에서 열기', ja: '外部アプリで開く', 'zh-Hans': '用外部应用打开', 'zh-Hant': '以外部應用程式開啟', es: 'Abrir externamente', fr: 'Ouvrir en externe', de: 'Extern öffnen' },

  // --- Command Palette & Writing Studio ---
  Writing: { ko: '집필', ja: '執筆', 'zh-Hans': '写作', 'zh-Hant': '寫作', es: 'Escritura', fr: 'Rédaction', de: 'Schreiben' },
  Publishing: { ko: '출판', ja: '出版', 'zh-Hans': '出版', 'zh-Hant': '出版', es: 'Publicación', fr: 'Édition', de: 'Veröffentlichung' },
  'Compile Book / Build EPUB…': { ko: '도서 컴파일 / EPUB 빌드…', ja: '書籍コンパイル / EPUB ビルド…', 'zh-Hans': '编译书籍 / 生成 EPUB…', 'zh-Hant': '編譯書籍 / 建立 EPUB…', es: 'Compilar libro / Generar EPUB…', fr: 'Compiler le livre / Générer EPUB…', de: 'Buch kompilieren / EPUB erstellen…' },
  'Quick Compile Active Profile': { ko: '활성 프로필 빠른 컴파일', ja: 'アクティブプロファイルを高速コンパイル', 'zh-Hans': '快速编译当前配置', 'zh-Hant': '快速編譯作用中設定檔', es: 'Compilar rápido perfil activo', fr: 'Compilation rapide du profil actif', de: 'Aktives Profil schnell kompilieren' },
  'Corkboard & Outliner': { ko: '코르크보드 · 아웃라이너', ja: 'コルクボード・アウトライナー', 'zh-Hans': '软木板与大纲', 'zh-Hant': '軟木板與大綱', es: 'Corcho y esquema', fr: 'Tableau et plan', de: 'Pinnwand & Gliederung' },
  'Continuous Folder View': { ko: '폴더 연속 보기', ja: 'フォルダ連続表示', 'zh-Hans': '文件夹连续视图', 'zh-Hant': '資料夾連續檢視', es: 'Vista continua de carpeta', fr: 'Vue continue du dossier', de: 'Fortlaufende Ordneransicht' },
  'Dual-File Split Editor': { ko: '이중 문서 편집', ja: '2ファイル分割編集', 'zh-Hans': '双文档分栏编辑', 'zh-Hant': '雙文件分割編輯', es: 'Editor dividido de dos archivos', fr: 'Éditeur scindé à deux fichiers', de: 'Zwei-Dateien-Split-Editor' },
  'Snapshots & Diff': { ko: '스냅샷 비교', ja: 'スナップショット比較', 'zh-Hans': '快照与对比', 'zh-Hant': '快照與比較', es: 'Instantáneas y diferencias', fr: 'Instantanés et différences', de: 'Schnappschüsse & Vergleich' },
  'Writing Inspector': { ko: '집필 인스펙터', ja: '執筆インスペクタ', 'zh-Hans': '写作检查器', 'zh-Hant': '寫作檢閱器', es: 'Inspector de escritura', fr: 'Inspecteur de rédaction', de: 'Schreibinspektor' },
  'Toggle Writing Inspector': { ko: '집필 인스펙터', ja: '執筆インスペクタ切替', 'zh-Hans': '切换写作检查器', 'zh-Hant': '切換寫作檢閱器', es: 'Alternar inspector de escritura', fr: 'Afficher/masquer l’inspecteur', de: 'Schreibinspektor umschalten' },
  'Writing Targets & Sprint Timer': { ko: '집필 목표 · 스프린트 타이머', ja: '執筆目標・スプリントタイマー', 'zh-Hans': '写作目标与冲刺计时器', 'zh-Hant': '寫作目標與衝刺計時器', es: 'Objetivos y temporizador sprint', fr: 'Objectifs et minuteur de sprint', de: 'Schreibziele & Sprint-Timer' },
  'Toggle Style & Repetition Check': { ko: '문체 · 반복 검사', ja: '文体・重複チェック切替', 'zh-Hans': '切换文风与重复检查', 'zh-Hant': '切換文風與重複檢查', es: 'Alternar revisión de estilo', fr: 'Vérification style et répétitions', de: 'Stil- & Wiederholungsprüfung' },
  'Manuscript Report': { ko: '원고 분석 리포트', ja: '原稿分析レポート', 'zh-Hans': '书稿分析报告', 'zh-Hant': '書稿分析報告', es: 'Informe del manuscrito', fr: 'Rapport du manuscrit', de: 'Manuskriptbericht' },
  'Read Aloud': { ko: '음성 낭독 퇴고', ja: '読み上げ校正', 'zh-Hans': '朗读校对', 'zh-Hant': '朗讀校對', es: 'Leer en voz alta', fr: 'Lecture à voix haute', de: 'Vorlesen' },
  'Alternate Takes (Selection)': { ko: '선택 문단 대안 비교', ja: '選択段落の別案比較', 'zh-Hans': '选区备选版本', 'zh-Hant': '選取區備選版本', es: 'Versiones alternativas (selección)', fr: 'Variantes (sélection)', de: 'Alternative Fassungen (Auswahl)' },
  'Revision Tracking': { ko: '개정 추적 · 변경 표시', ja: '改訂履歴・変更表示', 'zh-Hans': '修订跟踪', 'zh-Hant': '修訂追蹤', es: 'Seguimiento de revisiones', fr: 'Suivi des révisions', de: 'Überarbeitungsverfolgung' },

  // --- Authoring Status & Labels ---
  'To Do': { ko: '초고 전', ja: '未着手', 'zh-Hans': '待写', 'zh-Hant': '待寫', es: 'Por hacer', fr: 'À faire', de: 'Zu tun' },
  Draft: { ko: '초고', ja: '下書き', 'zh-Hans': '初稿', 'zh-Hant': '初稿', es: 'Borrador', fr: 'Brouillon', de: 'Entwurf' },
  Revising: { ko: '퇴고 중', ja: '推敲中', 'zh-Hans': '修订中', 'zh-Hant': '修訂中', es: 'En revisión', fr: 'En révision', de: 'In Überarbeitung' },
  Final: { ko: '완료', ja: '完了', 'zh-Hans': '终稿', 'zh-Hant': '終稿', es: 'Final', fr: 'Final', de: 'Final' },
  None: { ko: '없음', ja: 'なし', 'zh-Hans': '无', 'zh-Hant': '無', es: 'Ninguno', fr: 'Aucun', de: 'Keine' },
  Blue: { ko: '파랑', ja: '青', 'zh-Hans': '蓝', 'zh-Hant': '藍', es: 'Azul', fr: 'Bleu', de: 'Blau' },
  Green: { ko: '초록', ja: '緑', 'zh-Hans': '绿', 'zh-Hant': '綠', es: 'Verde', fr: 'Vert', de: 'Grün' },
  Amber: { ko: '주황', ja: 'アンバー', 'zh-Hans': '琥珀', 'zh-Hant': '琥珀', es: 'Ámbar', fr: 'Ambre', de: 'Bernstein' },
  Rose: { ko: '장미', ja: 'ローズ', 'zh-Hans': '玫瑰', 'zh-Hant': '玫瑰', es: 'Rosa', fr: 'Rose', de: 'Rosa' },
  Purple: { ko: '보라', ja: '紫', 'zh-Hans': '紫', 'zh-Hant': '紫', es: 'Morado', fr: 'Violet', de: 'Lila' },
  Cards: { ko: '카드', ja: 'カード', 'zh-Hans': '卡片', 'zh-Hant': '卡片', es: 'Tarjetas', fr: 'Cartes', de: 'Karten' },
  Outliner: { ko: '아웃라이너', ja: 'アウトライナー', 'zh-Hans': '大纲视图', 'zh-Hant': '大綱檢視', es: 'Esquema', fr: 'Plan', de: 'Gliederung' },
  'All Statuses': { ko: '모든 상태', ja: 'すべてのステータス', 'zh-Hans': '所有状态', 'zh-Hant': '所有狀態', es: 'Todos los estados', fr: 'Tous les statuts', de: 'Alle Status' },
  Glossary: { ko: '용어집', ja: '用語集', 'zh-Hans': '术语表', 'zh-Hant': '術語表', es: 'Glosario', fr: 'Glossaire', de: 'Glossar' },
  Notes: { ko: '문서 메모', ja: 'メモ', 'zh-Hans': '笔记', 'zh-Hant': '筆記', es: 'Notas', fr: 'Notes', de: 'Notizen' },
  Target: { ko: '목표', ja: '目標', 'zh-Hans': '目标', 'zh-Hant': '目標', es: 'Objetivo', fr: 'Objectif', de: 'Ziel' },
  Document: { ko: '문서', ja: 'ドキュメント', 'zh-Hans': '文档', 'zh-Hant': '文件', es: 'Documento', fr: 'Document', de: 'Dokument' },
  Folder: { ko: '폴더', ja: 'フォルダ', 'zh-Hans': '文件夹', 'zh-Hant': '資料夾', es: 'Carpeta', fr: 'Dossier', de: 'Ordner' },
  Synopsis: { ko: '시놉시스', ja: 'あらすじ', 'zh-Hans': '梗概', 'zh-Hant': '大綱摘要', es: 'Sinopsis', fr: 'Synopsis', de: 'Zusammenfassung' },
  'Apply to Editor': { ko: '본문에 적용', ja: 'エディターに適用', 'zh-Hans': '应用到编辑器', 'zh-Hant': '套用至編輯器', es: 'Aplicar al editor', fr: 'Appliquer à l’éditeur', de: 'Im Editor anwenden' },
  Reopen: { ko: '해제', ja: '再開', 'zh-Hans': '重新打开', 'zh-Hant': '重新開啟', es: 'Reabrir', fr: 'Rouvrir', de: 'Wieder öffnen' },
  Resolve: { ko: '해결', ja: '解決', 'zh-Hans': '解决', 'zh-Hant': '解決', es: 'Resolver', fr: 'Résoudre', de: 'Erledigen' },

  // --- Sidebar Headers, Empty States & Tooltips ---
  EXPLORER: { ko: '탐색기', ja: 'エクスプローラー', 'zh-Hans': '资源管理器', 'zh-Hant': '檔案總管', es: 'EXPLORADOR', fr: 'EXPLORATEUR', de: 'EXPLORER' },
  OUTLINE: { ko: '목차', ja: 'アウトライン', 'zh-Hans': '大纲', 'zh-Hant': '大綱', es: 'ESQUEMA', fr: 'PLAN', de: 'GLIEDERUNG' },
  SEARCH: { ko: '검색', ja: '検索', 'zh-Hans': '搜索', 'zh-Hant': '搜尋', es: 'BUSCAR', fr: 'RECHERCHE', de: 'SUCHE' },
  'SOURCE CONTROL': { ko: '소스 제어', ja: 'ソース管理', 'zh-Hans': '源代码管理', 'zh-Hant': '原始碼管理', es: 'CONTROL DE CÓDIGO', fr: 'CONTRÔLE DE VERSION', de: 'QUELLCODEVERWALTUNG' },
  'BACKLINKS & TAGS': { ko: '백링크 및 태그', ja: 'バックリンクとタグ', 'zh-Hans': '反向链接与标签', 'zh-Hant': '反向連結與標籤', es: 'ENLACES Y ETIQUETAS', fr: 'RÉTROLIENS ET ÉTIQUETTES', de: 'BACKLINKS & TAGS' },
  BOOKMARKS: { ko: '책갈피', ja: 'ブックマーク', 'zh-Hans': '书签', 'zh-Hant': '書籤', es: 'MARCADORES', fr: 'SIGNETS', de: 'LESEZEICHEN' },
  'NO FOLDER OPENED': { ko: '열린 폴더 없음', ja: 'フォルダが開かれていません', 'zh-Hans': '未打开文件夹', 'zh-Hant': '未開啟資料夾', es: 'NINGUNA CARPETA ABIERTA', fr: 'AUCUN DOSSIER OUVERT', de: 'KEIN ORDNER GEÖFFNET' },
  'You have not yet opened a folder. Open a folder to view and edit Markdown files.': {
    ko: '아직 연 폴더가 없습니다. 폴더를 열어 Markdown 파일을 보고 편집하세요.',
    ja: 'まだフォルダが開かれていません。フォルダを開いて Markdown ファイルを表示・編集してください。',
    'zh-Hans': '尚未打开文件夹。打开文件夹以查看和编辑 Markdown 文件。',
    'zh-Hant': '尚未開啟資料夾。開啟資料夾以檢視並編輯 Markdown 檔案。',
    es: 'Aún no has abierto ninguna carpeta. Abre una carpeta para ver y editar archivos Markdown.',
    fr: 'Vous n’avez pas encore ouvert de dossier. Ouvrez un dossier pour afficher et modifier des fichiers Markdown.',
    de: 'Es wurde noch kein Ordner geöffnet. Öffnen Sie einen Ordner, um Markdown-Dateien anzuzeigen und zu bearbeiten.',
  },
  'Open Folder…': { ko: '폴더 열기…', ja: 'フォルダを開く…', 'zh-Hans': '打开文件夹…', 'zh-Hant': '開啟資料夾…', es: 'Abrir carpeta…', fr: 'Ouvrir un dossier…', de: 'Ordner öffnen…' },
  'Open File…': { ko: '파일 열기…', ja: 'ファイルを開く…', 'zh-Hans': '打开文件…', 'zh-Hant': '開啟檔案…', es: 'Abrir archivo…', fr: 'Ouvrir un fichier…', de: 'Datei öffnen…' },
  OR: { ko: '또는', ja: 'または', 'zh-Hans': '或', 'zh-Hant': '或', es: 'O', fr: 'OU', de: 'ODER' },
  'Open from Git…': { ko: 'Git에서 열기…', ja: 'Git から開く…', 'zh-Hans': '从 Git 打开…', 'zh-Hant': '從 Git 開啟…', es: 'Abrir desde Git…', fr: 'Ouvrir depuis Git…', de: 'Aus Git öffnen…' },
  'Drag to resize sidebar': { ko: '드래그하여 사이드바 크기 조절', ja: 'ドラッグしてサイドバーの幅を変更', 'zh-Hans': '拖动以调整侧边栏大小', 'zh-Hant': '拖曳以調整側邊欄大小', es: 'Arrastrar para redimensionar la barra lateral', fr: 'Glisser pour redimensionner la barre latérale', de: 'Ziehen, um Seitenleiste anzupassen' },
  'Files (Explorer)': { ko: '파일 (탐색기)', ja: 'ファイル (エクスプローラー)', 'zh-Hans': '文件 (资源管理器)', 'zh-Hant': '檔案 (檔案總管)', es: 'Archivos (Explorador)', fr: 'Fichiers (Explorateur)', de: 'Dateien (Explorer)' },
  Search: { ko: '검색', ja: '検索', 'zh-Hans': '搜索', 'zh-Hant': '搜尋', es: 'Buscar', fr: 'Rechercher', de: 'Suchen' },
  'Git (Source Control)': { ko: 'Git (소스 제어)', ja: 'Git (ソース管理)', 'zh-Hans': 'Git (源代码管理)', 'zh-Hant': 'Git (原始碼管理)', es: 'Git (Control de código)', fr: 'Git (Contrôle de version)', de: 'Git (Quellcodeverwaltung)' },
  'Backlinks & Tags': { ko: '백링크 및 태그', ja: 'バックリンクとタグ', 'zh-Hans': '反向链接与标签', 'zh-Hant': '反向連結與標籤', es: 'Enlaces inversos y etiquetas', fr: 'Rétroliens et étiquettes', de: 'Backlinks & Tags' },
  Bookmarks: { ko: '책갈피', ja: 'ブックマーク', 'zh-Hans': '书签', 'zh-Hant': '書籤', es: 'Marcadores', fr: 'Signets', de: 'Lesezeichen' },
  Edit: { ko: '편집', ja: '編集', 'zh-Hans': '编辑', 'zh-Hant': '編輯', es: 'Editar', fr: 'Modifier', de: 'Bearbeiten' },
  Split: { ko: '분할', ja: '分割', 'zh-Hans': '分栏', 'zh-Hant': '分割', es: 'Dividir', fr: 'Scinder', de: 'Geteilt' },
  'Mark as Next Read': { ko: '다음 읽을 곳 표시', ja: '次に読む位置をマーク', 'zh-Hans': '标记为下次阅读位置', 'zh-Hant': '標記為下次閱讀位置', es: 'Marcar como próxima lectura', fr: 'Marquer comme prochaine lecture', de: 'Als nächste Lesestelle markieren' },
  'Add Bookmark / Tag…': { ko: '책갈피 / 태그 추가…', ja: 'ブックマーク / タグを追加…', 'zh-Hans': '添加书签 / 标签…', 'zh-Hant': '新增書籤 / 標籤…', es: 'Añadir marcador / etiqueta…', fr: 'Ajouter signet / étiquette…', de: 'Lesezeichen / Tag hinzufügen…' },
  'View All Bookmarks': { ko: '북마크 모두 보기', ja: 'すべてのブックマークを表示', 'zh-Hans': '查看所有书签', 'zh-Hant': '檢視所有書籤', es: 'Ver todos los marcadores', fr: 'Voir tous les signets', de: 'Alle Lesezeichen anzeigen' },
  'Sidebar pinned (long press to unpin)': { ko: '사이드바 고정됨 (길게 눌러 고정 해제)', ja: 'サイドバー固定中（長押しで解除）', 'zh-Hans': '侧边栏已固定（长按取消固定）', 'zh-Hant': '側邊欄已固定（長按取消固定）', es: 'Barra lateral fijada (mantén pulsado para desfijar)', fr: 'Barre latérale épinglée (appui long pour détacher)', de: 'Seitenleiste angeheftet (gedrückt halten zum Lösen)' },
  'Toggle sidebar (long press to pin)': { ko: '사이드바 토글 (길게 눌러 고정)', ja: 'サイドバー切替（長押しで固定）', 'zh-Hans': '切换侧边栏（长按固定）', 'zh-Hant': '切換側邊欄（長按固定）', es: 'Alternar barra lateral (mantén pulsado para fijar)', fr: 'Afficher/masquer la barre latérale (appui long pour épingler)', de: 'Seitenleiste umschalten (gedrückt halten zum Anheften)' },

  // --- Status Bar ---
  'Editor Status Bar': { ko: '에디터 상태 표시줄', ja: 'エディターステータスバー', 'zh-Hans': '编辑器状态栏', 'zh-Hant': '編輯器狀態列', es: 'Barra de estado del editor', fr: 'Barre d’état de l’éditeur', de: 'Editor-Statusleiste' },
  'Ln {line}, Col {col}': { ko: '{line}행, {col}열', ja: '{line}行, {col}列', 'zh-Hans': '行 {line}, 列 {col}', 'zh-Hant': '行 {line}, 列 {col}', es: 'Lín {line}, Col {col}', fr: 'Lig {line}, Col {col}', de: 'Zl {line}, Sp {col}' },
  'Ln {line}, Col {col} ({selected} selected)': { ko: '{line}행, {col}열 ({selected}자 선택)', ja: '{line}行, {col}列 ({selected}文字選択)', 'zh-Hans': '行 {line}, 列 {col} (已选 {selected})', 'zh-Hant': '行 {line}, 列 {col} (已選 {selected})', es: 'Lín {line}, Col {col} ({selected} sel.)', fr: 'Lig {line}, Col {col} ({selected} sél.)', de: 'Zl {line}, Sp {col} ({selected} ausgew.)' },
  '{count} word': { ko: '{count}단어', ja: '{count}語', 'zh-Hans': '{count} 词', 'zh-Hant': '{count} 字詞', es: '{count} palabra', fr: '{count} mot', de: '{count} Wort' },
  '{count} words': { ko: '{count}단어', ja: '{count}語', 'zh-Hans': '{count} 词', 'zh-Hant': '{count} 字詞', es: '{count} palabras', fr: '{count} mots', de: '{count} Wörter' },
  '{count} word selected': { ko: '{count}단어 선택', ja: '{count}語選択', 'zh-Hans': '已选 {count} 词', 'zh-Hant': '已選 {count} 字詞', es: '{count} palabra seleccionada', fr: '{count} mot sélectionné', de: '{count} Wort ausgewählt' },
  '{count} words selected': { ko: '{count}단어 선택', ja: '{count}語選択', 'zh-Hans': '已选 {count} 词', 'zh-Hant': '已選 {count} 字詞', es: '{count} palabras seleccionadas', fr: '{count} mots sélectionnés', de: '{count} Wörter ausgewählt' },
  '{count} chars': { ko: '{count}자', ja: '{count}文字', 'zh-Hans': '{count} 字符', 'zh-Hant': '{count} 字元', es: '{count} caracteres', fr: '{count} caractères', de: '{count} Zeichen' },
  '~{min} min read': { ko: '약 {min}분 읽기', ja: '読了約 {min} 分', 'zh-Hans': '约 {min} 分钟阅读', 'zh-Hant': '約 {min} 分鐘閱讀', es: '~{min} min de lectura', fr: '~{min} min de lecture', de: '~{min} Min. Lesezeit' },
  'Goal {current}/{target} ({pct}%)': { ko: '목표 {current}/{target} ({pct}%)', ja: '目標 {current}/{target} ({pct}%)', 'zh-Hans': '目标 {current}/{target} ({pct}%)', 'zh-Hant': '目標 {current}/{target} ({pct}%)', es: 'Meta {current}/{target} ({pct}%)', fr: 'Objectif {current}/{target} ({pct}%)', de: 'Ziel {current}/{target} ({pct}%)' },
  'Set Goal': { ko: '목표 설정', ja: '目標設定', 'zh-Hans': '设置目标', 'zh-Hant': '設定目標', es: 'Fijar meta', fr: 'Objectif', de: 'Ziel setzen' },
  'Set target word count for this document': { ko: '이 문서의 목표 단어 수 설정', ja: 'この書類の目標語数を設定', 'zh-Hans': '设置此文档的目标字数', 'zh-Hant': '設定此文件的目標字數', es: 'Establecer el objetivo de palabras de este documento', fr: 'Définir l’objectif de mots pour ce document', de: 'Zielwortanzahl für dieses Dokument festlegen' },
  'Target Word Count (0 or empty to clear)': { ko: '목표 단어 수 (0 또는 비우면 해제)', ja: '目標語数（0 または空欄で解除）', 'zh-Hans': '目标字数（0 或留空以清除）', 'zh-Hant': '目標字數（0 或留空以清除）', es: 'Objetivo de palabras (0 o vacío para quitar)', fr: 'Nombre de mots cible (0 ou vide pour effacer)', de: 'Zielwortanzahl (0 oder leer zum Löschen)' },
  'Today +{count}': { ko: '오늘 +{count}', ja: '今日 +{count}', 'zh-Hans': '今日 +{count}', 'zh-Hant': '今日 +{count}', es: 'Hoy +{count}', fr: 'Aujourd’hui +{count}', de: 'Heute +{count}' },
  'Open writing targets & sprint timer': { ko: '집필 목표 및 스프린트 타이머 열기', ja: '執筆目標・スプリントタイマーを開く', 'zh-Hans': '打开写作目标与冲刺计时器', 'zh-Hant': '開啟寫作目標與衝刺計時器', es: 'Abrir objetivos y temporizador de sprint', fr: 'Ouvrir les objectifs et le minuteur de sprint', de: 'Schreibziele & Sprint-Timer öffnen' },
  'Go to Line/Column': { ko: '행/열로 이동', ja: '行/列に移動', 'zh-Hans': '跳转到行/列', 'zh-Hant': '移至行/列', es: 'Ir a línea/columna', fr: 'Aller à la ligne/colonne', de: 'Zu Zeile/Spalte gehen' },
  'Toggle Document Statistics': { ko: '문서 통계 토글', ja: '文書統計を切り替え', 'zh-Hans': '切换文档统计', 'zh-Hant': '切換文件統計', es: 'Alternar estadísticas del documento', fr: 'Afficher/masquer les statistiques', de: 'Dokumentstatistik umschalten' },
  'Estimated reading time (~225 WPM)': { ko: '예상 읽기 시간 (약 225단어/분)', ja: '読了目安（約 225 語/分）', 'zh-Hans': '预计阅读时间（约 225 词/分钟）', 'zh-Hant': '預計閱讀時間（約 225 詞/分鐘）', es: 'Tiempo estimado de lectura (~225 ppm)', fr: 'Temps de lecture estimé (~225 mots/min)', de: 'Geschätzte Lesezeit (~225 W/Min.)' },
  'Select End of Line Sequence ({eol})': { ko: '줄바꿈 방식 선택 ({eol})', ja: '改行コードを選択 ({eol})', 'zh-Hans': '选择换行符序列 ({eol})', 'zh-Hant': '選擇換行符號 ({eol})', es: 'Seleccionar fin de línea ({eol})', fr: 'Choisir la fin de ligne ({eol})', de: 'Zeilenende auswählen ({eol})' },
  'Encoding: {enc}': { ko: '인코딩: {enc}', ja: 'エンコーディング: {enc}', 'zh-Hans': '编码: {enc}', 'zh-Hant': '編碼: {enc}', es: 'Codificación: {enc}', fr: 'Encodage : {enc}', de: 'Codierung: {enc}' },
  'Open Source Control (Git)': { ko: '소스 제어 (Git) 열기', ja: 'ソース管理 (Git) を開く', 'zh-Hans': '打开源代码管理 (Git)', 'zh-Hant': '開啟原始碼管理 (Git)', es: 'Abrir control de código (Git)', fr: 'Ouvrir le contrôle de version (Git)', de: 'Quellcodeverwaltung (Git) öffnen' },

  // --- Find Bar & Search Panel ---
  Find: { ko: '찾기', ja: '検索', 'zh-Hans': '查找', 'zh-Hant': '尋找', es: 'Buscar', fr: 'Rechercher', de: 'Suchen' },
  Replace: { ko: '바꾸기', ja: '置換', 'zh-Hans': '替换', 'zh-Hant': '取代', es: 'Reemplazar', fr: 'Remplacer', de: 'Ersetzen' },
  'Replace All': { ko: '모두 바꾸기', ja: 'すべて置換', 'zh-Hans': '全部替换', 'zh-Hant': '全部取代', es: 'Reemplazar todo', fr: 'Tout remplacer', de: 'Alle ersetzen' },
  'No results': { ko: '결과 없음', ja: '結果なし', 'zh-Hans': '无结果', 'zh-Hant': '沒有結果', es: 'Sin resultados', fr: 'Aucun résultat', de: 'Keine Ergebnisse' },
  '{current} of {total}': { ko: '{current} / {total}', ja: '{current} / {total}', 'zh-Hans': '第 {current} 项，共 {total} 项', 'zh-Hant': '第 {current} 項，共 {total} 項', es: '{current} de {total}', fr: '{current} sur {total}', de: '{current} von {total}' },
  '{total} results': { ko: '{total}개 결과', ja: '{total} 件の結果', 'zh-Hans': '{total} 个结果', 'zh-Hant': '{total} 個結果', es: '{total} resultados', fr: '{total} résultats', de: '{total} Ergebnisse' },
  'Toggle Replace (Ctrl+H)': { ko: '바꾸기 전환 (Ctrl+H)', ja: '置換を切り替え (Ctrl+H)', 'zh-Hans': '切换替换 (Ctrl+H)', 'zh-Hant': '切換取代 (Ctrl+H)', es: 'Alternar reemplazo (Ctrl+H)', fr: 'Afficher/masquer le remplacement (Ctrl+H)', de: 'Ersetzen umschalten (Strg+H)' },
  'Match Case': { ko: '대소문자 구분', ja: '大文字と小文字を区別', 'zh-Hans': '区分大小写', 'zh-Hant': '區分大小寫', es: 'Coincidir mayús./minús.', fr: 'Respecter la casse', de: 'Groß-/Kleinschreibung beachten' },
  'Match Case (Alt+C)': { ko: '대소문자 구분 (Alt+C)', ja: '大文字と小文字を区別 (Alt+C)', 'zh-Hans': '区分大小写 (Alt+C)', 'zh-Hant': '區分大小寫 (Alt+C)', es: 'Coincidir mayús./minús. (Alt+C)', fr: 'Respecter la casse (Alt+C)', de: 'Groß-/Kleinschreibung (Alt+C)' },
  'Match Whole Word': { ko: '단어 단위 일치', ja: '単語単位で検索', 'zh-Hans': '全字匹配', 'zh-Hant': '全字拼寫須相符', es: 'Solo palabras completas', fr: 'Mot entier', de: 'Nur ganzes Wort' },
  'Match Whole Word (Alt+W)': { ko: '단어 단위 일치 (Alt+W)', ja: '単語単位で検索 (Alt+W)', 'zh-Hans': '全字匹配 (Alt+W)', 'zh-Hant': '全字拼寫須相符 (Alt+W)', es: 'Solo palabras completas (Alt+W)', fr: 'Mot entier (Alt+W)', de: 'Nur ganzes Wort (Alt+W)' },
  'Use Regular Expression': { ko: '정규식 사용', ja: '正規表現を使用', 'zh-Hans': '使用正则表达式', 'zh-Hant': '使用正規表示式', es: 'Usar expresión regular', fr: 'Utiliser une expression régulière', de: 'Regulären Ausdruck verwenden' },
  'Use Regular Expression (Alt+R)': { ko: '정규식 사용 (Alt+R)', ja: '正規表現を使用 (Alt+R)', 'zh-Hans': '使用正则表达式 (Alt+R)', 'zh-Hant': '使用正規表示式 (Alt+R)', es: 'Usar expresión regular (Alt+R)', fr: 'Utiliser une expression régulière (Alt+R)', de: 'Regulären Ausdruck (Alt+R)' },
  'Preserve Case (Alt+P)': { ko: '대소문자 유지 (Alt+P)', ja: '大文字/小文字を保持 (Alt+P)', 'zh-Hans': '保留大小写 (Alt+P)', 'zh-Hant': '保留大小寫 (Alt+P)', es: 'Conservar mayús./minús. (Alt+P)', fr: 'Conserver la casse (Alt+P)', de: 'Groß-/Kleinschreibung beibehalten (Alt+P)' },
  'Find in Selection (Alt+L)': { ko: '선택 영역에서 찾기 (Alt+L)', ja: '選択範囲内を検索 (Alt+L)', 'zh-Hans': '在选区中查找 (Alt+L)', 'zh-Hant': '在選取範圍中尋找 (Alt+L)', es: 'Buscar en la selección (Alt+L)', fr: 'Rechercher dans la sélection (Alt+L)', de: 'In Auswahl suchen (Alt+L)' },
  'Previous Match (Shift+Enter)': { ko: '이전 일치 항목 (Shift+Enter)', ja: '前の一致 (Shift+Enter)', 'zh-Hans': '上一个匹配项 (Shift+Enter)', 'zh-Hant': '上一個符合項目 (Shift+Enter)', es: 'Coincidencia anterior (Shift+Enter)', fr: 'Occurrence précédente (Shift+Enter)', de: 'Vorherige Übereinstimmung (Umschalt+Enter)' },
  'Next Match (Enter)': { ko: '다음 일치 항목 (Enter)', ja: '次の一致 (Enter)', 'zh-Hans': '下一个匹配项 (Enter)', 'zh-Hant': '下一個符合項目 (Enter)', es: 'Siguiente coincidencia (Enter)', fr: 'Occurrence suivante (Enter)', de: 'Nächste Übereinstimmung (Enter)' },
  'Close (Esc)': { ko: '닫기 (Esc)', ja: '閉じる (Esc)', 'zh-Hans': '关闭 (Esc)', 'zh-Hant': '關閉 (Esc)', es: 'Cerrar (Esc)', fr: 'Fermer (Esc)', de: 'Schließen (Esc)' },
  'Type to search…': { ko: '검색어를 입력하세요…', ja: '入力して検索…', 'zh-Hans': '输入以搜索…', 'zh-Hant': '輸入以搜尋…', es: 'Escribe para buscar…', fr: 'Saisir pour rechercher…', de: 'Tippen zum Suchen…' },
  'Open a folder to search.': { ko: '검색하려면 폴더를 여세요.', ja: '検索するにはフォルダを開いてください。', 'zh-Hans': '打开文件夹以进行搜索。', 'zh-Hant': '開啟資料夾以進行搜尋。', es: 'Abre una carpeta para buscar.', fr: 'Ouvrez un dossier pour rechercher.', de: 'Öffnen Sie einen Ordner zum Suchen.' },
  'Searching…': { ko: '검색 중…', ja: '検索中…', 'zh-Hans': '正在搜索…', 'zh-Hant': '搜尋中…', es: 'Buscando…', fr: 'Recherche…', de: 'Suche läuft…' },
  'No results ({files} files searched)': { ko: '결과 없음 ({files}개 파일 검색)', ja: '結果なし（{files} ファイル検索）', 'zh-Hans': '无结果（已搜索 {files} 个文件）', 'zh-Hant': '沒有結果（已搜尋 {files} 個檔案）', es: 'Sin resultados ({files} archivos buscados)', fr: 'Aucun résultat ({files} fichiers parcourus)', de: 'Keine Ergebnisse ({files} Dateien durchsucht)' },
  '{matches} result(s) in {files} file(s)': { ko: '{files}개 파일에서 {matches}건 발견', ja: '{files} ファイル中 {matches} 件', 'zh-Hans': '{files} 个文件中有 {matches} 个结果', 'zh-Hant': '{files} 個檔案中有 {matches} 個結果', es: '{matches} resultado(s) en {files} archivo(s)', fr: '{matches} résultat(s) dans {files} fichier(s)', de: '{matches} Ergebnis(se) in {files} Datei(en)' },
  'Replaced {count} occurrence(s).': { ko: '{count}곳을 바꿨습니다.', ja: '{count} 件を置換しました。', 'zh-Hans': '已替换 {count} 处。', 'zh-Hant': '已取代 {count} 處。', es: 'Se reemplazaron {count} ocurrencia(s).', fr: '{count} occurrence(s) remplacée(s).', de: '{count} Vorkommen ersetzt.' },

  // --- Links & Bookmarks Panels ---
  'Graph View': { ko: '그래프 보기', ja: 'グラフ表示', 'zh-Hans': '关系图谱', 'zh-Hant': '關係圖譜', es: 'Vista de grafo', fr: 'Vue graphe', de: 'Graphansicht' },
  'Check Links': { ko: '링크 검사', ja: 'リンクチェック', 'zh-Hans': '检查链接', 'zh-Hant': '檢查連結', es: 'Comprobar enlaces', fr: 'Vérifier les liens', de: 'Links prüfen' },
  'Filter tags or links…': { ko: '태그 또는 링크 필터…', ja: 'タグまたはリンクを絞り込み…', 'zh-Hans': '筛选标签或链接…', 'zh-Hant': '篩選標籤或連結…', es: 'Filtrar etiquetas o enlaces…', fr: 'Filtrer étiquettes ou liens…', de: 'Tags oder Links filtern…' },
  'Open a folder to inspect backlinks and #tags.': { ko: '백링크와 #태그를 확인하려면 폴더를 여세요.', ja: 'バックリンクと #タグを確認するにはフォルダを開いてください。', 'zh-Hans': '打开文件夹以查看反向链接和 #标签。', 'zh-Hant': '開啟資料夾以檢視反向連結與 #標籤。', es: 'Abre una carpeta para ver enlaces inversos y #etiquetas.', fr: 'Ouvrez un dossier pour voir les rétroliens et #étiquettes.', de: 'Öffnen Sie einen Ordner, um Backlinks und #Tags zu prüfen.' },
  'Backlinks ({count})': { ko: '백링크 ({count})', ja: 'バックリンク ({count})', 'zh-Hans': '反向链接 ({count})', 'zh-Hant': '反向連結 ({count})', es: 'Enlaces inversos ({count})', fr: 'Rétroliens ({count})', de: 'Backlinks ({count})' },
  'Unlinked Mentions ({count})': { ko: '연결되지 않은 언급 ({count})', ja: '未リンクの言及 ({count})', 'zh-Hans': '未链接的提及 ({count})', 'zh-Hant': '未連結的提及 ({count})', es: 'Menciones sin enlace ({count})', fr: 'Mentions non liées ({count})', de: 'Nicht verknüpfte Erwähnungen ({count})' },
  'Workspace #tags ({count})': { ko: '워크스페이스 #태그 ({count})', ja: 'ワークスペース #タグ ({count})', 'zh-Hans': '工作区 #标签 ({count})', 'zh-Hant': '工作區 #標籤 ({count})', es: '#etiquetas del espacio ({count})', fr: '#étiquettes de l’espace ({count})', de: 'Arbeitsbereich-#Tags ({count})' },
  'Save or open a note to view incoming links.': { ko: '백링크를 보려면 문서를 저장하거나 여세요.', ja: 'バックリンクを見るには書類を保存または開いてください。', 'zh-Hans': '保存或打开文档以查看反向链接。', 'zh-Hant': '儲存或開啟文件以檢視反向連結。', es: 'Guarda o abre una nota para ver los enlaces entrantes.', fr: 'Enregistrez ou ouvrez une note pour voir les liens entrants.', de: 'Speichern oder öffnen Sie eine Notiz für eingehende Links.' },
  'No incoming links yet.': { ko: '아직 들어오는 링크가 없습니다.', ja: '被リンクはまだありません。', 'zh-Hans': '暂无反向链接。', 'zh-Hant': '尚無反向連結。', es: 'Aún no hay enlaces entrantes.', fr: 'Aucun lien entrant pour l’instant.', de: 'Noch keine eingehenden Links.' },
  'No matching #tags found.': { ko: '일치하는 #태그가 없습니다.', ja: '一致する #タグがありません。', 'zh-Hans': '未找到匹配的 #标签。', 'zh-Hant': '找不到符合的 #標籤。', es: 'No se encontraron #etiquetas coincidentes.', fr: 'Aucune #étiquette correspondante.', de: 'Keine passenden #Tags gefunden.' },
  'Bookmark / Tag': { ko: '북마크 / 태그 저장', ja: 'ブックマーク / タグ保存', 'zh-Hans': '保存书签 / 标签', 'zh-Hant': '儲存書籤 / 標籤', es: 'Guardar marcador / etiqueta', fr: 'Enregistrer signet / étiquette', de: 'Lesezeichen / Tag speichern' },
  'Next Read': { ko: '다음 읽을 곳', ja: '次に読む位置', 'zh-Hans': '下次阅读位置', 'zh-Hant': '下次閱讀位置', es: 'Próxima lectura', fr: 'Prochaine lecture', de: 'Nächste Lesestelle' },
  Revisit: { ko: '다시 보기', ja: '見返す', 'zh-Hans': '再看', 'zh-Hant': '再看', es: 'Revisar', fr: 'À revoir', de: 'Erneut lesen' },
  Important: { ko: '중요', ja: '重要', 'zh-Hans': '重要', 'zh-Hant': '重要', es: 'Importante', fr: 'Important', de: 'Wichtig' },
  'To Check': { ko: '확인 필요', ja: '要確認', 'zh-Hans': '待确认', 'zh-Hant': '待確認', es: 'Por verificar', fr: 'À vérifier', de: 'Prüfen' },
  'Note (optional)': { ko: '메모 (선택 사항)', ja: 'メモ（任意）', 'zh-Hans': '备注（可选）', 'zh-Hant': '備註（選填）', es: 'Nota (opcional)', fr: 'Note (facultatif)', de: 'Notiz (optional)' },
  'Preset tags (tap to save immediately)': { ko: '프리셋 태그 (탭하면 즉시 저장)', ja: 'プリセットタグ（タップで即保存）', 'zh-Hans': '预设标签（点按立即保存）', 'zh-Hant': '預設標籤（點按立即儲存）', es: 'Etiquetas predefinidas (toca para guardar)', fr: 'Étiquettes prédéfinies (toucher pour enregistrer)', de: 'Vorlagen-Tags (tippen zum sofortigen Speichern)' },
  'One per document': { ko: '문서당 1개', ja: '書類ごとに1件', 'zh-Hans': '每篇文档 1 个', 'zh-Hant': '每份文件 1 個', es: 'Uno por documento', fr: 'Un par document', de: 'Eines pro Dokument' },
  'Multiple locations': { ko: '여러 위치 저장', ja: '複数箇所を保存', 'zh-Hans': '可存多处', 'zh-Hant': '可存多處', es: 'Múltiples ubicaciones', fr: 'Plusieurs emplacements', de: 'Mehrere Stellen' },
  'Recent custom tags': { ko: '최근 커스텀 태그', ja: '最近のカスタムタグ', 'zh-Hans': '最近自定义标签', 'zh-Hant': '最近自訂標籤', es: 'Etiquetas personalizadas recientes', fr: 'Étiquettes personnalisées récentes', de: 'Zuletzt verwendete Tags' },
  'Custom tag & note': { ko: '직접 태그 입력 & 메모', ja: 'カスタムタグとメモ', 'zh-Hans': '自定义标签与备注', 'zh-Hant': '自訂標籤與備註', es: 'Etiqueta personalizada y nota', fr: 'Étiquette personnalisée et note', de: 'Eigenes Tag & Notiz' },
  'Custom tag (e.g. reference, ch2-summary)': { ko: '커스텀 태그 (예: 발표참고, 2장요약)', ja: 'カスタムタグ（例: 参考, 2章要約）', 'zh-Hans': '自定义标签（例：参考、第2章摘要）', 'zh-Hant': '自訂標籤（例：參考、第2章摘要）', es: 'Etiqueta personalizada (ej. referencia, cap2)', fr: 'Étiquette perso (ex. référence, chap2)', de: 'Eigenes Tag (z. B. Quelle, Kap2)' },
  'Mark Read Here': { ko: '여기까지 읽음', ja: 'ここまで読んだ', 'zh-Hans': '读到这里', 'zh-Hant': '讀到這裡', es: 'Leído hasta aquí', fr: 'Lu jusqu’ici', de: 'Bis hier gelesen' },
  '+ Add Tag': { ko: '+ 태그 추가', ja: '+ タグ追加', 'zh-Hans': '+ 添加标签', 'zh-Hant': '+ 新增標籤', es: '+ Etiqueta', fr: '+ Étiquette', de: '+ Tag' },
  'Current Document': { ko: '현재 문서', ja: '現在の書類', 'zh-Hans': '当前文档', 'zh-Hant': '目前文件', es: 'Documento actual', fr: 'Document actuel', de: 'Aktuelles Dokument' },
  'All Folders': { ko: '전체 폴더', ja: '全フォルダ', 'zh-Hans': '全部文件夹', 'zh-Hant': '所有資料夾', es: 'Todas las carpetas', fr: 'Tous les dossiers', de: 'Alle Ordner' },
  All: { ko: '전체', ja: 'すべて', 'zh-Hans': '全部', 'zh-Hant': '全部', es: 'Todo', fr: 'Tout', de: 'Alle' },
  'Search tags, notes, files…': { ko: '태그, 메모, 파일 검색…', ja: 'タグ・メモ・ファイルを検索…', 'zh-Hans': '搜索标签、备注、文件…', 'zh-Hant': '搜尋標籤、備註、檔案…', es: 'Buscar etiquetas, notas, archivos…', fr: 'Rechercher étiquettes, notes, fichiers…', de: 'Tags, Notizen, Dateien suchen…' },
  'Remove bookmark': { ko: '북마크 제거', ja: 'ブックマークを削除', 'zh-Hans': '移除书签', 'zh-Hant': '移除書籤', es: 'Eliminar marcador', fr: 'Supprimer le signet', de: 'Lesezeichen entfernen' },
  'Open a document to view its bookmarks.': { ko: '문서를 열면 해당 문서의 북마크가 표시됩니다.', ja: '書類を開くとその書類のブックマークが表示されます。', 'zh-Hans': '打开文档即可查看该文档的书签。', 'zh-Hant': '開啟文件即可檢視該文件的書籤。', es: 'Abre un documento para ver sus marcadores.', fr: 'Ouvrez un document pour voir ses signets.', de: 'Öffnen Sie ein Dokument für dessen Lesezeichen.' },
  'No bookmarks saved yet. Use the toolbar button or selection menu to add one.': {
    ko: '저장된 북마크가 없습니다. Preview 텍스트 선택 메뉴나 상단 버튼으로 위치를 저장하세요.',
    ja: 'ブックマークはまだありません。上部ボタンや選択メニューから保存できます。',
    'zh-Hans': '暂无书签。可通过工具栏按钮或选区菜单添加位置。',
    'zh-Hant': '尚無書籤。可透過工具列按鈕或選取選單新增位置。',
    es: 'Aún no hay marcadores guardados. Usa el botón de la barra o el menú contextual.',
    fr: 'Aucun signet enregistré. Utilisez la barre d’outils ou le menu contextuel.',
    de: 'Noch keine Lesezeichen gespeichert. Über die Symbolleiste oder das Kontextmenü hinzufügen.',
  },
  'Save or open a document first.': { ko: '먼저 문서를 저장하거나 열어 주세요.', ja: '先に書類を保存または開いてください。', 'zh-Hans': '请先保存或打开文档。', 'zh-Hant': '請先儲存或開啟文件。', es: 'Guarda o abre un documento primero.', fr: 'Enregistrez ou ouvrez d’abord un document.', de: 'Bitte speichern oder öffnen Sie zuerst ein Dokument.' },
  'No saved Next Read position.': { ko: '저장된 ‘다음 읽을 곳’이 없습니다.', ja: '保存された「次に読む位置」がありません。', 'zh-Hans': '未保存“下次阅读位置”。', 'zh-Hant': '未儲存「下次閱讀位置」。', es: 'No hay posición de próxima lectura guardada.', fr: 'Aucune position de lecture enregistrée.', de: 'Keine gespeicherte nächste Lesestelle.' },
  'Open a folder first to edit .supermark/bookmark.json.': { ko: '폴더를 먼저 열면 .supermark/bookmark.json을 편집할 수 있습니다.', ja: '.supermark/bookmark.json を編集するには先にフォルダを開いてください。', 'zh-Hans': '请先打开文件夹以编辑 .supermark/bookmark.json。', 'zh-Hant': '請先開啟資料夾以編輯 .supermark/bookmark.json。', es: 'Abre primero una carpeta para editar .supermark/bookmark.json.', fr: 'Ouvrez d’abord un dossier pour modifier .supermark/bookmark.json.', de: 'Öffnen Sie zuerst einen Ordner, um .supermark/bookmark.json zu bearbeiten.' },
  'Saved Next Read (L{line})': { ko: '📍 다음 읽을 곳 저장 (L{line})', ja: '📍 次に読む位置を保存 (L{line})', 'zh-Hans': '📍 已保存下次阅读位置 (L{line})', 'zh-Hant': '📍 已儲存下次閱讀位置 (L{line})', es: '📍 Próxima lectura guardada (L{line})', fr: '📍 Prochaine lecture enregistrée (L{line})', de: '📍 Nächste Lesestelle gespeichert (L{line})' },
  'Saved {label} (L{line})': { ko: '{label} 저장 (L{line})', ja: '{label} を保存 (L{line})', 'zh-Hans': '已保存 {label} (L{line})', 'zh-Hant': '已儲存 {label} (L{line})', es: '{label} guardado (L{line})', fr: '{label} enregistré (L{line})', de: '{label} gespeichert (L{line})' },
  'File not found: {name}': { ko: '파일을 찾을 수 없습니다: {name}', ja: 'ファイルが見つかりません: {name}', 'zh-Hans': '未找到文件: {name}', 'zh-Hant': '找不到檔案: {name}', es: 'Archivo no encontrado: {name}', fr: 'Fichier introuvable : {name}', de: 'Datei nicht gefunden: {name}' },

  // --- Editor Context Menu ---
  Cut: { ko: '오려두기', ja: 'カット', 'zh-Hans': '剪切', 'zh-Hant': '剪下', es: 'Cortar', fr: 'Couper', de: 'Ausschneiden' },
  Copy: { ko: '복사', ja: 'コピー', 'zh-Hans': '拷贝', 'zh-Hant': '拷貝', es: 'Copiar', fr: 'Copier', de: 'Kopieren' },
  Paste: { ko: '붙여넣기', ja: 'ペースト', 'zh-Hans': '粘贴', 'zh-Hant': '貼上', es: 'Pegar', fr: 'Coller', de: 'Einsetzen' },
  'Select All': { ko: '전체 선택', ja: 'すべて選択', 'zh-Hans': '全选', 'zh-Hant': '全選', es: 'Seleccionar todo', fr: 'Tout sélectionner', de: 'Alle auswählen' },
  Bold: { ko: '굵게', ja: '太字', 'zh-Hans': '粗体', 'zh-Hant': '粗體', es: 'Negrita', fr: 'Gras', de: 'Fett' },
  Italic: { ko: '기울임', ja: '斜体', 'zh-Hans': '斜体', 'zh-Hant': '斜體', es: 'Cursiva', fr: 'Italique', de: 'Kursiv' },
  Strikethrough: { ko: '취소선', ja: '取り消し線', 'zh-Hans': '删除线', 'zh-Hant': '刪除線', es: 'Tachado', fr: 'Barré', de: 'Durchgestrichen' },
  Highlight: { ko: '형광펜', ja: 'ハイライト', 'zh-Hans': '高亮', 'zh-Hant': '螢光筆', es: 'Resaltar', fr: 'Surligner', de: 'Hervorheben' },
  Code: { ko: '코드', ja: 'コード', 'zh-Hans': '代码', 'zh-Hant': '程式碼', es: 'Código', fr: 'Code', de: 'Code' },
  Link: { ko: '링크', ja: 'リンク', 'zh-Hans': '链接', 'zh-Hant': '連結', es: 'Enlace', fr: 'Lien', de: 'Link' },
  Heading: { ko: '제목', ja: '見出し', 'zh-Hans': '标题', 'zh-Hant': '標題', es: 'Título', fr: 'Titre', de: 'Überschrift' },
  'Bullet List': { ko: '글머리 기호', ja: '箇条書き', 'zh-Hans': '无序列表', 'zh-Hant': '項目符號', es: 'Lista con viñetas', fr: 'Liste à puces', de: 'Aufzählung' },
  'Task List': { ko: '할 일 목록', ja: 'タスクリスト', 'zh-Hans': '任务列表', 'zh-Hant': '待辦清單', es: 'Lista de tareas', fr: 'Liste de tâches', de: 'Aufgabenliste' },
  Quote: { ko: '인용', ja: '引用', 'zh-Hans': '引用', 'zh-Hant': '引言', es: 'Cita', fr: 'Citation', de: 'Zitat' },
  'Bookmark / Tag…': { ko: '북마크 / 태그…', ja: 'ブックマーク / タグ…', 'zh-Hans': '书签 / 标签…', 'zh-Hant': '書籤 / 標籤…', es: 'Marcador / Etiqueta…', fr: 'Signet / Étiquette…', de: 'Lesezeichen / Tag…' },

  // --- Settings Modal (All 5 Tabs) ---
  'Manage Parsers…': { ko: '파서 관리…', ja: 'パーサー管理…', 'zh-Hans': '管理解析器…', 'zh-Hant': '管理解析器…', es: 'Gestionar analizadores…', fr: 'Gérer les parseurs…', de: 'Parser verwalten…' },
  'Open settings.json': { ko: 'settings.json 열기', ja: 'settings.json を開く', 'zh-Hans': '打开 settings.json', 'zh-Hant': '開啟 settings.json', es: 'Abrir settings.json', fr: 'Ouvrir settings.json', de: 'settings.json öffnen' },
  'Reset to Defaults': { ko: '기본값으로 복원', ja: 'デフォルトに戻す', 'zh-Hans': '恢复默认设置', 'zh-Hant': '重設為預設值', es: 'Restablecer valores predeterminados', fr: 'Rétablir les valeurs par défaut', de: 'Auf Standard zurücksetzen' },
  Diagrams: { ko: '다이어그램', ja: 'ダイアグラム', 'zh-Hans': '图表', 'zh-Hant': '圖表', es: 'Diagramas', fr: 'Diagrammes', de: 'Diagramme' },
  'Diagram Rendering': { ko: '다이어그램 렌더링', ja: 'ダイアグラム描画', 'zh-Hans': '图表渲染', 'zh-Hant': '圖表算繪', es: 'Renderizado de diagramas', fr: 'Rendu des diagrammes', de: 'Diagramm-Rendering' },
  'Diagram Server': { ko: '다이어그램 서버', ja: 'ダイアグラムサーバー', 'zh-Hans': '图表服务器', 'zh-Hant': '圖表伺服器', es: 'Servidor de diagramas', fr: 'Serveur de diagrammes', de: 'Diagramm-Server' },
  'External Applications': { ko: '외부 애플리케이션', ja: '外部アプリケーション', 'zh-Hans': '外部应用', 'zh-Hant': '外部應用程式', es: 'Aplicaciones externas', fr: 'Applications externes', de: 'Externe Programme' },
  Font: { ko: '글꼴', ja: 'フォント', 'zh-Hans': '字体', 'zh-Hant': '字型', es: 'Fuente', fr: 'Police', de: 'Schriftart' },
  'Font Family': { ko: '글꼴 모음', ja: 'フォントファミリー', 'zh-Hans': '字体家族', 'zh-Hant': '字型家族', es: 'Familia de fuente', fr: 'Famille de police', de: 'Schriftfamilie' },
  'Font Size': { ko: '글꼴 크기', ja: 'フォントサイズ', 'zh-Hans': '字号', 'zh-Hant': '字型大小', es: 'Tamaño de fuente', fr: 'Taille de police', de: 'Schriftgröße' },
  Theme: { ko: '테마', ja: 'テーマ', 'zh-Hans': '主题', 'zh-Hant': '主題', es: 'Tema', fr: 'Thème', de: 'Theme' },
  'Get More Themes...': { ko: '더 많은 테마 받기…', ja: '他のテーマを入手…', 'zh-Hans': '获取更多主题…', 'zh-Hant': '取得更多主題…', es: 'Obtener más temas…', fr: 'Obtenir plus de thèmes…', de: 'Weitere Themes…' },
  'Create Sample Theme...': { ko: '샘플 테마 만들기…', ja: 'サンプルテーマを作成…', 'zh-Hans': '创建示例主题…', 'zh-Hant': '建立範例主題…', es: 'Crear tema de ejemplo…', fr: 'Créer un thème d’exemple…', de: 'Beispiel-Theme erstellen…' },
  Display: { ko: '표시', ja: '表示', 'zh-Hans': '显示', 'zh-Hant': '顯示', es: 'Pantalla', fr: 'Affichage', de: 'Anzeige' },
  'Line Numbers': { ko: '줄 번호', ja: '行番号', 'zh-Hans': '行号', 'zh-Hant': '行號', es: 'Números de línea', fr: 'Numéros de ligne', de: 'Zeilennummern' },
  'Active Line Indicator': { ko: '현재 줄 강조', ja: '現在行の強調表示', 'zh-Hans': '当前行高亮', 'zh-Hant': '目前行醒目提示', es: 'Indicador de línea activa', fr: 'Indicateur de ligne active', de: 'Aktive Zeile hervorheben' },
  'Invisible Characters': { ko: '공백/제어 문자 표시', ja: '不可視文字', 'zh-Hans': '不可见字符', 'zh-Hant': '不可見字元', es: 'Caracteres invisibles', fr: 'Caractères invisibles', de: 'Unsichtbare Zeichen' },
  'Edit Behavior': { ko: '편집 동작', ja: '編集動作', 'zh-Hans': '编辑行为', 'zh-Hant': '編輯行為', es: 'Comportamiento de edición', fr: 'Comportement d’édition', de: 'Bearbeitungsverhalten' },
  'Line Wrapping': { ko: '자동 줄바꿈', ja: '行の折り返し', 'zh-Hans': '自动换行', 'zh-Hant': '自動換行', es: 'Ajuste de línea', fr: 'Retour à la ligne', de: 'Zeilenumbruch' },
  'Typewriter Mode': { ko: '타자기 모드', ja: 'タイプライターモード', 'zh-Hans': '打字机模式', 'zh-Hant': '打字機模式', es: 'Modo máquina de escribir', fr: 'Mode machine à écrire', de: 'Schreibmaschinenmodus' },
  'Focus Mode': { ko: '집중 모드', ja: 'フォーカスモード', 'zh-Hans': '专注模式', 'zh-Hant': '專注模式', es: 'Modo concentración', fr: 'Mode concentration', de: 'Fokusmodus' },
  'Focus Mode Scope': { ko: '집중 모드 범위', ja: 'フォーカス範囲', 'zh-Hans': '专注模式范围', 'zh-Hant': '專注模式範圍', es: 'Alcance del modo concentración', fr: 'Portée du mode concentration', de: 'Fokusbereich' },
  Line: { ko: '줄', ja: '行', 'zh-Hans': '行', 'zh-Hant': '行', es: 'Línea', fr: 'Ligne', de: 'Zeile' },
  Sentence: { ko: '문장', ja: '文', 'zh-Hans': '句子', 'zh-Hant': '句子', es: 'Oración', fr: 'Phrase', de: 'Satz' },
  Paragraph: { ko: '문단', ja: '段落', 'zh-Hans': '段落', 'zh-Hant': '段落', es: 'Párrafo', fr: 'Paragraphe', de: 'Absatz' },
  'Live Preview in Editor (Hybrid View)': { ko: '에디터 실시간 미리보기 (하이브리드 뷰)', ja: 'エディター内ライブプレビュー', 'zh-Hans': '编辑器内实时预览（混合视图）', 'zh-Hant': '編輯器內即時預覽（混合檢視）', es: 'Vista previa en vivo en el editor', fr: 'Aperçu en direct dans l’éditeur', de: 'Live-Vorschau im Editor (Hybridansicht)' },
  Tables: { ko: '표', ja: '表', 'zh-Hans': '表格', 'zh-Hant': '表格', es: 'Tablas', fr: 'Tableaux', de: 'Tabellen' },
  Images: { ko: '이미지', ja: '画像', 'zh-Hans': '图片', 'zh-Hant': '圖片', es: 'Imágenes', fr: 'Images', de: 'Bilder' },
  'Diagrams (Mermaid / PlantUML / D2 / Dot)': { ko: '다이어그램 (Mermaid / PlantUML / D2 / Dot)', ja: 'ダイアグラム (Mermaid / PlantUML / D2 / Dot)', 'zh-Hans': '图表 (Mermaid / PlantUML / D2 / Dot)', 'zh-Hant': '圖表 (Mermaid / PlantUML / D2 / Dot)', es: 'Diagramas (Mermaid / PlantUML / D2 / Dot)', fr: 'Diagrammes (Mermaid / PlantUML / D2 / Dot)', de: 'Diagramme (Mermaid / PlantUML / D2 / Dot)' },
  'Math (LaTeX)': { ko: '수식 (LaTeX)', ja: '数式 (LaTeX)', 'zh-Hans': '公式 (LaTeX)', 'zh-Hant': '數學式 (LaTeX)', es: 'Matemáticas (LaTeX)', fr: 'Maths (LaTeX)', de: 'Mathematik (LaTeX)' },
  'Note Embeds (![[note]])': { ko: '문서 삽입 (![[note]])', ja: 'ノート埋め込み (![[note]])', 'zh-Hans': '文档嵌入 (![[note]])', 'zh-Hant': '文件嵌入 (![[note]])', es: 'Notas incrustadas (![[note]])', fr: 'Notes intégrées (![[note]])', de: 'Notizeinbettungen (![[note]])' },
  'Callouts, Blockquotes & Rules': { ko: '콜아웃, 인용구 및 구분선', ja: 'コールアウト・引用・区切り線', 'zh-Hans': '标注、引用与分隔线', 'zh-Hant': '標註、引言與分隔線', es: 'Avisos, citas y líneas', fr: 'Encadrés, citations et filets', de: 'Hinweise, Zitate & Trennlinien' },
  'Task Checkboxes': { ko: '할 일 체크박스', ja: 'タスクチェックボックス', 'zh-Hans': '任务复选框', 'zh-Hant': '待辦核取方塊', es: 'Casillas de tarea', fr: 'Cases à cocher', de: 'Aufgaben-Kontrollkästchen' },
  'Hide Inactive Markdown Syntax': { ko: '비활성 마크다운 기호 숨기기', ja: '非アクティブな Markdown 記号を隠す', 'zh-Hans': '隐藏非活动 Markdown 语法', 'zh-Hant': '隱藏非作用中 Markdown 語法', es: 'Ocultar sintaxis Markdown inactiva', fr: 'Masquer la syntaxe Markdown inactive', de: 'Inaktive Markdown-Syntax ausblenden' },
  'Line Height': { ko: '줄 간격', ja: '行の高さ', 'zh-Hans': '行高', 'zh-Hant': '行高', es: 'Interlineado', fr: 'Hauteur de ligne', de: 'Zeilenhöhe' },
  Indentation: { ko: '들여쓰기', ja: 'インデント', 'zh-Hans': '缩进', 'zh-Hant': '縮排', es: 'Sangría', fr: 'Indentation', de: 'Einrückung' },
  'Tab Key Behavior': { ko: 'Tab 키 동작', ja: 'Tab キーの動作', 'zh-Hans': 'Tab 键行为', 'zh-Hant': 'Tab 鍵行為', es: 'Comportamiento de Tab', fr: 'Comportement de Tab', de: 'Tab-Taste' },
  'Indent Unit': { ko: '들여쓰기 단위', ja: 'インデント単位', 'zh-Hans': '缩进单位', 'zh-Hant': '縮排單位', es: 'Unidad de sangría', fr: 'Unité d’indentation', de: 'Einrückungseinheit' },
  'Format Files': { ko: '파일 서식', ja: 'ファイル整形', 'zh-Hans': '格式化文件', 'zh-Hant': '格式化檔案', es: 'Formato de archivos', fr: 'Formatage des fichiers', de: 'Dateien formatieren' },
  'Insert Final Newline': { ko: '문서 끝 빈 줄 추가', ja: '末尾に改行を挿入', 'zh-Hans': '插入末尾空行', 'zh-Hant': '插入檔尾換行', es: 'Insertar nueva línea final', fr: 'Insérer une ligne finale', de: 'Abschließenden Zeilenumbruch einfügen' },
  'Trim Trailing Whitespace': { ko: '줄 끝 공백 제거', ja: '行末の空白を削除', 'zh-Hans': '移除行尾空格', 'zh-Hant': '移除行尾空白', es: 'Eliminar espacios finales', fr: 'Supprimer les espaces de fin de ligne', de: 'Nachgestellte Leerzeichen entfernen' },
  'Words & Characters': { ko: '단어 및 문자', ja: '単語と文字', 'zh-Hans': '词语与字符', 'zh-Hant': '字詞與字元', es: 'Palabras y caracteres', fr: 'Mots et caractères', de: 'Wörter & Zeichen' },
  'Suggest While Typing': { ko: '입력 중 자동 완성 제안', ja: '入力中に候補を表示', 'zh-Hans': '键入时显示建议', 'zh-Hant': '輸入時顯示建議', es: 'Sugerir al escribir', fr: 'Suggérer lors de la saisie', de: 'Beim Tippen vorschlagen' },
  'Auto Character Pairs': { ko: '괄호/따옴표 자동 닫기', ja: '括弧などを自動補完', 'zh-Hans': '自动补全括号', 'zh-Hant': '自動補齊括號', es: 'Emparejar caracteres automáticamente', fr: 'Fermer automatiquement les paires', de: 'Zeichenpaare automatisch schließen' },
  'Smart Quotes': { ko: '스마트 따옴표', ja: 'スマート引用符', 'zh-Hans': '智能引号', 'zh-Hant': '智慧型引號', es: 'Comillas tipográficas', fr: 'Guillemets courbes', de: 'Intelligente Anführungszeichen' },
  'Selection Floating Toolbar': { ko: '선택 영역 플로팅 도구 모음', ja: '選択時のフローティングツールバー', 'zh-Hans': '选区浮动工具栏', 'zh-Hant': '選取區浮動工具列', es: 'Barra flotante de selección', fr: 'Barre flottante de sélection', de: 'Schwebende Auswahl-Symbolleiste' },
  'Image Paste': { ko: '이미지 붙여넣기', ja: '画像ペースト', 'zh-Hans': '粘贴图片', 'zh-Hant': '貼上圖片', es: 'Pegado de imágenes', fr: 'Collage d’images', de: 'Bilder einfügen' },
  'Image Folder': { ko: '이미지 저장 폴더', ja: '画像フォルダ', 'zh-Hans': '图片文件夹', 'zh-Hant': '圖片資料夾', es: 'Carpeta de imágenes', fr: 'Dossier des images', de: 'Bilderordner' },
  'Text Replacements & Shortcuts': { ko: '텍스트 대치 및 단축어', ja: 'テキスト置換とショートカット', 'zh-Hans': '文本替换与快捷键', 'zh-Hant': '文字取代與快捷鍵', es: 'Reemplazos de texto y atajos', fr: 'Remplacements de texte et raccourcis', de: 'Textersetzungen & Kurzbefehle' },
  'Enable Text Replacements & Shortcuts': { ko: '텍스트 대치 및 단축어 사용', ja: 'テキスト置換とショートカットを有効化', 'zh-Hans': '启用文本替换与快捷键', 'zh-Hant': '啟用文字取代與快捷鍵', es: 'Activar reemplazos de texto y atajos', fr: 'Activer les remplacements de texte', de: 'Textersetzungen aktivieren' },
  'Keyboard Shortcuts': { ko: '단축키', ja: 'キーボードショートカット', 'zh-Hans': '键盘快捷键', 'zh-Hant': '鍵盤快捷鍵', es: 'Atajos de teclado', fr: 'Raccourcis clavier', de: 'Tastaturkurzbefehle' },
  'Filter commands': { ko: '명령 필터', ja: 'コマンドを絞り込み', 'zh-Hans': '筛选命令', 'zh-Hant': '篩選命令', es: 'Filtrar comandos', fr: 'Filtrer les commandes', de: 'Befehle filtern' },
  'Reduce Transparency': { ko: '투명도 줄이기', ja: '透明度を下げる', 'zh-Hans': '降低透明度', 'zh-Hant': '減少透明度', es: 'Reducir transparencia', fr: 'Réduire la transparence', de: 'Transparenz reduzieren' },
  'Interface Typography': { ko: '인터페이스 글꼴', ja: 'インターフェースフォント', 'zh-Hans': '界面字体', 'zh-Hant': '介面字型', es: 'Tipografía de la interfaz', fr: 'Typographie de l’interface', de: 'Oberflächenschrift' },
  'UI Font': { ko: 'UI 글꼴', ja: 'UI フォント', 'zh-Hans': '界面字体', 'zh-Hant': 'UI 字型', es: 'Fuente de interfaz', fr: 'Police de l’interface', de: 'UI-Schriftart' },
  'UI Font Size (px)': { ko: 'UI 글꼴 크기 (px)', ja: 'UI フォントサイズ (px)', 'zh-Hans': '界面字号 (px)', 'zh-Hant': 'UI 字型大小 (px)', es: 'Tamaño de fuente UI (px)', fr: 'Taille de police UI (px)', de: 'UI-Schriftgröße (px)' },
  'Folder Tree & Sidebar Typography': { ko: '폴더 트리 및 사이드바 글꼴', ja: 'フォルダツリーとサイドバーフォント', 'zh-Hans': '文件树与侧边栏字体', 'zh-Hant': '資料夾樹與側邊欄字型', es: 'Tipografía del árbol y barra lateral', fr: 'Typographie de l’arborescence', de: 'Ordnerbaum- & Seitenleistenschrift' },
  'Folder Tree Font': { ko: '폴더 트리 글꼴', ja: 'フォルダツリーフォント', 'zh-Hans': '文件树字体', 'zh-Hant': '資料夾樹字型', es: 'Fuente del árbol de carpetas', fr: 'Police de l’arborescence', de: 'Ordnerbaum-Schriftart' },
  'Folder Tree Font Size (px)': { ko: '폴더 트리 글꼴 크기 (px)', ja: 'フォルダツリーサイズ (px)', 'zh-Hans': '文件树字号 (px)', 'zh-Hant': '資料夾樹字型大小 (px)', es: 'Tamaño del árbol (px)', fr: 'Taille de l’arborescence (px)', de: 'Ordnerbaum-Schriftgröße (px)' },
  'SuperMark Format': { ko: 'SuperMark 서식', ja: 'SuperMark 形式', 'zh-Hans': 'SuperMark 格式', 'zh-Hant': 'SuperMark 格式', es: 'Formato SuperMark', fr: 'Format SuperMark', de: 'SuperMark-Format' },
  'SuperMark Caption Guidelines': { ko: 'SuperMark 캡션 가이드라인', ja: 'SuperMark キャプションガイドライン', 'zh-Hans': 'SuperMark 题注规范', 'zh-Hant': 'SuperMark 圖表標題規範', es: 'Pautas de títulos SuperMark', fr: 'Conventions de légendes SuperMark', de: 'SuperMark-Beschriftungsrichtlinien' },
  'Execute Code Chunks': { ko: '코드 청크 실행 허용', ja: 'コードチャンクを実行', 'zh-Hans': '执行代码块', 'zh-Hant': '執行程式碼區塊', es: 'Ejecutar bloques de código', fr: 'Exécuter les blocs de code', de: 'Code-Blöcke ausführen' },
  'Code Execution Timeout (s)': { ko: '코드 실행 제한 시간 (초)', ja: 'コード実行タイムアウト (秒)', 'zh-Hans': '代码执行超时 (秒)', 'zh-Hant': '程式碼執行逾時 (秒)', es: 'Tiempo límite de ejecución (s)', fr: 'Délai d’exécution (s)', de: 'Ausführungszeitlimit (s)' },
  'Customize Preview For': { ko: '미리보기 사용자화 대상', ja: 'プレビュー設定対象', 'zh-Hans': '自定义预览主题', 'zh-Hant': '自訂預覽主題', es: 'Personalizar vista previa para', fr: 'Personnaliser l’aperçu pour', de: 'Vorschau anpassen für' },
  Typography: { ko: '타이포그래피', ja: 'タイポグラフィ', 'zh-Hans': '排版', 'zh-Hant': '排版', es: 'Tipografía', fr: 'Typographie', de: 'Typografie' },
  Size: { ko: '크기', ja: 'サイズ', 'zh-Hans': '大小', 'zh-Hant': '大小', es: 'Tamaño', fr: 'Taille', de: 'Größe' },
  Weight: { ko: '굵기', ja: '太さ', 'zh-Hans': '字重', 'zh-Hant': '粗細', es: 'Peso', fr: 'Graisse', de: 'Stärke' },
  Color: { ko: '색상', ja: '色', 'zh-Hans': '颜色', 'zh-Hant': '顏色', es: 'Color', fr: 'Couleur', de: 'Farbe' },
  'Reset This Theme': { ko: '이 테마 초기화', ja: 'このテーマをリセット', 'zh-Hans': '重置此主题', 'zh-Hant': '重設此主題', es: 'Restablecer este tema', fr: 'Réinitialiser ce thème', de: 'Dieses Theme zurücksetzen' },
  Default: { ko: '기본값', ja: 'デフォルト', 'zh-Hans': '默认', 'zh-Hant': '預設', es: 'Predeterminado', fr: 'Par défaut', de: 'Standard' },
  Auto: { ko: '자동', ja: '自動', 'zh-Hans': '自动', 'zh-Hant': '自動', es: 'Auto', fr: 'Auto', de: 'Auto' },

  // --- About & Licenses Modals ---
  'About SuperMark-Edit': { ko: 'SuperMark-Edit 정보', ja: 'SuperMark-Edit について', 'zh-Hans': '关于 SuperMark-Edit', 'zh-Hant': '關於 SuperMark-Edit', es: 'Acerca de SuperMark-Edit', fr: 'À propos de SuperMark-Edit', de: 'Über SuperMark-Edit' },
  'Created by': { ko: '제작', ja: '制作', 'zh-Hans': '开发者', 'zh-Hant': '開發者', es: 'Creado por', fr: 'Créé par', de: 'Erstellt von' },
  'Licenses...': { ko: '라이선스…', ja: 'ライセンス…', 'zh-Hans': '许可证…', 'zh-Hant': '授權條款…', es: 'Licencias…', fr: 'Licences…', de: 'Lizenzen…' },
  'Open Source Licenses': { ko: '오픈소스 라이선스', ja: 'オープンソースライセンス', 'zh-Hans': '开源许可证', 'zh-Hant': '開放原始碼授權', es: 'Licencias de código abierto', fr: 'Licences open source', de: 'Open-Source-Lizenzen' },
  OK: { ko: '확인', ja: 'OK', 'zh-Hans': '确定', 'zh-Hant': '確定', es: 'Aceptar', fr: 'OK', de: 'OK' },

  // --- Command Palette Categories ---
  File: { ko: '파일', ja: 'ファイル', 'zh-Hans': '文件', 'zh-Hant': '檔案', es: 'Archivo', fr: 'Fichier', de: 'Ablage' },
  View: { ko: '보기', ja: '表示', 'zh-Hans': '显示', 'zh-Hant': '顯示方式', es: 'Ver', fr: 'Affichage', de: 'Darstellung' },
  Format: { ko: '서식', ja: '書式', 'zh-Hans': '格式', 'zh-Hant': '格式', es: 'Formato', fr: 'Format', de: 'Format' },
  Go: { ko: '이동', ja: '移動', 'zh-Hans': '前往', 'zh-Hant': '前往', es: 'Ir', fr: 'Aller', de: 'Gehe zu' },
  App: { ko: '앱', ja: 'アプリ', 'zh-Hans': '应用', 'zh-Hant': '應用程式', es: 'App', fr: 'App', de: 'App' },
  Help: { ko: '도움말', ja: 'ヘルプ', 'zh-Hans': '帮助', 'zh-Hant': '輔助說明', es: 'Ayuda', fr: 'Aide', de: 'Hilfe' },

  // --- Settings Select Option Labels ---
  Tight: { ko: '좁게', ja: '狭い', 'zh-Hans': '紧凑', 'zh-Hant': '緊密', es: 'Estrecho', fr: 'Serré', de: 'Eng' },
  Normal: { ko: '보통', ja: '標準', 'zh-Hans': '正常', 'zh-Hant': '標準', es: 'Normal', fr: 'Normal', de: 'Normal' },
  Relaxed: { ko: '넓게', ja: '広い', 'zh-Hans': '宽松', 'zh-Hant': '寬鬆', es: 'Amplio', fr: 'Aéré', de: 'Großzügig' },
  'Insert Tab': { ko: '탭 문자 삽입', ja: 'タブを挿入', 'zh-Hans': '插入制表符', 'zh-Hant': '插入定位字元', es: 'Insertar tabulación', fr: 'Insérer une tabulation', de: 'Tabulator einfügen' },
  'Insert 2 Spaces': { ko: '공백 2칸 삽입', ja: 'スペース2つを挿入', 'zh-Hans': '插入 2 个空格', 'zh-Hant': '插入 2 個空格', es: 'Insertar 2 espacios', fr: 'Insérer 2 espaces', de: '2 Leerzeichen einfügen' },
  'Insert 4 Spaces': { ko: '공백 4칸 삽입', ja: 'スペース4つを挿入', 'zh-Hans': '插入 4 个空格', 'zh-Hant': '插入 4 個空格', es: 'Insertar 4 espacios', fr: 'Insérer 4 espaces', de: '4 Leerzeichen einfügen' },
  'Indent More': { ko: '들여쓰기 늘리기', ja: 'インデントを増やす', 'zh-Hans': '增加缩进', 'zh-Hant': '增加縮排', es: 'Aumentar sangría', fr: 'Augmenter le retrait', de: 'Einzug vergrößern' },
  '2 Spaces': { ko: '공백 2칸', ja: 'スペース2つ', 'zh-Hans': '2 个空格', 'zh-Hant': '2 個空格', es: '2 espacios', fr: '2 espaces', de: '2 Leerzeichen' },
  '4 Spaces': { ko: '공백 4칸', ja: 'スペース4つ', 'zh-Hans': '4 个空格', 'zh-Hant': '4 個空格', es: '4 espacios', fr: '4 espaces', de: '4 Leerzeichen' },
  '1 Tab': { ko: '탭 1개', ja: 'タブ1つ', 'zh-Hans': '1 个制表符', 'zh-Hant': '1 個定位字元', es: '1 tabulación', fr: '1 tabulation', de: '1 Tabulator' },
  '2 Tabs': { ko: '탭 2개', ja: 'タブ2つ', 'zh-Hans': '2 个制表符', 'zh-Hant': '2 個定位字元', es: '2 tabulaciones', fr: '2 tabulations', de: '2 Tabulatoren' },
  'Local tools, then server': { ko: '로컬 도구 우선, 이후 서버', ja: 'ローカル優先、次にサーバー', 'zh-Hans': '优先本地工具，其次服务器', 'zh-Hant': '優先本機工具，其次伺服器', es: 'Herramientas locales, luego servidor', fr: 'Outils locaux, puis serveur', de: 'Lokale Tools, dann Server' },
  'Local tools only': { ko: '로컬 도구만 사용', ja: 'ローカルツールのみ', 'zh-Hans': '仅本地工具', 'zh-Hant': '僅本機工具', es: 'Solo herramientas locales', fr: 'Outils locaux uniquement', de: 'Nur lokale Tools' },
  'Diagram server only': { ko: '다이어그램 서버만 사용', ja: 'ダイアグラムサーバーのみ', 'zh-Hans': '仅图表服务器', 'zh-Hant': '僅圖表伺服器', es: 'Solo servidor de diagramas', fr: 'Serveur de diagrammes uniquement', de: 'Nur Diagramm-Server' },
  'kroki.io (online)': { ko: 'kroki.io (온라인)', ja: 'kroki.io (オンライン)', 'zh-Hans': 'kroki.io (在线)', 'zh-Hant': 'kroki.io (線上)', es: 'kroki.io (en línea)', fr: 'kroki.io (en ligne)', de: 'kroki.io (online)' },
  'Off (offline diagrams only)': { ko: '끔 (오프라인 다이어그램만)', ja: 'オフ (オフラインのみ)', 'zh-Hans': '关闭 (仅离线图表)', 'zh-Hant': '關閉 (僅離線圖表)', es: 'Desactivado (solo sin conexión)', fr: 'Désactivé (hors ligne uniquement)', de: 'Aus (nur Offline-Diagramme)' },
  'Open a new document': { ko: '새 문서 열기', ja: '新規書類を開く', 'zh-Hans': '打开新文档', 'zh-Hant': '開啟新文件', es: 'Abrir documento nuevo', fr: 'Ouvrir un nouveau document', de: 'Neues Dokument öffnen' },
  'Reopen last session': { ko: '이전 세션 다시 열기', ja: '前回のセッションを再開', 'zh-Hans': '恢复上次会话', 'zh-Hant': '重新開啟上次工作階段', es: 'Reabrir última sesión', fr: 'Rouvrir la dernière session', de: 'Letzte Sitzung wieder öffnen' },
  System: { ko: '시스템', ja: 'システム', 'zh-Hans': '跟随系统', 'zh-Hant': '系統', es: 'Sistema', fr: 'Système', de: 'System' },
  Light: { ko: '라이트', ja: 'ライト', 'zh-Hans': '浅色', 'zh-Hant': '淺色', es: 'Claro', fr: 'Clair', de: 'Hell' },
  Dark: { ko: '다크', ja: 'ダーク', 'zh-Hans': '深色', 'zh-Hant': '深色', es: 'Oscuro', fr: 'Sombre', de: 'Dunkel' },
  Never: { ko: '표시 안 함', ja: '表示しない', 'zh-Hans': '从不', 'zh-Hant': '永不', es: 'Nunca', fr: 'Jamais', de: 'Nie' },
  Selection: { ko: '선택 영역만', ja: '選択範囲のみ', 'zh-Hans': '仅选区', 'zh-Hant': '僅選取範圍', es: 'Selección', fr: 'Sélection', de: 'Auswahl' },
  Trailing: { ko: '줄 끝 공백만', ja: '行末のみ', 'zh-Hans': '仅行尾', 'zh-Hant': '僅行尾', es: 'Al final', fr: 'En fin de ligne', de: 'Zeilenende' },
  Always: { ko: '항상 표시', ja: '常に表示', 'zh-Hans': '始终', 'zh-Hant': '一律顯示', es: 'Siempre', fr: 'Toujours', de: 'Immer' },

  // --- Compile Modal ---
  'Cover Image': { ko: '표지 이미지', ja: '表紙画像', 'zh-Hans': '封面图片', 'zh-Hant': '封面圖片', es: 'Imagen de portada', fr: 'Image de couverture', de: 'Titelbild' },
  'Change Cover…': { ko: '표지 변경…', ja: '表紙を変更…', 'zh-Hans': '更换封面…', 'zh-Hant': '更換封面…', es: 'Cambiar portada…', fr: 'Changer la couverture…', de: 'Titelbild ändern…' },
  'Choose Cover…': { ko: '표지 선택…', ja: '表紙を選択…', 'zh-Hans': '选择封面…', 'zh-Hant': '選擇封面…', es: 'Elegir portada…', fr: 'Choisir une couverture…', de: 'Titelbild wählen…' },
  'Choose Cover Image…': { ko: '표지 이미지 선택…', ja: '表紙画像を選択…', 'zh-Hans': '选择封面图片…', 'zh-Hant': '選擇封面圖片…', es: 'Elegir imagen de portada…', fr: 'Choisir une image de couverture…', de: 'Titelbild auswählen…' },
  'Remove': { ko: '제거', ja: '削除', 'zh-Hans': '移除', 'zh-Hant': '移除', es: 'Quitar', fr: 'Supprimer', de: 'Entfernen' },
  'Only This Folder': { ko: '이 폴더만', ja: 'このフォルダのみ', 'zh-Hans': '仅此文件夹', 'zh-Hant': '僅此資料夾', es: 'Solo esta carpeta', fr: 'Ce dossier uniquement', de: 'Nur dieser Ordner' },
  'Select only files in this folder': { ko: '이 폴더의 파일만 선택하고 나머지 해제', ja: 'このフォルダ内のファイルのみ選択', 'zh-Hans': '仅选择此文件夹中的文件', 'zh-Hant': '僅選取此資料夾中的檔案', es: 'Seleccionar solo los archivos de esta carpeta', fr: 'Sélectionner uniquement les fichiers de ce dossier', de: 'Nur Dateien in diesem Ordner auswählen' },
  'Folder Tree': { ko: '폴더 트리', ja: 'フォルダツリー', 'zh-Hans': '文件夹树', 'zh-Hant': '資料夾樹', es: 'Árbol de carpetas', fr: 'Arborescence', de: 'Ordnerbaum' },
  'Group Order': { ko: '그룹 순서', ja: 'グループ順', 'zh-Hans': '分组顺序', 'zh-Hant': '群組順序', es: 'Orden de grupos', fr: 'Ordre des groupes', de: 'Gruppenreihenfolge' },
  'Deselect All': { ko: '전체 해제', ja: 'すべて解除', 'zh-Hans': '取消全选', 'zh-Hant': '取消全選', es: 'Deseleccionar todo', fr: 'Tout désélectionner', de: 'Alle abwählen' },
  'Expand All': { ko: '모두 펼침', ja: 'すべて展開', 'zh-Hans': '全部展开', 'zh-Hant': '全部展開', es: 'Expandir todo', fr: 'Tout développer', de: 'Alle ausklappen' },
  '+ Add Rule': { ko: '+ 규칙 추가', ja: '+ ルール追加', 'zh-Hans': '+ 添加规则', 'zh-Hant': '+ 新增規則', es: '+ Añadir regla', fr: '+ Ajouter règle', de: '+ Regel hinzufügen' },
  'Find text': { ko: '찾을 문자열', ja: '検索文字列', 'zh-Hans': '查找文本', 'zh-Hant': '尋找文字', es: 'Texto a buscar', fr: 'Texte à rechercher', de: 'Suchtext' },
  'Replace with': { ko: '바꿀 문자열', ja: '置換文字列', 'zh-Hans': '替换为', 'zh-Hant': '取代為', es: 'Reemplazar con', fr: 'Remplacer par', de: 'Ersetzen durch' },
  'PDF Header': { ko: 'PDF 머리글', ja: 'PDF ヘッダー', 'zh-Hans': 'PDF 页眉', 'zh-Hant': 'PDF 頁首', es: 'Encabezado PDF', fr: 'En-tête PDF', de: 'PDF-Kopfzeile' },
  'PDF Footer': { ko: 'PDF 바닥글', ja: 'PDF フッター', 'zh-Hans': 'PDF 页脚', 'zh-Hant': 'PDF 頁尾', es: 'Pie de página PDF', fr: 'Pied de page PDF', de: 'PDF-Fußzeile' },
  'PDF Watermark': { ko: 'PDF 워터마크', ja: 'PDF 透かし', 'zh-Hans': 'PDF 水印', 'zh-Hant': 'PDF 浮水印', es: 'Marca de agua PDF', fr: 'Filigrane PDF', de: 'PDF-Wasserzeichen' },
  'e.g. DRAFT, CONFIDENTIAL': { ko: '예: DRAFT, 대외비', ja: '例: DRAFT, 社外秘', 'zh-Hans': '例：DRAFT、机密', 'zh-Hant': '例：DRAFT、機密', es: 'ej. BORRADOR, CONFIDENCIAL', fr: 'ex. BROUILLON, CONFIDENTIEL', de: 'z. B. ENTWURF, VERTRAULICH' },
  'TOC Depth': { ko: '목차 깊이', ja: '目次の深さ', 'zh-Hans': '目录深度', 'zh-Hant': '目錄深度', es: 'Profundidad del índice', fr: 'Profondeur du sommaire', de: 'Inhaltsverzeichnis-Tiefe' },
  'Compile Replacements': { ko: '일괄 치환', ja: '一括置換', 'zh-Hans': '编译替换', 'zh-Hant': '編譯取代', es: 'Reemplazos al compilar', fr: 'Remplacements à la compilation', de: 'Ersetzungen beim Kompilieren' },

  // --- POS Highlighting ---
  'Parts of Speech Highlight': { ko: '품사 하이라이트', ja: '品詞ハイライト', 'zh-Hans': '词性高亮', 'zh-Hant': '詞性醒目提示', es: 'Resaltado gramatical', fr: 'Surlignage grammatical', de: 'Wortarten-Hervorhebung' },
  'Parts of Speech Filter': { ko: '품사 필터', ja: '品詞フィルター', 'zh-Hans': '词性筛选', 'zh-Hant': '詞性篩選', es: 'Filtro gramatical', fr: 'Filtre grammatical', de: 'Wortarten-Filter' },
  Nouns: { ko: '명사', ja: '名詞', 'zh-Hans': '名词', 'zh-Hant': '名詞', es: 'Sustantivos', fr: 'Noms', de: 'Nomen' },
  Verbs: { ko: '동사', ja: '動詞', 'zh-Hans': '动词', 'zh-Hant': '動詞', es: 'Verbos', fr: 'Verbes', de: 'Verben' },
  Adjectives: { ko: '형용사', ja: '形容詞', 'zh-Hans': '形容词', 'zh-Hant': '形容詞', es: 'Adjetivos', fr: 'Adjectifs', de: 'Adjektive' },
  Adverbs: { ko: '부사', ja: '副詞', 'zh-Hans': '副词', 'zh-Hant': '副詞', es: 'Adverbios', fr: 'Adverbes', de: 'Adverbien' },
  Conjunctions: { ko: '접속사', ja: '接続詞', 'zh-Hans': '连词', 'zh-Hant': '連接詞', es: 'Conjunciones', fr: 'Conjonctions', de: 'Konjunktionen' },

  // --- Inline Visual Table Toolbar ---
  'Table formatting toolbar': { ko: '표 편집 도구바', ja: '表編集ツールバー', 'zh-Hans': '表格编辑工具栏', 'zh-Hant': '表格編輯工具列', es: 'Barra de herramientas de tabla', fr: 'Barre d’outils de tableau', de: 'Tabellen-Symbolleiste' },
  'Insert Row Above': { ko: '위에 행 추가', ja: '上に行を挿入', 'zh-Hans': '在上方插入行', 'zh-Hant': '在上方插入列', es: 'Insertar fila arriba', fr: 'Insérer une ligne au-dessus', de: 'Zeile oberhalb einfügen' },
  'Insert Row Below': { ko: '아래에 행 추가', ja: '下に行を挿入', 'zh-Hans': '在下方插入行', 'zh-Hant': '在下方插入列', es: 'Insertar fila abajo', fr: 'Insérer une ligne en dessous', de: 'Zeile unterhalb einfügen' },
  'Move Row Up': { ko: '행 위로 이동', ja: '行を上へ移動', 'zh-Hans': '上移行', 'zh-Hant': '上移列', es: 'Mover fila arriba', fr: 'Déplacer la ligne vers le haut', de: 'Zeile nach oben' },
  'Move Row Down': { ko: '행 아래로 이동', ja: '行を下へ移動', 'zh-Hans': '下移行', 'zh-Hant': '下移列', es: 'Mover fila abajo', fr: 'Déplacer la ligne vers le bas', de: 'Zeile nach unten' },
  'Delete Current Row': { ko: '현재 행 삭제', ja: '現在の行を削除', 'zh-Hans': '删除当前行', 'zh-Hant': '刪除目前列', es: 'Eliminar fila actual', fr: 'Supprimer la ligne', de: 'Aktuelle Zeile löschen' },
  'Insert Column Left': { ko: '왼쪽에 열 추가', ja: '左に列を挿入', 'zh-Hans': '在左侧插入列', 'zh-Hant': '在左側插入欄', es: 'Insertar columna a la izquierda', fr: 'Insérer une colonne à gauche', de: 'Spalte links einfügen' },
  'Insert Column Right': { ko: '오른쪽에 열 추가', ja: '右に列を挿入', 'zh-Hans': '在右侧插入列', 'zh-Hant': '在右側插入欄', es: 'Insertar columna a la derecha', fr: 'Insérer une colonne à droite', de: 'Spalte rechts einfügen' },
  'Move Column Left': { ko: '열 왼쪽으로 이동', ja: '列を左へ移動', 'zh-Hans': '左移列', 'zh-Hant': '左移欄', es: 'Mover columna a la izquierda', fr: 'Déplacer la colonne à gauche', de: 'Spalte nach links' },
  'Move Column Right': { ko: '열 오른쪽으로 이동', ja: '列を右へ移動', 'zh-Hans': '右移列', 'zh-Hant': '右移欄', es: 'Mover columna a la derecha', fr: 'Déplacer la colonne à droite', de: 'Spalte nach rechts' },
  'Delete Current Column': { ko: '현재 열 삭제', ja: '現在の列を削除', 'zh-Hans': '删除当前列', 'zh-Hant': '刪除目前欄', es: 'Eliminar columna actual', fr: 'Supprimer la colonne', de: 'Aktuelle Spalte löschen' },
  'Align Column Left': { ko: '열 왼쪽 정렬', ja: '列を左揃え', 'zh-Hans': '列左对齐', 'zh-Hant': '欄靠左對齊', es: 'Alinear columna a la izquierda', fr: 'Aligner à gauche', de: 'Spalte linksbündig' },
  'Align Column Center': { ko: '열 가운데 정렬', ja: '列を中央揃え', 'zh-Hans': '列居中对齐', 'zh-Hant': '欄置中對齊', es: 'Centrar columna', fr: 'Centrer la colonne', de: 'Spalte zentriert' },
  'Align Column Right': { ko: '열 오른쪽 정렬', ja: '列を右揃え', 'zh-Hans': '列右对齐', 'zh-Hant': '欄靠右對齊', es: 'Alinear columna a la derecha', fr: 'Aligner à droite', de: 'Spalte rechtsbündig' },
  'Sort Column Ascending': { ko: '열 오름차순 정렬', ja: '列を昇順で並べ替え', 'zh-Hans': '列升序排列', 'zh-Hant': '欄遞增排序', es: 'Ordenar ascendente', fr: 'Trier par ordre croissant', de: 'Aufsteigend sortieren' },
  'Sort Column Descending': { ko: '열 내림차순 정렬', ja: '列を降順で並べ替え', 'zh-Hans': '列降序排列', 'zh-Hant': '欄遞減排序', es: 'Ordenar descendente', fr: 'Trier par ordre décroissant', de: 'Absteigend sortieren' },
  'Align & Format Table Columns': { ko: '표 열 맞춤 정렬', ja: '表の列幅を整形', 'zh-Hans': '对齐并格式化表格', 'zh-Hant': '對齊並格式化表格', es: 'Alinear y dar formato', fr: 'Formater le tableau', de: 'Tabellenspalten formatieren' },
  'Copy Table as CSV': { ko: '표를 CSV로 복사', ja: '表を CSV としてコピー', 'zh-Hans': '复制表格为 CSV', 'zh-Hant': '複製表格為 CSV', es: 'Copiar tabla como CSV', fr: 'Copier en CSV', de: 'Tabelle als CSV kopieren' },

  // --- Slash Commands ---
  'Heading 1': { ko: '제목 1', ja: '見出し 1', 'zh-Hans': '标题 1', 'zh-Hant': '標題 1', es: 'Título 1', fr: 'Titre 1', de: 'Überschrift 1' },
  'Heading 2': { ko: '제목 2', ja: '見出し 2', 'zh-Hans': '标题 2', 'zh-Hant': '標題 2', es: 'Título 2', fr: 'Titre 2', de: 'Überschrift 2' },
  'Heading 3': { ko: '제목 3', ja: '見出し 3', 'zh-Hans': '标题 3', 'zh-Hant': '標題 3', es: 'Título 3', fr: 'Titre 3', de: 'Überschrift 3' },
  'Heading 4': { ko: '제목 4', ja: '見出し 4', 'zh-Hans': '标题 4', 'zh-Hant': '標題 4', es: 'Título 4', fr: 'Titre 4', de: 'Überschrift 4' },
  'Heading 5': { ko: '제목 5', ja: '見出し 5', 'zh-Hans': '标题 5', 'zh-Hant': '標題 5', es: 'Título 5', fr: 'Titre 5', de: 'Überschrift 5' },
  'Heading 6': { ko: '제목 6', ja: '見出し 6', 'zh-Hans': '标题 6', 'zh-Hant': '標題 6', es: 'Título 6', fr: 'Titre 6', de: 'Überschrift 6' },
  'Task List Item': { ko: '할 일 항목', ja: 'タスク項目', 'zh-Hans': '任务项', 'zh-Hant': '待辦項目', es: 'Elemento de tarea', fr: 'Tâche', de: 'Aufgabenelement' },
  'Numbered List': { ko: '번호 매기기 목록', ja: '番号付きリスト', 'zh-Hans': '有序列表', 'zh-Hant': '編號清單', es: 'Lista numerada', fr: 'Liste numérotée', de: 'Nummerierte Liste' },
  Blockquote: { ko: '인용구', ja: '引用', 'zh-Hans': '引用', 'zh-Hant': '引言', es: 'Cita', fr: 'Citation', de: 'Zitat' },
  'Note Callout': { ko: '노트 콜아웃', ja: '注記コールアウト', 'zh-Hans': '提示框 (Note)', 'zh-Hant': '備註標註', es: 'Aviso de nota', fr: 'Encadré note', de: 'Hinweis-Box' },
  'Tip Callout': { ko: '팁 콜아웃', ja: 'ヒントコールアウト', 'zh-Hans': '技巧框 (Tip)', 'zh-Hant': '技巧標註', es: 'Aviso de consejo', fr: 'Encadré astuce', de: 'Tipp-Box' },
  'Warning Callout': { ko: '경고 콜아웃', ja: '警告コールアウト', 'zh-Hans': '警告框 (Warning)', 'zh-Hant': '警告標註', es: 'Aviso de advertencia', fr: 'Encadré avertissement', de: 'Warnung-Box' },
  'Caution Callout': { ko: '주의 콜아웃', ja: '注意コールアウト', 'zh-Hans': '注意框 (Caution)', 'zh-Hant': '注意標註', es: 'Aviso de precaución', fr: 'Encadré prudence', de: 'Vorsicht-Box' },
  'Important Callout': { ko: '중요 콜아웃', ja: '重要コールアウト', 'zh-Hans': '重要框 (Important)', 'zh-Hant': '重要標註', es: 'Aviso importante', fr: 'Encadré important', de: 'Wichtig-Box' },
  'Code Block': { ko: '코드 블록', ja: 'コードブロック', 'zh-Hans': '代码块', 'zh-Hant': '程式碼區塊', es: 'Bloque de código', fr: 'Bloc de code', de: 'Codeblock' },
  'Python Code Block': { ko: 'Python 코드 블록', ja: 'Python コードブロック', 'zh-Hans': 'Python 代码块', 'zh-Hant': 'Python 程式碼區塊', es: 'Bloque Python', fr: 'Bloc Python', de: 'Python-Codeblock' },
  'JavaScript Code Block': { ko: 'JavaScript 코드 블록', ja: 'JavaScript コードブロック', 'zh-Hans': 'JavaScript 代码块', 'zh-Hant': 'JavaScript 程式碼區塊', es: 'Bloque JavaScript', fr: 'Bloc JavaScript', de: 'JavaScript-Codeblock' },
  'Shell Code Block': { ko: 'Shell 코드 블록', ja: 'Shell コードブロック', 'zh-Hans': 'Shell 代码块', 'zh-Hant': 'Shell 程式碼區塊', es: 'Bloque Shell', fr: 'Bloc Shell', de: 'Shell-Codeblock' },
  'Math Block': { ko: '수식 블록', ja: '数式ブロック', 'zh-Hans': '公式块', 'zh-Hant': '數學區塊', es: 'Bloque matemático', fr: 'Bloc mathématique', de: 'Formelblock' },
  'Table (3x3)': { ko: '표 (3×3)', ja: '表 (3×3)', 'zh-Hans': '表格 (3×3)', 'zh-Hant': '表格 (3×3)', es: 'Tabla (3×3)', fr: 'Tableau (3×3)', de: 'Tabelle (3×3)' },
  'Today Date': { ko: '오늘 날짜', ja: '今日の日付', 'zh-Hans': '今天日期', 'zh-Hant': '今天日期', es: 'Fecha de hoy', fr: 'Date du jour', de: 'Heutiges Datum' },
  'Current Time': { ko: '현재 시간', ja: '現在の時刻', 'zh-Hans': '当前时间', 'zh-Hant': '目前時間', es: 'Hora actual', fr: 'Heure actuelle', de: 'Aktuelle Uhrzeit' },
  'Date & Time': { ko: '날짜 및 시간', ja: '日時', 'zh-Hans': '日期与时间', 'zh-Hant': '日期與時間', es: 'Fecha y hora', fr: 'Date et heure', de: 'Datum & Uhrzeit' },
  'Table of Contents': { ko: '목차 ([TOC])', ja: '目次 ([TOC])', 'zh-Hans': '目录 ([TOC])', 'zh-Hant': '目錄 ([TOC])', es: 'Índice ([TOC])', fr: 'Sommaire ([TOC])', de: 'Inhaltsverzeichnis ([TOC])' },
  'Collapsible Details': { ko: '접기/펼치기 블록', ja: '折りたたみセクション', 'zh-Hans': '可折叠区块', 'zh-Hant': '可摺疊區塊', es: 'Sección desplegable', fr: 'Section dépliable', de: 'Ausklappbarer Bereich' },
  Image: { ko: '이미지', ja: '画像', 'zh-Hans': '图片', 'zh-Hant': '圖片', es: 'Imagen', fr: 'Image', de: 'Bild' },
  Hyperlink: { ko: '하이퍼링크', ja: 'ハイパーリンク', 'zh-Hans': '超链接', 'zh-Hant': '超連結', es: 'Hipervínculo', fr: 'Lien hypertexte', de: 'Hyperlink' },
  'YAML Frontmatter': { ko: 'YAML 프론트매터', ja: 'YAML フロントマター', 'zh-Hans': 'YAML 前置元数据', 'zh-Hant': 'YAML 前置資料', es: 'Metadatos YAML', fr: 'En-tête YAML', de: 'YAML-Frontmatter' },
  'Mermaid Diagram': { ko: 'Mermaid 다이어그램', ja: 'Mermaid 図', 'zh-Hans': 'Mermaid 图表', 'zh-Hant': 'Mermaid 圖表', es: 'Diagrama Mermaid', fr: 'Diagramme Mermaid', de: 'Mermaid-Diagramm' },
  'PlantUML Diagram': { ko: 'PlantUML 다이어그램', ja: 'PlantUML 図', 'zh-Hans': 'PlantUML 图表', 'zh-Hant': 'PlantUML 圖表', es: 'Diagrama PlantUML', fr: 'Diagramme PlantUML', de: 'PlantUML-Diagramm' },
  'D2 Diagram': { ko: 'D2 다이어그램', ja: 'D2 図', 'zh-Hans': 'D2 图表', 'zh-Hant': 'D2 圖表', es: 'Diagrama D2', fr: 'Diagramme D2', de: 'D2-Diagramm' },
  'Graphviz DOT Diagram': { ko: 'Graphviz DOT 다이어그램', ja: 'Graphviz DOT 図', 'zh-Hans': 'Graphviz DOT 图表', 'zh-Hant': 'Graphviz DOT 圖表', es: 'Diagrama Graphviz DOT', fr: 'Diagramme Graphviz DOT', de: 'Graphviz-DOT-Diagramm' },
  'Horizontal Rule': { ko: '구분선', ja: '区切り線', 'zh-Hans': '分隔线', 'zh-Hant': '分隔線', es: 'Línea horizontal', fr: 'Ligne horizontale', de: 'Trennlinie' },
  'Footnote Reference': { ko: '각주', ja: '脚注', 'zh-Hans': '脚注', 'zh-Hant': '腳註', es: 'Nota al pie', fr: 'Note de bas de page', de: 'Fußnote' },
  'Page Break': { ko: '페이지 나누기', ja: '改ページ', 'zh-Hans': '分页符', 'zh-Hant': '分頁符號', es: 'Salto de página', fr: 'Saut de page', de: 'Seitenumbruch' },
  'Import File (@import)': { ko: '파일 가져오기 (@import)', ja: 'ファイル読み込み (@import)', 'zh-Hans': '导入文件 (@import)', 'zh-Hant': '匯入檔案 (@import)', es: 'Importar archivo (@import)', fr: 'Importer (@import)', de: 'Datei einbinden (@import)' },
  Date: { ko: '날짜', ja: '日付', 'zh-Hans': '日期', 'zh-Hant': '日期', es: 'Fecha', fr: 'Date', de: 'Datum' },
  Media: { ko: '미디어', ja: 'メディア', 'zh-Hans': '媒体', 'zh-Hant': '媒體', es: 'Multimedia', fr: 'Média', de: 'Medien' },
  List: { ko: '목록', ja: 'リスト', 'zh-Hans': '列表', 'zh-Hant': '清單', es: 'Lista', fr: 'Liste', de: 'Liste' },
  Block: { ko: '블록', ja: 'ブロック', 'zh-Hans': '区块', 'zh-Hant': '區塊', es: 'Bloque', fr: 'Bloc', de: 'Block' },
  Callout: { ko: '콜아웃', ja: 'コールアウト', 'zh-Hans': '标注框', 'zh-Hant': '標註框', es: 'Aviso', fr: 'Encadré', de: 'Hinweisbox' },
  Diagram: { ko: '다이어그램', ja: '図', 'zh-Hans': '图表', 'zh-Hant': '圖表', es: 'Diagrama', fr: 'Diagramme', de: 'Diagramm' },
  'Store Target Preset': { ko: '유통사 타깃 프리셋', ja: 'ストア配信プリセット', 'zh-Hans': '发行平台预设', 'zh-Hant': '發行平台預設', es: 'Perfil de tienda', fr: 'Profil librairie', de: 'Store-Zielprofil' },
  'Series Name': { ko: '시리즈명', ja: 'シリーズ名', 'zh-Hans': '系列名称', 'zh-Hant': '系列名稱', es: 'Nombre de la serie', fr: 'Nom de la série', de: 'Serienname' },
  'Optional series': { ko: '선택 입력', ja: '任意', 'zh-Hans': '可选', 'zh-Hant': '選填', es: 'Opcional', fr: 'Optionnel', de: 'Optional' },
  'Volume #': { ko: '권수', ja: '巻番号', 'zh-Hans': '卷号', 'zh-Hant': '卷號', es: 'Vol. #', fr: 'Vol. #', de: 'Band #' },
  Contributors: { ko: '기여자', ja: '寄稿者', 'zh-Hans': '贡献者', 'zh-Hant': '貢獻者', es: 'Colaboradores', fr: 'Contributeurs', de: 'Mitwirkende' },
  '+ Add Contributor': { ko: '+ 기여자 추가', ja: '+ 寄稿者を追加', 'zh-Hans': '+ 添加贡献者', 'zh-Hant': '+ 新增貢獻者', es: '+ Añadir colaborador', fr: '+ Ajouter', de: '+ Hinzufügen' },
  Author: { ko: '저자', ja: '著者', 'zh-Hans': '作者', 'zh-Hant': '作者', es: 'Autor', fr: 'Auteur', de: 'Autor' },
  Translator: { ko: '번역가', ja: '翻訳者', 'zh-Hans': '译者', 'zh-Hant': '譯者', es: 'Traductor', fr: 'Traducteur', de: 'Übersetzer' },
  Illustrator: { ko: '삽화가', ja: 'イラストレーター', 'zh-Hans': '插画师', 'zh-Hant': '插畫家', es: 'Ilustrador', fr: 'Illustrateur', de: 'Illustrator' },
  Name: { ko: '이름', ja: '名前', 'zh-Hans': '姓名', 'zh-Hant': '姓名', es: 'Nombre', fr: 'Nom', de: 'Name' },
  'Include Accessibility Metadata (EPUB 3.3 / KDP)': { ko: '접근성 메타데이터 포함 (EPUB 3.3 / KDP)', ja: 'アクセシビリティ情報を含める (EPUB 3.3 / KDP)', 'zh-Hans': '包含无障碍元数据 (EPUB 3.3 / KDP)', 'zh-Hant': '包含無障礙中繼資料 (EPUB 3.3 / KDP)', es: 'Incluir metadatos de accesibilidad (EPUB 3.3 / KDP)', fr: 'Inclure les métadonnées d’accessibilité', de: 'Barrierefreiheits-Metadaten einbetten' },
  'Accessibility Summary': { ko: '접근성 요약', ja: 'アクセシビリティ概要', 'zh-Hans': '无障碍摘要', 'zh-Hant': '無障礙摘要', es: 'Resumen de accesibilidad', fr: 'Résumé d’accessibilité', de: 'Barrierefreiheits-Zusammenfassung' },
  'Optional summary for screen readers': { ko: '스크린 리더용 요약 (선택)', ja: 'スクリーンリーダー用概要（任意）', 'zh-Hans': '屏幕阅读器摘要（可选）', 'zh-Hant': '螢幕閱讀器摘要（選填）', es: 'Resumen opcional para lectores de pantalla', fr: 'Résumé optionnel pour lecteurs d’écran', de: 'Optionale Zusammenfassung für Screenreader' },
  'Chapter Split Level': { ko: '장 자동 분할 기준', ja: '章の自動分割レベル', 'zh-Hans': '章节自动拆分级别', 'zh-Hant': '章節自動分割層級', es: 'Nivel de división de capítulos', fr: 'Niveau de découpe des chapitres', de: 'Kapiteltrennung' },
  'By File Only': { ko: '파일 단위만', ja: 'ファイル単位のみ', 'zh-Hans': '仅按文件', 'zh-Hant': '僅依檔案', es: 'Solo por archivo', fr: 'Par fichier uniquement', de: 'Nur nach Datei' },
  'Split at H1 (#)': { ko: 'H1 (#) 기준 분할', ja: 'H1 (#) で分割', 'zh-Hans': '按 H1 (#) 拆分', 'zh-Hant': '依 H1 (#) 分割', es: 'Dividir en H1 (#)', fr: 'Couper à H1 (#)', de: 'Bei H1 (#) trennen' },
  'Split at H1 & H2 (##)': { ko: 'H1·H2 (##) 기준 분할', ja: 'H1・H2 (##) で分割', 'zh-Hans': '按 H1 和 H2 (##) 拆分', 'zh-Hant': '依 H1 與 H2 (##) 分割', es: 'Dividir en H1 y H2 (##)', fr: 'Couper à H1 et H2 (##)', de: 'Bei H1 & H2 (##) trennen' },
  'Footnotes Mode': { ko: '각주 표시 방식', ja: '脚注の表示方式', 'zh-Hans': '脚注模式', 'zh-Hant': '腳註模式', es: 'Modo de notas', fr: 'Mode des notes', de: 'Fußnoten-Modus' },
  'EPUB 3 Popup Footnotes': { ko: 'EPUB 3 팝업 각주', ja: 'EPUB 3 ポップアップ脚注', 'zh-Hans': 'EPUB 3 弹出脚注', 'zh-Hant': 'EPUB 3 彈出腳註', es: 'Notas emergentes EPUB 3', fr: 'Notes contextuelles EPUB 3', de: 'EPUB 3 Popup-Fußnoten' },
  'Collected Endnotes': { ko: '책 끝 통합 미주', ja: '巻末の後注に集約', 'zh-Hans': '文末尾注汇总', 'zh-Hant': '書末尾註彙總', es: 'Notas finales agrupadas', fr: 'Notes de fin regroupées', de: 'Gesammelte Endnoten' },
  'Diagram Format': { ko: '다이어그램 포맷', ja: '図の出力形式', 'zh-Hans': '图表格式', 'zh-Hant': '圖表格式', es: 'Formato de diagramas', fr: 'Format des diagrammes', de: 'Diagrammformat' },
  'PNG (Universal)': { ko: 'PNG (호환성 우선)', ja: 'PNG（互換性優先）', 'zh-Hans': 'PNG（通用）', 'zh-Hant': 'PNG（通用）', es: 'PNG (Universal)', fr: 'PNG (Universel)', de: 'PNG (Universell)' },
  'SVG (Vector / High-DPI)': { ko: 'SVG (벡터 / 고해상도)', ja: 'SVG（ベクター／高解像度）', 'zh-Hans': 'SVG（矢量 / 高清）', 'zh-Hant': 'SVG（向量 / 高畫質）', es: 'SVG (Vectorial / Alta DPI)', fr: 'SVG (Vectoriel)', de: 'SVG (Vektor / Hochauflösend)' },
  'Optimize Images for E-Readers': { ko: '전자책 리더용 이미지 자동 최적화', ja: '電子書籍リーダー向けに画像を最適化', 'zh-Hans': '为阅读器自动优化图片', 'zh-Hant': '為閱讀器自動最佳化圖片', es: 'Optimizar imágenes para e-readers', fr: 'Optimiser les images', de: 'Bilder für E-Reader optimieren' },
  'Max Resolution': { ko: '최대 해상도', ja: '最大解像度', 'zh-Hans': '最大分辨率', 'zh-Hant': '最大解析度', es: 'Resolución máx.', fr: 'Résolution max.', de: 'Max. Auflösung' },
  'JPEG Quality': { ko: 'JPEG 품질', ja: 'JPEG 品質', 'zh-Hans': 'JPEG 质量', 'zh-Hant': 'JPEG 品質', es: 'Calidad JPEG', fr: 'Qualité JPEG', de: 'JPEG-Qualität' },
  'Embed Custom Fonts (fonts/)': { ko: '사용자 폰트 임베딩 (fonts/)', ja: 'カスタムフォントを埋め込む (fonts/)', 'zh-Hans': '嵌入自定义字体 (fonts/)', 'zh-Hant': '內嵌自訂字型 (fonts/)', es: 'Incrustar fuentes (fonts/)', fr: 'Intégrer les polices (fonts/)', de: 'Schriften einbetten (fonts/)' },
  'Preflight Score': { ko: '출판 검수 점수', ja: 'プリフライトスコア', 'zh-Hans': '预检评分', 'zh-Hant': '預檢分數', es: 'Puntuación preflight', fr: 'Score de contrôle', de: 'Preflight-Wertung' },
  'Preflight Checks': { ko: '출판 전 검수 항목', ja: 'プリフライト検査', 'zh-Hans': '发布前检查', 'zh-Hant': '出版前檢查', es: 'Comprobaciones previas', fr: 'Vérifications', de: 'Preflight-Prüfungen' },
  'EPUB XML & Links Verified ✓': { ko: 'EPUB XML · 링크 검증 완료 ✓', ja: 'EPUB XML・リンク検証済み ✓', 'zh-Hans': 'EPUB XML 与链接已验证 ✓', 'zh-Hant': 'EPUB XML 與連結已驗證 ✓', es: 'XML y enlaces EPUB verificados ✓', fr: 'XML et liens EPUB vérifiés ✓', de: 'EPUB XML & Links geprüft ✓' },
  Sepia: { ko: '세피아', ja: 'セピア', 'zh-Hans': '护眼', 'zh-Hant': '米黃', es: 'Sepia', fr: 'Sépia', de: 'Sepia' },
  'Cover Page': { ko: '표지 페이지', ja: '表紙ページ', 'zh-Hans': '封面页', 'zh-Hant': '封面頁', es: 'Portada', fr: 'Couverture', de: 'Coverseite' },
  'Title Page': { ko: '표제지', ja: '扉ページ', 'zh-Hans': '扉页', 'zh-Hant': '書名頁', es: 'Página de título', fr: 'Page de titre', de: 'Titelseite' },
  'Sync from Frontmatter': { ko: '프론트매터에서 동기화', ja: 'フロントマターから同期', 'zh-Hans': '从 Frontmatter 同步', 'zh-Hant': '從 Frontmatter 同步', es: 'Sincronizar desde Frontmatter', fr: 'Synchroniser depuis Frontmatter', de: 'Aus Frontmatter übernehmen' },
  'Generate Cover…': { ko: '표지 생성…', ja: '表紙を作成…', 'zh-Hans': '生成封面…', 'zh-Hant': '產生封面…', es: 'Generar portada…', fr: 'Générer une couverture…', de: 'Cover erstellen…' },
  'Mini Cover Studio': { ko: '미니 표지 스튜디오', ja: 'ミニ表紙スタジオ', 'zh-Hans': '迷你封面工作室', 'zh-Hant': '迷你封面工作室', es: 'Estudio de portadas', fr: 'Studio de couverture', de: 'Mini-Cover-Studio' },
  'Apply Generated Cover': { ko: '생성된 표지 적용', ja: '作成した表紙を適用', 'zh-Hans': '应用生成的封面', 'zh-Hant': '套用產生的封面', es: 'Aplicar portada', fr: 'Appliquer la couverture', de: 'Cover übernehmen' },
  Dedication: { ko: '헌사', ja: '献辞', 'zh-Hans': '题献', 'zh-Hant': '題獻', es: 'Dedicatoria', fr: 'Dédicace', de: 'Widmung' },
  'Optional dedication message': { ko: '선택 입력 헌사', ja: '任意の献辞', 'zh-Hans': '可选题献语', 'zh-Hant': '選填題獻語', es: 'Dedicatoria opcional', fr: 'Dédicace optionnelle', de: 'Optionale Widmung' },
  Epigraph: { ko: '제사 (에피그래프)', ja: 'エピグラフ', 'zh-Hans': '卷首语', 'zh-Hant': '卷首語', es: 'Epígrafe', fr: 'Épigraphe', de: 'Motto' },
  'Optional opening quote': { ko: '선택 입력 인용구', ja: '任意の冒頭引用', 'zh-Hans': '可选开篇引语', 'zh-Hant': '選填開篇引語', es: 'Cita inicial opcional', fr: 'Citation d’ouverture', de: 'Optionales Zitat' },
  'Epigraph Attribution': { ko: '제사 출처/저자', ja: 'エピグラフ出典', 'zh-Hans': '卷首语出处', 'zh-Hant': '卷首語出處', es: 'Autor del epígrafe', fr: 'Auteur de l’épigraphe', de: 'Quelle / Autor' },
  'Quote author': { ko: '인용 저자', ja: '引用元著者', 'zh-Hans': '引语作者', 'zh-Hant': '引語作者', es: 'Autor de la cita', fr: 'Auteur', de: 'Autor' },
  'Writing Mode': { ko: '조판 방향', ja: '組方向', 'zh-Hans': '排版方向', 'zh-Hant': '排版方向', es: 'Dirección de escritura', fr: 'Sens d’écriture', de: 'Schreibrichtung' },
  'Horizontal (LTR)': { ko: '가로쓰기 (LTR)', ja: '横書き (LTR)', 'zh-Hans': '横排 (LTR)', 'zh-Hant': '橫排 (LTR)', es: 'Horizontal (LTR)', fr: 'Horizontal (LTR)', de: 'Waagerecht (LTR)' },
  'CJK Vertical (RTL)': { ko: '세로쓰기 (CJK · RTL)', ja: '縦書き (CJK・RTL)', 'zh-Hans': '竖排 (CJK · RTL)', 'zh-Hant': '直排 (CJK · RTL)', es: 'Vertical CJK (RTL)', fr: 'Vertical CJK (RTL)', de: 'CJK Vertikal (RTL)' },
  'Include Bibliography ([@citekey])': { ko: '참고문헌 포함 ([@citekey])', ja: '参考文献を含める ([@citekey])', 'zh-Hans': '包含参考文献 ([@citekey])', 'zh-Hant': '包含參考文獻 ([@citekey])', es: 'Incluir bibliografía ([@citekey])', fr: 'Inclure la bibliographie', de: 'Literaturverzeichnis einbetten' },
  'Include List of Figures & Tables (LOI/LOT)': { ko: '그림/표 목록 포함 (LOI/LOT)', ja: '図表一覧を含める (LOI/LOT)', 'zh-Hans': '包含图表目录 (LOI/LOT)', 'zh-Hant': '包含圖表目錄 (LOI/LOT)', es: 'Incluir índice de figuras y tablas', fr: 'Inclure la liste des figures/tableaux', de: 'Abbildungs-/Tabellenverzeichnis' },
  'Auto-Generate Colophon Page': { ko: '판권지 자동 생성', ja: '奥付ページを自動生成', 'zh-Hans': '自动生成版权页', 'zh-Hant': '自動產生版權頁', es: 'Generar colofón automáticamente', fr: 'Générer le colophon', de: 'Impressum automatisch erstellen' },
  Colophon: { ko: '판권지', ja: '奥付', 'zh-Hans': '版权页', 'zh-Hant': '版權頁', es: 'Colofón', fr: 'Colophon', de: 'Impressum' },
  'Output Format & Store Target': { ko: '출력 포맷 및 유통사', ja: '出力形式・配信ストア', 'zh-Hans': '输出格式与发行平台', 'zh-Hant': '輸出格式與發行平台', es: 'Formato y tienda de destino', fr: 'Format et librairie cible', de: 'Ausgabeformat & Store-Ziel' },
  'EPUB / E-Book Stores': { ko: 'EPUB / 전자책 유통사', ja: 'EPUB／電子書籍ストア', 'zh-Hans': 'EPUB / 电子书平台', 'zh-Hant': 'EPUB / 電子書平台', es: 'EPUB / Tiendas de libros', fr: 'EPUB / Librairies numériques', de: 'EPUB / E-Book-Stores' },
  'Other E-Book Formats': { ko: '기타 전자책 포맷', ja: 'その他の電子書籍形式', 'zh-Hans': '其他电子书格式', 'zh-Hant': '其他電子書格式', es: 'Otros formatos de ebook', fr: 'Autres formats ebook', de: 'Weitere E-Book-Formate' },
  'Print & Document': { ko: '인쇄 및 문서', ja: '印刷・文書', 'zh-Hans': '打印与文档', 'zh-Hant': '列印與文件', es: 'Impresión y documentos', fr: 'Impression et documents', de: 'Druck & Dokumente' },
  'Reset Preset': { ko: '프리셋 초기화', ja: 'プリセットを戻す', 'zh-Hans': '重置预设', 'zh-Hant': '重設預設', es: 'Restablecer perfil', fr: 'Réinitialiser', de: 'Zurücksetzen' },
  Customized: { ko: '사용자 수정됨', ja: 'カスタム済み', 'zh-Hans': '已自定义', 'zh-Hant': '已自訂', es: 'Personalizado', fr: 'Personnalisé', de: 'Angepasst' },
  SuperMark: { ko: 'SuperMark', ja: 'SuperMark', 'zh-Hans': 'SuperMark', 'zh-Hant': 'SuperMark', es: 'SuperMark', fr: 'SuperMark', de: 'SuperMark' },
  'SuperMark TabSet': { ko: 'SuperMark 탭 세트', ja: 'SuperMark タブセット', 'zh-Hans': 'SuperMark 选项卡组', 'zh-Hant': 'SuperMark 頁籤組', es: 'SuperMark Pestañas', fr: 'SuperMark Onglets', de: 'SuperMark Tabs' },
  'SuperMark Caption Block': { ko: 'SuperMark 캡션 블록', ja: 'SuperMark キャプションブロック', 'zh-Hans': 'SuperMark 题注块', 'zh-Hant': 'SuperMark 圖說區塊', es: 'SuperMark Bloque de leyenda', fr: 'SuperMark Bloc de légende', de: 'SuperMark Beschriftung' },
  'Compile Folder as Book': { ko: '폴더를 책으로 컴파일', ja: 'フォルダを書籍としてコンパイル', 'zh-Hans': '将文件夹编译为书籍', 'zh-Hant': '將資料夾編譯為書籍', es: 'Compilar carpeta como libro', fr: 'Compiler le dossier en livre', de: 'Ordner als Buch kompilieren' },
  Contents: { ko: '목차/구성', ja: '構成', 'zh-Hans': '内容', 'zh-Hant': '內容', es: 'Contenido', fr: 'Contenu', de: 'Inhalt' },
  Metadata: { ko: '메타데이터', ja: 'メタデータ', 'zh-Hans': '元数据', 'zh-Hant': '中繼資料', es: 'Metadatos', fr: 'Métadonnées', de: 'Metadaten' },
  Build: { ko: '빌드', ja: 'ビルド', 'zh-Hans': '构建', 'zh-Hant': '建置', es: 'Compilar', fr: 'Compiler', de: 'Erstellen' },
  'Loading compile profile…': { ko: '컴파일 프로필 불러오는 중…', ja: 'コンパイルプロファイルを読み込み中…', 'zh-Hans': '正在加载编译配置…', 'zh-Hant': '正在載入編譯設定…', es: 'Cargando perfil…', fr: 'Chargement du profil…', de: 'Profil wird geladen…' },
  'Save Profile': { ko: '프로필 저장', ja: 'プロファイルを保存', 'zh-Hans': '保存配置', 'zh-Hant': '儲存設定', es: 'Guardar perfil', fr: 'Enregistrer le profil', de: 'Profil speichern' },
  'Compile…': { ko: '컴파일…', ja: 'コンパイル…', 'zh-Hans': '编译…', 'zh-Hant': '編譯…', es: 'Compilar…', fr: 'Compiler…', de: 'Kompilieren…' },
  'Share / Books': { ko: '공유 / 도서 앱', ja: '共有 / ブック', 'zh-Hans': '分享 / 图书', 'zh-Hant': '分享 / 書籍', es: 'Compartir / Libros', fr: 'Partager / Livres', de: 'Teilen / Bücher' },
  Reveal: { ko: '폴더에서 보기', ja: 'Finder で表示', 'zh-Hans': '在文件夹中显示', 'zh-Hant': '在資料夾中顯示', es: 'Mostrar en carpeta', fr: 'Afficher dans le dossier', de: 'Im Ordner zeigen' },
  'Ready to compile.': { ko: '컴파일 준비 완료.', ja: 'コンパイルの準備完了。', 'zh-Hans': '已准备好编译。', 'zh-Hant': '已準備好編譯。', es: 'Listo para compilar.', fr: 'Prêt à compiler.', de: 'Bereit zum Kompilieren.' },
  'Single-document mode (open a folder for multi-chapter books).': { ko: '단일 문서 모드 (여러 장의 책은 폴더를 여세요).', ja: '単一ドキュメントモード（複数章の書籍はフォルダを開いてください）。', 'zh-Hans': '单文档模式（多章书籍请打开文件夹）。', 'zh-Hant': '單文件模式（多章書籍請開啟資料夾）。', es: 'Modo de un solo documento (abra una carpeta para libros).', fr: 'Mode document unique (ouvrez un dossier pour un livre).', de: 'Einzeldokumentmodus (Ordner für Bücher öffnen).' },
  'Compile complete': { ko: '컴파일 완료', ja: 'コンパイル完了', 'zh-Hans': '编译完成', 'zh-Hant': '編譯完成', es: 'Compilación completada', fr: 'Compilation terminée', de: 'Kompilierung abgeschlossen' },
  'Compile failed': { ko: '컴파일 실패', ja: 'コンパイル失敗', 'zh-Hans': '编译失败', 'zh-Hant': '編譯失敗', es: 'Error de compilación', fr: 'Échec de la compilation', de: 'Kompilierung fehlgeschlagen' },
  Cancelled: { ko: '취소됨', ja: 'キャンセル済み', 'zh-Hans': '已取消', 'zh-Hant': '已取消', es: 'Cancelado', fr: 'Annulé', de: 'Abgebrochen' },
  Profiles: { ko: '프로필', ja: 'プロファイル', 'zh-Hans': '配置', 'zh-Hant': '設定檔', es: 'Perfiles', fr: 'Profils', de: 'Profile' },
  'Delete Active Profile': { ko: '선택 프로필 삭제', ja: '選択中のプロファイルを削除', 'zh-Hans': '删除当前配置', 'zh-Hant': '刪除目前設定', es: 'Eliminar perfil activo', fr: 'Supprimer le profil actif', de: 'Aktives Profil löschen' },
  'Profile Name': { ko: '프로필 이름', ja: 'プロファイル名', 'zh-Hans': '配置名称', 'zh-Hant': '設定名稱', es: 'Nombre del perfil', fr: 'Nom du profil', de: 'Profilname' },
  'Style Preset': { ko: '스타일 프리셋', ja: 'スタイルプリセット', 'zh-Hans': '样式预设', 'zh-Hant': '樣式預設', es: 'Estilo predefinido', fr: 'Style prédéfini', de: 'Stilvorlage' },
  'Output File': { ko: '출력 파일명', ja: '出力ファイル名', 'zh-Hans': '输出文件名', 'zh-Hant': '輸出檔名', es: 'Archivo de salida', fr: 'Fichier de sortie', de: 'Ausgabedatei' },
  'Technical / SuperMark': { ko: '기술서 / SuperMark', ja: '技術書 / SuperMark', 'zh-Hans': '技术文档 / SuperMark', 'zh-Hant': '技術文件 / SuperMark', es: 'Técnico / SuperMark', fr: 'Technique / SuperMark', de: 'Technisch / SuperMark' },
  'Novel / Literature': { ko: '소설 / 문학', ja: '小説 / 文学', 'zh-Hans': '小说 / 文学', 'zh-Hant': '小說 / 文學', es: 'Novela / Literatura', fr: 'Roman / Littérature', de: 'Roman / Literatur' },
  'Academic / Paper': { ko: '학술 / 논문', ja: '学術 / 論文', 'zh-Hans': '学术 / 论文', 'zh-Hant': '學術 / 論文', es: 'Académico / Artículo', fr: 'Académique / Article', de: 'Akademisch / Papier' },
  'Minimal (Reader-Native)': { ko: '미니멀 (리더 기본)', ja: 'ミニマル（リーダー標準）', 'zh-Hans': '极简（阅读器原生）', 'zh-Hant': '極簡（閱讀器原生）', es: 'Minimalista (Nativo)', fr: 'Minimal (Natif)', de: 'Minimal (Reader-nativ)' },
  'EPUB 3 — Korean Stores (Ridi · Kyobo · Yes24)': { ko: 'EPUB 3 — 한국 서점 (리디·교보·예스24)', ja: 'EPUB 3 — 韓国ストア (Ridi・Kyobo・Yes24)', 'zh-Hans': 'EPUB 3 — 韩国书店 (Ridi·Kyobo·Yes24)', 'zh-Hant': 'EPUB 3 — 韓國書店 (Ridi·Kyobo·Yes24)', es: 'EPUB 3 — Tiendas de Corea (Ridi · Kyobo · Yes24)', fr: 'EPUB 3 — Librairies coréennes (Ridi · Kyobo · Yes24)', de: 'EPUB 3 — Koreanische Stores (Ridi · Kyobo · Yes24)' },
  'RTL Vertical': { ko: '세로쓰기 (RTL)', ja: '縦書き (RTL)', 'zh-Hans': '竖排 (RTL)', 'zh-Hant': '直排 (RTL)', es: 'Vertical RTL', fr: 'Vertical RTL', de: 'Vertikal RTL' },
  'PDF Header · Footer · Watermark': { ko: 'PDF 머리글 · 바닥글 · 워터마크', ja: 'PDF ヘッダー・フッター・透かし', 'zh-Hans': 'PDF 页眉 · 页脚 · 水印', 'zh-Hant': 'PDF 頁首 · 頁尾 · 浮水印', es: 'PDF Encabezado · Pie · Marca de agua', fr: 'PDF En-tête · Pied · Filigrane', de: 'PDF Kopf · Fuß · Wasserzeichen' },
  Portrait: { ko: '세로', ja: '縦向き', 'zh-Hans': '纵向', 'zh-Hant': '直向', es: 'Vertical', fr: 'Portrait', de: 'Hochformat' },
  Landscape: { ko: '가로', ja: '横向き', 'zh-Hans': '横向', 'zh-Hant': '橫向', es: 'Horizontal', fr: 'Paysage', de: 'Querformat' },
  Left: { ko: '좌', ja: '左', 'zh-Hans': '左', 'zh-Hant': '左', es: 'Izq.', fr: 'G', de: 'L' },
  Center: { ko: '중', ja: '中', 'zh-Hans': '中', 'zh-Hant': '中', es: 'Ctr.', fr: 'C', de: 'M' },
  Right: { ko: '우', ja: '右', 'zh-Hans': '右', 'zh-Hant': '右', es: 'Der.', fr: 'D', de: 'R' },
  'Hide header/footer on first page': { ko: '첫 페이지 머리글/바닥글 숨김', ja: '1ページ目のヘッダー／フッターを隠す', 'zh-Hans': '首页隐藏页眉/页脚', 'zh-Hant': '首頁隱藏頁首/頁尾', es: 'Ocultar encabezado/pie en portada', fr: 'Masquer en-tête/pied sur la 1re page', de: 'Kopf-/Fußzeile auf 1. Seite ausblenden' },
  Header: { ko: '머리글', ja: 'ヘッダー', 'zh-Hans': '页眉', 'zh-Hant': '頁首', es: 'Encabezado', fr: 'En-tête', de: 'Kopfzeile' },
  Footer: { ko: '바닥글', ja: 'フッター', 'zh-Hans': '页脚', 'zh-Hant': '頁尾', es: 'Pie de página', fr: 'Pied de page', de: 'Fußzeile' },
  Watermark: { ko: '워터마크', ja: '透かし', 'zh-Hans': '水印', 'zh-Hant': '浮水印', es: 'Marca de agua', fr: 'Filigrane', de: 'Wasserzeichen' },
  'Tokens: {bookTitle}, {title}, {page}, {pages}, {date}': { ko: '토큰: {bookTitle}, {title}, {page}, {pages}, {date}', ja: 'トークン: {bookTitle}, {title}, {page}, {pages}, {date}', 'zh-Hans': '占位符: {bookTitle}, {title}, {page}, {pages}, {date}', 'zh-Hant': '佔位符: {bookTitle}, {title}, {page}, {pages}, {date}', es: 'Variables: {bookTitle}, {title}, {page}, {pages}, {date}', fr: 'Jetons : {bookTitle}, {title}, {page}, {pages}, {date}', de: 'Platzhalter: {bookTitle}, {title}, {page}, {pages}, {date}' },
  'Contents (Binder)': { ko: '목차 구성 (바인더)', ja: '目次構成 (バインダー)', 'zh-Hans': '内容编排 (Binder)', 'zh-Hant': '內容編排 (Binder)', es: 'Contenido (Carpeta)', fr: 'Contenu (Classeur)', de: 'Inhalt (Mappe)' },
  'Sync Folder': { ko: '폴더 동기화', ja: 'フォルダ同期', 'zh-Hans': '同步文件夹', 'zh-Hant': '同步資料夾', es: 'Sincronizar carpeta', fr: 'Synchroniser', de: 'Ordner sync.' },
  'Front Matter': { ko: '앞부속', ja: '前付', 'zh-Hans': '前辅文', 'zh-Hant': '前附文', es: 'Preliminares', fr: 'Pages liminaires', de: 'Vorspann' },
  Body: { ko: '본문', ja: '本文', 'zh-Hans': '正文', 'zh-Hant': '本文', es: 'Cuerpo', fr: 'Corps', de: 'Hauptteil' },
  'Back Matter': { ko: '뒷부속', ja: '後付', 'zh-Hans': '后辅文', 'zh-Hant': '後附文', es: 'Apéndices', fr: 'Annexes', de: 'Nachspann' },
  'No files in this section.': { ko: '이 섹션에 파일이 없습니다.', ja: 'このセクションにファイルがありません。', 'zh-Hans': '此部分没有文件。', 'zh-Hant': '此區段沒有檔案。', es: 'No hay archivos en esta sección.', fr: 'Aucun fichier dans cette section.', de: 'Keine Dateien in diesem Bereich.' },
  'No files in this project.': { ko: '이 프로젝트에 파일이 없습니다.', ja: 'このプロジェクトにファイルがありません。', 'zh-Hans': '此项目中没有文件。', 'zh-Hant': '此專案中沒有檔案。', es: 'No hay archivos en este proyecto.', fr: 'Aucun fichier dans ce projet.', de: 'Keine Dateien in diesem Projekt.' },
  Part: { ko: '부 (Part)', ja: '部', 'zh-Hans': '部', 'zh-Hant': '部', es: 'Parte', fr: 'Partie', de: 'Teil' },
  Chapter: { ko: '장 (Chapter)', ja: '章', 'zh-Hans': '章', 'zh-Hant': '章', es: 'Capítulo', fr: 'Chapitre', de: 'Kapitel' },
  Scene: { ko: '장면 (Scene)', ja: 'シーン', 'zh-Hans': '场景', 'zh-Hant': '場景', es: 'Escena', fr: 'Scène', de: 'Szene' },
  Section: { ko: '절 (Section)', ja: '節', 'zh-Hans': '节', 'zh-Hant': '節', es: 'Sección', fr: 'Section', de: 'Abschnitt' },
  Appendix: { ko: '부록', ja: '付録', 'zh-Hans': '附录', 'zh-Hant': '附錄', es: 'Apéndice', fr: 'Annexe', de: 'Anhang' },
  'As-Is': { ko: '원본 그대로', ja: 'そのまま', 'zh-Hans': '保持原样', 'zh-Hant': '保持原樣', es: 'Tal cual', fr: 'Tel quel', de: 'Unverändert' },
  Layout: { ko: '레이아웃', ja: 'レイアウト', 'zh-Hans': '布局', 'zh-Hant': '版面', es: 'Diseño', fr: 'Mise en page', de: 'Layout' },
  'Check & TOC': { ko: '검수 및 목차', ja: '検査と目次', 'zh-Hans': '检查与目录', 'zh-Hant': '檢查與目錄', es: 'Revisión e índice', fr: 'Contrôle & TDM', de: 'Prüfung & IHV' },
  Device: { ko: '미리보기', ja: '端末プレビュー', 'zh-Hans': '设备预览', 'zh-Hant': '裝置預覽', es: 'Dispositivo', fr: 'Appareil', de: 'Gerät' },
  Title: { ko: '제목', ja: 'タイトル', 'zh-Hans': '标题', 'zh-Hant': '標題', es: 'Título', fr: 'Titre', de: 'Titel' },
  Subtitle: { ko: '부제', ja: 'サブタイトル', 'zh-Hans': '副标题', 'zh-Hant': '副標題', es: 'Subtítulo', fr: 'Sous-titre', de: 'Untertitel' },
  'Authors (comma-separated)': { ko: '저자 (쉼표로 구분)', ja: '著者（カンマ区切り）', 'zh-Hans': '作者（逗号分隔）', 'zh-Hant': '作者（逗號分隔）', es: 'Autores (separados por comas)', fr: 'Auteurs (séparés par virgule)', de: 'Autoren (kommagetrennt)' },
  'Language (BCP-47)': { ko: '언어 코드 (BCP-47)', ja: '言語コード (BCP-47)', 'zh-Hans': '语言代码 (BCP-47)', 'zh-Hant': '語言代碼 (BCP-47)', es: 'Idioma (BCP-47)', fr: 'Langue (BCP-47)', de: 'Sprache (BCP-47)' },
  Publisher: { ko: '출판사', ja: '出版社', 'zh-Hans': '出版社', 'zh-Hant': '出版社', es: 'Editorial', fr: 'Éditeur', de: 'Verlag' },
  'ISBN / UUID': { ko: 'ISBN / UUID', ja: 'ISBN / UUID', 'zh-Hans': 'ISBN / UUID', 'zh-Hant': 'ISBN / UUID', es: 'ISBN / UUID', fr: 'ISBN / UUID', de: 'ISBN / UUID' },
  'Rights / Copyright': { ko: '저작권', ja: '著作権', 'zh-Hans': '版权', 'zh-Hant': '版權', es: 'Derechos / Copyright', fr: 'Droits / Copyright', de: 'Rechte / Copyright' },
  'Chapter Numbering': { ko: '장 번호 패턴', ja: '章番号パターン', 'zh-Hans': '章节编号格式', 'zh-Hant': '章節編號格式', es: 'Numeración de capítulos', fr: 'Numérotation des chapitres', de: 'Kapitelnummerierung' },
  'Chapter Opening Style': { ko: '장 시작 스타일', ja: '章開始スタイル', 'zh-Hans': '章节开头样式', 'zh-Hant': '章節開頭樣式', es: 'Estilo de apertura', fr: 'Style d’ouverture', de: 'Kapitelanfangsstil' },
  Classic: { ko: '클래식', ja: 'クラシック', 'zh-Hans': '经典', 'zh-Hant': '經典', es: 'Clásico', fr: 'Classique', de: 'Klassisch' },
  Centered: { ko: '가운데 정렬', ja: '中央揃え', 'zh-Hans': '居中', 'zh-Hant': '置中', es: 'Centrado', fr: 'Centré', de: 'Zentriert' },
  'Ornamental Rule (✦)': { ko: '장식 구분 (✦)', ja: '装飾区切り (✦)', 'zh-Hans': '装饰线 (✦)', 'zh-Hant': '裝飾線 (✦)', es: 'Adorno (✦)', fr: 'Ornement (✦)', de: 'Ornament (✦)' },
  'Drop Cap': { ko: '드롭 캡', ja: 'ドロップキャップ', 'zh-Hans': '首字下沉', 'zh-Hant': '首字放大', es: 'Letra capitular', fr: 'Lettrine', de: 'Initiale' },
  'Include Cover Page': { ko: '표지 페이지 포함', ja: '表紙ページを含める', 'zh-Hans': '包含封面页', 'zh-Hant': '包含封面頁', es: 'Incluir portada', fr: 'Inclure la couverture', de: 'Coverseite einbetten' },
  'Show Revision Marks (PDF/HTML)': { ko: '개정 표시 포함 (PDF/HTML)', ja: '改訂マークを表示 (PDF/HTML)', 'zh-Hans': '显示修订标记 (PDF/HTML)', 'zh-Hant': '顯示修訂標記 (PDF/HTML)', es: 'Mostrar marcas de revisión (PDF/HTML)', fr: 'Afficher les marques de révision', de: 'Änderungsmarkierungen (PDF/HTML)' },
  'Include Title Page': { ko: '표제지 포함', ja: '扉ページを含める', 'zh-Hans': '包含扉页', 'zh-Hant': '包含書名頁', es: 'Incluir página de título', fr: 'Inclure la page de titre', de: 'Titelseite einbetten' },
  'Include Table of Contents': { ko: '목차 페이지 포함', ja: '目次ページを含める', 'zh-Hans': '包含目录页', 'zh-Hant': '包含目錄頁', es: 'Incluir índice', fr: 'Inclure la table des matières', de: 'Inhaltsverzeichnis einbetten' },
  'H1 (Chapters only)': { ko: 'H1 (장 제목만)', ja: 'H1（章タイトルのみ）', 'zh-Hans': 'H1（仅章节标题）', 'zh-Hant': 'H1（僅章節標題）', es: 'H1 (solo capítulos)', fr: 'H1 (chapitres seuls)', de: 'H1 (nur Kapitel)' },
  'H1 – H2': { ko: 'H1 – H2', ja: 'H1 – H2', 'zh-Hans': 'H1 – H2', 'zh-Hant': 'H1 – H2', es: 'H1 – H2', fr: 'H1 – H2', de: 'H1 – H2' },
  'H1 – H3 (Recommended)': { ko: 'H1 – H3 (권장)', ja: 'H1 – H3（推奨）', 'zh-Hans': 'H1 – H3（推荐）', 'zh-Hant': 'H1 – H3（建議）', es: 'H1 – H3 (recomendado)', fr: 'H1 – H3 (recommandé)', de: 'H1 – H3 (empfohlen)' },
  'Strip YAML Frontmatter': { ko: 'YAML 프론트매터 제거', ja: 'YAML フロントマターを除外', 'zh-Hans': '移除 YAML 前置元数据', 'zh-Hant': '移除 YAML 前置資料', es: 'Quitar frontmatter YAML', fr: 'Retirer le frontmatter YAML', de: 'YAML-Frontmatter entfernen' },
  'Strip HTML Comments': { ko: 'HTML 주석 제거', ja: 'HTML コメントを除外', 'zh-Hans': '移除 HTML 注释', 'zh-Hant': '移除 HTML 註解', es: 'Quitar comentarios HTML', fr: 'Retirer les commentaires HTML', de: 'HTML-Kommentare entfernen' },
  'Strip [!DRAFT] Callouts': { ko: '[!DRAFT] 콜아웃 제거', ja: '[!DRAFT] コールアウトを除外', 'zh-Hans': '移除 [!DRAFT] 标注框', 'zh-Hant': '移除 [!DRAFT] 標註框', es: 'Quitar avisos [!DRAFT]', fr: 'Retirer les encadrés [!DRAFT]', de: '[!DRAFT]-Boxen entfernen' },
  'Strip ==highlight== Markers': { ko: '==하이라이트== 기호 제거', ja: '==ハイライト== 記法を除外', 'zh-Hans': '移除 ==高亮== 标记', 'zh-Hant': '移除 ==螢光筆== 標記', es: 'Quitar marcas ==resaltado==', fr: 'Retirer les marques ==surlignage==', de: '==Hervorhebung== entfernen' },
  'Resolve [[wikilinks]] Internally': { ko: '[[위키링크]] 내부 링크로 변환', ja: '[[ウィキリンク]] を内部リンクに変換', 'zh-Hans': '内部解析 [[双链]]', 'zh-Hant': '內部解析 [[雙鏈]]', es: 'Resolver [[wikilinks]] internamente', fr: 'Résoudre les [[liens wiki]]', de: '[[Wikilinks]] intern auflösen' },
  'Expand ![[note]] Embeds': { ko: '![[노트]] 임베드 펼치기', ja: '![[ノート]] 埋め込みを展開', 'zh-Hans': '展开 ![[笔记]] 嵌入', 'zh-Hant': '展開 ![[筆記]] 嵌入', es: 'Expandir incrustaciones ![[nota]]', fr: 'Développer les inclusions ![[note]]', de: '![[Notiz]]-Einbettungen erweitern' },
  'PDF Page Size': { ko: 'PDF 용지 크기', ja: 'PDF 用紙サイズ', 'zh-Hans': 'PDF 页面大小', 'zh-Hant': 'PDF 頁面大小', es: 'Tamaño de página PDF', fr: 'Format de page PDF', de: 'PDF-Seitengröße' },
  'TOC Preview': { ko: '목차 미리보기', ja: '目次プレビュー', 'zh-Hans': '目录预览', 'zh-Hant': '目錄預覽', es: 'Vista previa del índice', fr: 'Aperçu du sommaire', de: 'IHV-Vorschau' },
  'Last build failed.': { ko: '이전 빌드 실패.', ja: '前回のビルドに失敗しました。', 'zh-Hans': '上次构建失败。', 'zh-Hant': '上次建置失敗。', es: 'La última compilación falló.', fr: 'La dernière compilation a échoué.', de: 'Letzter Build fehlgeschlagen.' },
  'Include at least one file to preview.': { ko: '미리볼 파일을 하나 이상 포함하세요.', ja: 'プレビューするファイルを1つ以上含めてください。', 'zh-Hans': '请至少包含一个文件以预览。', 'zh-Hant': '請至少包含一個檔案以預覽。', es: 'Incluya al menos un archivo para previsualizar.', fr: 'Incluez au moins un fichier pour prévisualiser.', de: 'Mindestens eine Datei für die Vorschau einbeziehen.' },
  Original: { ko: '원본 유지', ja: '元サイズ', 'zh-Hans': '原图', 'zh-Hant': '原圖', es: 'Original', fr: 'Original', de: 'Original' },
  Popup: { ko: '팝업 각주', ja: 'ポップアップ', 'zh-Hans': '弹出', 'zh-Hant': '彈出', es: 'Emergente', fr: 'Contextuel', de: 'Popup' },
  Endnotes: { ko: '미주', ja: '後注', 'zh-Hans': '尾注', 'zh-Hant': '尾註', es: 'Notas finales', fr: 'Notes de fin', de: 'Endnoten' },
  ...CORE_UI_MESSAGES,
  ...SETTINGS_AND_EXT_MESSAGES,
  ...GIT_MESSAGES,
  ...EXPORT_AND_RENDER_MESSAGES,
  ...AUTHORING_MESSAGES,
};

export const I18N_MESSAGES: Readonly<Record<string, TranslationMap>> = MESSAGES;

export function t(en: string, overrides?: Partial<Record<UiLanguage, string>>): string {
  const lang = getUiLanguage();
  if (lang === 'en') {
    return overrides?.en ?? en;
  }
  if (overrides?.[lang] !== undefined) {
    return overrides[lang] as string;
  }
  const entry = Object.prototype.hasOwnProperty.call(MESSAGES, en) ? MESSAGES[en] : undefined;
  if (entry?.[lang] !== undefined) {
    return entry[lang];
  }
  return en;
}

export function tf(en: string, vars: Record<string, string | number>): string {
  let out = t(en);
  for (const [key, value] of Object.entries(vars)) {
    out = out.replaceAll(`{${key}}`, String(value));
  }
  return out;
}
