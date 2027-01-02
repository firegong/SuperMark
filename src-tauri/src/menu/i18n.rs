//! 8-language localization table for native SuperMark desktop menus (`src-tauri/src/menu`).

pub const MENU_LANGUAGES: [&str; 8] = [
    "en", "ko", "ja", "zh-Hans", "zh-Hant", "es", "fr", "de",
];

#[derive(Clone, Copy)]
struct MenuTranslation {
    en: &'static str,
    ko: &'static str,
    ja: &'static str,
    zh_hans: &'static str,
    zh_hant: &'static str,
    es: &'static str,
    fr: &'static str,
    de: &'static str,
}

const MENU_TRANSLATIONS: &[MenuTranslation] = &[
    // App Menu
    MenuTranslation { en: "About SuperMark-Edit", ko: "SuperMark-Edit 정보", ja: "SuperMark-Edit について", zh_hans: "关于 SuperMark-Edit", zh_hant: "關於 SuperMark-Edit", es: "Acerca de SuperMark-Edit", fr: "À propos de SuperMark-Edit", de: "Über SuperMark-Edit" },
    MenuTranslation { en: "Check for Updates...", ko: "업데이트 확인...", ja: "アップデートを確認...", zh_hans: "检查更新...", zh_hant: "檢查更新...", es: "Buscar actualizaciones...", fr: "Rechercher les mises à jour...", de: "Nach Updates suchen..." },
    MenuTranslation { en: "Settings...", ko: "설정...", ja: "設定...", zh_hans: "设置...", zh_hant: "設定...", es: "Ajustes...", fr: "Réglages...", de: "Einstellungen..." },
    MenuTranslation { en: "Open settings.json...", ko: "settings.json 열기...", ja: "settings.json を開く...", zh_hans: "打开 settings.json...", zh_hant: "開啟 settings.json...", es: "Abrir settings.json...", fr: "Ouvrir settings.json...", de: "settings.json öffnen..." },
    MenuTranslation { en: "Quit SuperMark-Edit", ko: "SuperMark-Edit 종료", ja: "SuperMark-Edit を終了", zh_hans: "退出 SuperMark-Edit", zh_hant: "結束 SuperMark-Edit", es: "Salir de SuperMark-Edit", fr: "Quitter SuperMark-Edit", de: "SuperMark-Edit beenden" },

    // Top-level Menus
    MenuTranslation { en: "File", ko: "파일", ja: "ファイル", zh_hans: "文件", zh_hant: "檔案", es: "Archivo", fr: "Fichier", de: "Datei" },
    MenuTranslation { en: "Edit", ko: "편집", ja: "編集", zh_hans: "编辑", zh_hant: "編輯", es: "Edición", fr: "Édition", de: "Bearbeiten" },
    MenuTranslation { en: "Format", ko: "서식", ja: "書式", zh_hans: "格式", zh_hant: "格式", es: "Formato", fr: "Format", de: "Format" },
    MenuTranslation { en: "View", ko: "보기", ja: "表示", zh_hans: "视图", zh_hant: "檢視", es: "Ver", fr: "Affichage", de: "Ansicht" },
    MenuTranslation { en: "Go", ko: "이동", ja: "移動", zh_hans: "前往", zh_hant: "前往", es: "Ir", fr: "Aller", de: "Gehe zu" },
    MenuTranslation { en: "Extensions", ko: "확장", ja: "拡張機能", zh_hans: "扩展", zh_hant: "擴充功能", es: "Extensiones", fr: "Extensions", de: "Erweiterungen" },
    MenuTranslation { en: "Window", ko: "창", ja: "ウィンドウ", zh_hans: "窗口", zh_hant: "視窗", es: "Ventana", fr: "Fenêtre", de: "Fenster" },
    MenuTranslation { en: "Help", ko: "도움말", ja: "ヘルプ", zh_hans: "帮助", zh_hant: "說明", es: "Ayuda", fr: "Aide", de: "Hilfe" },

    // File Menu & Submenus
    MenuTranslation { en: "New", ko: "새 문서", ja: "新規", zh_hans: "新建", zh_hant: "新增", es: "Nuevo", fr: "Nouveau", de: "Neu" },
    MenuTranslation { en: "New File from Clipboard", ko: "클립보드에서 새 파일", ja: "クリップボードから新規作成", zh_hans: "从剪贴板新建文件", zh_hant: "從剪貼簿新增檔案", es: "Nuevo archivo desde portapapeles", fr: "Nouveau fichier depuis le presse-papiers", de: "Neue Datei aus Zwischenablage" },
    MenuTranslation { en: "New from Template...", ko: "템플릿에서 새로 만들기...", ja: "テンプレートから新規作成...", zh_hans: "从模板新建...", zh_hant: "從範本新增...", es: "Nuevo desde plantilla...", fr: "Nouveau depuis un modèle...", de: "Neu aus Vorlage..." },
    MenuTranslation { en: "Open...", ko: "열기...", ja: "開く...", zh_hans: "打开...", zh_hant: "開啟...", es: "Abrir...", fr: "Ouvrir...", de: "Öffnen..." },
    MenuTranslation { en: "Open Folder...", ko: "폴더 열기...", ja: "フォルダを開く...", zh_hans: "打开文件夹...", zh_hant: "開啟資料夾...", es: "Abrir carpeta...", fr: "Ouvrir un dossier...", de: "Ordner öffnen..." },
    MenuTranslation { en: "Open from Git Server...", ko: "Git 서버에서 열기...", ja: "Git サーバーから開く...", zh_hans: "从 Git 服务器打开...", zh_hant: "從 Git 伺服器開啟...", es: "Abrir desde servidor Git...", fr: "Ouvrir depuis un serveur Git...", de: "Von Git-Server öffnen..." },
    MenuTranslation { en: "Open TextBundle...", ko: "TextBundle 열기...", ja: "TextBundle を開く...", zh_hans: "打开 TextBundle...", zh_hant: "開啟 TextBundle...", es: "Abrir TextBundle...", fr: "Ouvrir TextBundle...", de: "TextBundle öffnen..." },
    MenuTranslation { en: "Auto Save", ko: "자동 저장", ja: "自動保存", zh_hans: "自动保存", zh_hant: "自動儲存", es: "Autoguardado", fr: "Enregistrement auto", de: "Automatisch speichern" },
    MenuTranslation { en: "Open Recent", ko: "최근 항목 열기", ja: "最近使った項目を開く", zh_hans: "打开最近的文件", zh_hant: "開啟最近檔案", es: "Abrir recientes", fr: "Récents", de: "Zuletzt benutzt" },
    MenuTranslation { en: "No Recent Documents", ko: "최근 문서 없음", ja: "最近の書類はありません", zh_hans: "没有最近的文档", zh_hant: "沒有最近的文件", es: "Sin documentos recientes", fr: "Aucun document récent", de: "Keine letzten Dokumente" },
    MenuTranslation { en: "Clear Menu", ko: "목록 지우기", ja: "メニューを消去", zh_hans: "清除菜单", zh_hant: "清除選單", es: "Limpiar menú", fr: "Effacer le menu", de: "Menü leeren" },
    MenuTranslation { en: "Reopen with Encoding", ko: "인코딩으로 다시 열기", ja: "エンコーディングを指定して開き直す", zh_hans: "使用编码重新打开", zh_hant: "以編碼重新開啟", es: "Reabrir con codificación", fr: "Rouvrir avec encodage", de: "Mit Codierung erneut öffnen" },
    MenuTranslation { en: "Fold Close", ko: "폴더 닫기", ja: "フォルダを閉じる", zh_hans: "关闭文件夹", zh_hant: "關閉資料夾", es: "Cerrar carpeta", fr: "Fermer le dossier", de: "Ordner schließen" },
    MenuTranslation { en: "Save", ko: "저장", ja: "保存", zh_hans: "保存", zh_hant: "儲存", es: "Guardar", fr: "Enregistrer", de: "Sichern" },
    MenuTranslation { en: "Save As...", ko: "다른 이름으로 저장...", ja: "別名で保存...", zh_hans: "另存为...", zh_hant: "另存新檔...", es: "Guardar como...", fr: "Enregistrer sous...", de: "Sichern unter..." },
    MenuTranslation { en: "Save All", ko: "모두 저장", ja: "すべて保存", zh_hans: "全部保存", zh_hant: "全部儲存", es: "Guardar todo", fr: "Tout enregistrer", de: "Alle sichern" },
    MenuTranslation { en: "Revert to Saved", ko: "저장된 상태로 되돌리기", ja: "保存した状態に戻す", zh_hans: "恢复到已保存状态", zh_hant: "回復至已儲存狀態", es: "Volver a guardado", fr: "Revenir à la version enregistrée", de: "Zur gesicherten Version zurückkehren" },
    MenuTranslation { en: "Version History", ko: "버전 기록", ja: "バージョン履歴", zh_hans: "版本历史", zh_hant: "版本紀錄", es: "Historial de versiones", fr: "Historique des versions", de: "Versionsverlauf" },
    MenuTranslation { en: "Browse Local Versions...", ko: "로컬 버전 찾아보기...", ja: "ローカルバージョンを参照...", zh_hans: "浏览本地版本...", zh_hant: "瀏覽本機版本...", es: "Explorar versiones locales...", fr: "Parcourir les versions locales...", de: "Lokale Versionen durchsuchen..." },
    MenuTranslation { en: "Delete Local Versions...", ko: "로컬 버전 삭제...", ja: "ローカルバージョンを削除...", zh_hans: "删除本地版本...", zh_hant: "刪除本機版本...", es: "Eliminar versiones locales...", fr: "Supprimer les versions locales...", de: "Lokale Versionen löschen..." },
    MenuTranslation { en: "Reveal in File Manager", ko: "파일 관리자에서 보기", ja: "ファイルマネージャーで表示", zh_hans: "在文件管理器中显示", zh_hant: "在檔案管理員中顯示", es: "Mostrar en el explorador", fr: "Afficher dans l’explorateur", de: "Im Dateimanager anzeigen" },
    MenuTranslation { en: "Copy Path", ko: "경로 복사", ja: "パスをコピー", zh_hans: "复制路径", zh_hant: "複製路徑", es: "Copiar ruta", fr: "Copier le chemin", de: "Pfad kopieren" },
    MenuTranslation { en: "Copy File Path", ko: "파일 경로 복사", ja: "ファイルパスをコピー", zh_hans: "复制文件路径", zh_hant: "複製檔案路徑", es: "Copiar ruta del archivo", fr: "Copier le chemin du fichier", de: "Dateipfad kopieren" },
    MenuTranslation { en: "Copy Folder Path", ko: "폴더 경로 복사", ja: "フォルダパスをコピー", zh_hans: "复制文件夹路径", zh_hant: "複製資料夾路徑", es: "Copiar ruta de la carpeta", fr: "Copier le chemin du dossier", de: "Ordnerpfad kopieren" },
    MenuTranslation { en: "Copy Pandoc Command", ko: "Pandoc 명령 복사", ja: "Pandoc コマンドをコピー", zh_hans: "复制 Pandoc 命令", zh_hant: "複製 Pandoc 指令", es: "Copiar comando Pandoc", fr: "Copier la commande Pandoc", de: "Pandoc-Befehl kopieren" },
    MenuTranslation { en: "Export", ko: "내보내기", ja: "書き出し", zh_hans: "导出", zh_hant: "匯出", es: "Exportar", fr: "Exporter", de: "Exportieren" },
    MenuTranslation { en: "PDF...", ko: "PDF...", ja: "PDF...", zh_hans: "PDF...", zh_hant: "PDF...", es: "PDF...", fr: "PDF...", de: "PDF..." },
    MenuTranslation { en: "PNG...", ko: "PNG...", ja: "PNG...", zh_hans: "PNG...", zh_hant: "PNG...", es: "PNG...", fr: "PNG...", de: "PNG..." },
    MenuTranslation { en: "JPG...", ko: "JPG...", ja: "JPG...", zh_hans: "JPG...", zh_hant: "JPG...", es: "JPG...", fr: "JPG...", de: "JPG..." },
    MenuTranslation { en: "HTML...", ko: "HTML...", ja: "HTML...", zh_hans: "HTML...", zh_hant: "HTML...", es: "HTML...", fr: "HTML...", de: "HTML..." },
    MenuTranslation { en: "Print...", ko: "인쇄...", ja: "プリント...", zh_hans: "打印...", zh_hant: "列印...", es: "Imprimir...", fr: "Imprimer...", de: "Drucken..." },
    MenuTranslation { en: "Exit", ko: "끝내기", ja: "終了", zh_hans: "退出", zh_hant: "離開", es: "Salir", fr: "Quitter", de: "Beenden" },

    // Edit Menu
    MenuTranslation { en: "Undo", ko: "실행 취소", ja: "取り消す", zh_hans: "撤销", zh_hant: "復原", es: "Deshacer", fr: "Annuler", de: "Widerrufen" },
    MenuTranslation { en: "Redo", ko: "다시 실행", ja: "やり直す", zh_hans: "重做", zh_hant: "重做", es: "Rehacer", fr: "Rétablir", de: "Wiederholen" },
    MenuTranslation { en: "Cut", ko: "잘라내기", ja: "切り取り", zh_hans: "剪切", zh_hant: "剪下", es: "Cortar", fr: "Couper", de: "Ausschneiden" },
    MenuTranslation { en: "Copy", ko: "복사", ja: "コピー", zh_hans: "复制", zh_hant: "複製", es: "Copiar", fr: "Copier", de: "Kopieren" },
    MenuTranslation { en: "Paste", ko: "붙여넣기", ja: "貼り付け", zh_hans: "粘贴", zh_hant: "貼上", es: "Pegar", fr: "Coller", de: "Einsetzen" },
    MenuTranslation { en: "Select All", ko: "모두 선택", ja: "すべて選択", zh_hans: "全选", zh_hant: "全選", es: "Seleccionar todo", fr: "Tout sélectionner", de: "Alles auswählen" },
    MenuTranslation { en: "Find", ko: "찾기", ja: "検索", zh_hans: "查找", zh_hant: "尋找", es: "Buscar", fr: "Rechercher", de: "Suchen" },
    MenuTranslation { en: "Find...", ko: "찾기...", ja: "検索...", zh_hans: "查找...", zh_hant: "尋找...", es: "Buscar...", fr: "Rechercher...", de: "Suchen..." },
    MenuTranslation { en: "Find and Replace...", ko: "찾기 및 바꾸기...", ja: "検索と置換...", zh_hans: "查找和替换...", zh_hant: "尋找與取代...", es: "Buscar y reemplazar...", fr: "Rechercher et remplacer...", de: "Suchen und ersetzen..." },
    MenuTranslation { en: "Find Next", ko: "다음 찾기", ja: "次を検索", zh_hans: "查找下一个", zh_hant: "尋找下一個", es: "Buscar siguiente", fr: "Rechercher le suivant", de: "Weitersuchen" },
    MenuTranslation { en: "Find Previous", ko: "이전 찾기", ja: "前を検索", zh_hans: "查找上一个", zh_hant: "尋找上一個", es: "Buscar anterior", fr: "Rechercher le précédent", de: "Rückwärts suchen" },
    MenuTranslation { en: "Use Selection for Find", ko: "선택 영역으로 찾기", ja: "選択範囲を検索に使用", zh_hans: "使用选定内容查找", zh_hant: "使用選取範圍尋找", es: "Usar selección para buscar", fr: "Rechercher la sélection", de: "Auswahl für Suche verwenden" },
    MenuTranslation { en: "Select Next Occurrence", ko: "다음 일치 항목 선택", ja: "次の一致を選択", zh_hans: "选择下一个匹配项", zh_hant: "選取下一個符合項目", es: "Seleccionar siguiente coincidencia", fr: "Sélectionner l’occurrence suivante", de: "Nächstes Vorkommen auswählen" },
    MenuTranslation { en: "Select All Occurrences", ko: "모든 일치 항목 선택", ja: "すべての一致を選択", zh_hans: "选择所有匹配项", zh_hant: "選取所有符合項目", es: "Seleccionar todas las coincidencias", fr: "Sélectionner toutes les occurrences", de: "Alle Vorkommen auswählen" },
    MenuTranslation { en: "Scroll to Selection", ko: "선택 영역으로 스크롤", ja: "選択位置にスクロール", zh_hans: "滚动到选区", zh_hant: "捲動至選取區", es: "Desplazar a la selección", fr: "Défiler vers la sélection", de: "Zur Auswahl scrollen" },
    MenuTranslation { en: "Selection & Lines", ko: "선택 및 줄", ja: "選択と行", zh_hans: "选区与行", zh_hant: "選取區與行", es: "Selección y líneas", fr: "Sélection et lignes", de: "Auswahl & Zeilen" },
    MenuTranslation { en: "Expand Selection", ko: "선택 확장", ja: "選択範囲を拡大", zh_hans: "扩展选区", zh_hant: "擴大選取範圍", es: "Ampliar selección", fr: "Étendre la sélection", de: "Auswahl erweitern" },
    MenuTranslation { en: "Shrink Selection", ko: "선택 축소", ja: "選択範囲を縮小", zh_hans: "缩小选区", zh_hant: "縮小選取範圍", es: "Reducir selección", fr: "Réduire la sélection", de: "Auswahl verkleinern" },
    MenuTranslation { en: "Select Line", ko: "줄 선택", ja: "行を選択", zh_hans: "选择行", zh_hant: "選取行", es: "Seleccionar línea", fr: "Sélectionner la ligne", de: "Zeile auswählen" },
    MenuTranslation { en: "Move Line Up", ko: "줄 위로 이동", ja: "行を上に移動", zh_hans: "上移行", zh_hant: "上移一行", es: "Mover línea arriba", fr: "Déplacer la ligne vers le haut", de: "Zeile nach oben verschieben" },
    MenuTranslation { en: "Move Line Down", ko: "줄 아래로 이동", ja: "行を下に移動", zh_hans: "下移行", zh_hant: "下移一行", es: "Mover línea abajo", fr: "Déplacer la ligne vers le bas", de: "Zeile nach unten verschieben" },
    MenuTranslation { en: "Copy Line Up", ko: "줄 위로 복사", ja: "行を上にコピー", zh_hans: "向上复制行", zh_hant: "向上複製行", es: "Copiar línea arriba", fr: "Copier la ligne vers le haut", de: "Zeile nach oben kopieren" },
    MenuTranslation { en: "Copy Line Down", ko: "줄 아래로 복사", ja: "行を下にコピー", zh_hans: "向下复制行", zh_hant: "向下複製行", es: "Copiar línea abajo", fr: "Copier la ligne vers le bas", de: "Zeile nach unten kopieren" },
    MenuTranslation { en: "Delete Line", ko: "줄 삭제", ja: "行を削除", zh_hans: "删除行", zh_hant: "刪除行", es: "Eliminar línea", fr: "Supprimer la ligne", de: "Zeile löschen" },
    MenuTranslation { en: "Insert Blank Line", ko: "빈 줄 삽입", ja: "空行を挿入", zh_hans: "插入空行", zh_hant: "插入空白行", es: "Insertar línea en blanco", fr: "Insérer une ligne vide", de: "Leerzeile einfügen" },
    MenuTranslation { en: "Split Line", ko: "줄 나누기", ja: "行を分割", zh_hans: "拆分行", zh_hant: "分割行", es: "Dividir línea", fr: "Scinder la ligne", de: "Zeile teilen" },
    MenuTranslation { en: "Indent More", ko: "들여쓰기", ja: "インデント増", zh_hans: "增加缩进", zh_hant: "增加縮排", es: "Aumentar sangría", fr: "Augmenter le retrait", de: "Einzug vergrößern" },
    MenuTranslation { en: "Indent Less", ko: "내어쓰기", ja: "インデント減", zh_hans: "减少缩进", zh_hant: "減少縮排", es: "Disminuir sangría", fr: "Diminuer le retrait", de: "Einzug verkleinern" },
    MenuTranslation { en: "Toggle Line Comment", ko: "줄 주석 토글", ja: "行コメントを切り替え", zh_hans: "切换行注释", zh_hant: "切換行註解", es: "Alternar comentario de línea", fr: "Commenter/décommenter la ligne", de: "Zeilenkommentar umschalten" },
    MenuTranslation { en: "Toggle Block Comment", ko: "블록 주석 토글", ja: "ブロックコメントを切り替え", zh_hans: "切换块注释", zh_hant: "切換區塊註解", es: "Alternar comentario de bloque", fr: "Commenter/décommenter le bloc", de: "Blockkommentar umschalten" },
    MenuTranslation { en: "Format Document", ko: "문서 서식 지정", ja: "ドキュメントをフォーマット", zh_hans: "格式化文档", zh_hant: "格式化文件", es: "Formatear documento", fr: "Mettre en forme le document", de: "Dokument formatieren" },
    MenuTranslation { en: "Font", ko: "글꼴", ja: "フォント", zh_hans: "字体", zh_hant: "字型", es: "Fuente", fr: "Police", de: "Schrift" },
    MenuTranslation { en: "Customize Font...", ko: "글꼴 사용자 지정...", ja: "フォントをカスタマイズ...", zh_hans: "自定义字体...", zh_hant: "自訂字型...", es: "Personalizar fuente...", fr: "Personnaliser la police...", de: "Schrift anpassen..." },
    MenuTranslation { en: "Bigger", ko: "크게", ja: "大きく", zh_hans: "增大", zh_hant: "放大", es: "Más grande", fr: "Plus grand", de: "Größer" },
    MenuTranslation { en: "Smaller", ko: "작게", ja: "小さく", zh_hans: "减小", zh_hant: "縮小", es: "Más pequeño", fr: "Plus petit", de: "Kleiner" },
    MenuTranslation { en: "Reset Font Size", ko: "글꼴 크기 초기화", ja: "フォントサイズをリセット", zh_hans: "重置字体大小", zh_hant: "重設字型大小", es: "Restablecer tamaño de fuente", fr: "Réinitialiser la taille", de: "Schriftgröße zurücksetzen" },
    MenuTranslation { en: "Table of Contents", ko: "목차", ja: "目次", zh_hans: "目录", zh_hant: "目錄", es: "Tabla de contenido", fr: "Table des matières", de: "Inhaltsverzeichnis" },
    MenuTranslation { en: "Show Table of Contents", ko: "목차 보기", ja: "目次を表示", zh_hans: "显示目录", zh_hant: "顯示目錄", es: "Mostrar tabla de contenido", fr: "Afficher la table des matières", de: "Inhaltsverzeichnis anzeigen" },
    MenuTranslation { en: "Select Previous Section", ko: "이전 섹션 선택", ja: "前のセクションを選択", zh_hans: "选择上一节", zh_hant: "選取上一節", es: "Seleccionar sección anterior", fr: "Sélectionner la section précédente", de: "Vorherigen Abschnitt auswählen" },
    MenuTranslation { en: "Select Next Section", ko: "다음 섹션 선택", ja: "次のセクションを選択", zh_hans: "选择下一节", zh_hant: "選取下一節", es: "Seleccionar siguiente sección", fr: "Sélectionner la section suivante", de: "Nächsten Abschnitt auswählen" },
    MenuTranslation { en: "Toggle Read Only Mode", ko: "읽기 전용 모드 토글", ja: "読み取り専用モードを切り替え", zh_hans: "切换只读模式", zh_hant: "切換唯讀模式", es: "Alternar modo solo lectura", fr: "Basculer en mode lecture seule", de: "Schreibschutz umschalten" },
    MenuTranslation { en: "Statistics...", ko: "통계...", ja: "統計...", zh_hans: "统计...", zh_hant: "統計...", es: "Estadísticas...", fr: "Statistiques...", de: "Statistik..." },

    // Format Menu
    MenuTranslation { en: "Headings", ko: "제목", ja: "見出し", zh_hans: "标题", zh_hant: "標題", es: "Encabezados", fr: "Titres", de: "Überschriften" },
    MenuTranslation { en: "Heading 1", ko: "제목 1", ja: "見出し 1", zh_hans: "标题 1", zh_hant: "標題 1", es: "Encabezado 1", fr: "Titre 1", de: "Überschrift 1" },
    MenuTranslation { en: "Heading 2", ko: "제목 2", ja: "見出し 2", zh_hans: "标题 2", zh_hant: "標題 2", es: "Encabezado 2", fr: "Titre 2", de: "Überschrift 2" },
    MenuTranslation { en: "Heading 3", ko: "제목 3", ja: "見出し 3", zh_hans: "标题 3", zh_hant: "標題 3", es: "Encabezado 3", fr: "Titre 3", de: "Überschrift 3" },
    MenuTranslation { en: "Heading 4", ko: "제목 4", ja: "見出し 4", zh_hans: "标题 4", zh_hant: "標題 4", es: "Encabezado 4", fr: "Titre 4", de: "Überschrift 4" },
    MenuTranslation { en: "Heading 5", ko: "제목 5", ja: "見出し 5", zh_hans: "标题 5", zh_hant: "標題 5", es: "Encabezado 5", fr: "Titre 5", de: "Überschrift 5" },
    MenuTranslation { en: "Heading 6", ko: "제목 6", ja: "見出し 6", zh_hans: "标题 6", zh_hant: "標題 6", es: "Encabezado 6", fr: "Titre 6", de: "Überschrift 6" },
    MenuTranslation { en: "Text", ko: "텍스트", ja: "テキスト", zh_hans: "文本", zh_hant: "文字", es: "Texto", fr: "Texte", de: "Text" },
    MenuTranslation { en: "Subscript", ko: "아래 첨자", ja: "下付き文字", zh_hans: "下标", zh_hant: "下標", es: "Subíndice", fr: "Indice", de: "Tiefgestellt" },
    MenuTranslation { en: "Superscript", ko: "위 첨자", ja: "上付き文字", zh_hans: "上标", zh_hant: "上標", es: "Superíndice", fr: "Exposant", de: "Hochgestellt" },
    MenuTranslation { en: "Highlight", ko: "강조", ja: "ハイライト", zh_hans: "高亮", zh_hant: "螢光標記", es: "Resaltar", fr: "Surligner", de: "Hervorheben" },
    MenuTranslation { en: "Underline", ko: "밑줄", ja: "下線", zh_hans: "下划线", zh_hant: "底線", es: "Subrayado", fr: "Souligner", de: "Unterstreichen" },
    MenuTranslation { en: "Blocks", ko: "블록", ja: "ブロック", zh_hans: "区块", zh_hant: "區塊", es: "Bloques", fr: "Blocs", de: "Blöcke" },
    MenuTranslation { en: "Callout", ko: "콜아웃", ja: "コールアウト", zh_hans: "提示框", zh_hant: "提示框", es: "Aviso", fr: "Encadré", de: "Hinweisbox" },
    MenuTranslation { en: "Fenced Div", ko: "펜스 Div", ja: "フェンス Div", zh_hans: "围栏 Div", zh_hant: "圍欄 Div", es: "Div delimitado", fr: "Div délimité", de: "Geklammerter Div" },
    MenuTranslation { en: "Tab Set", ko: "탭 세트", ja: "タブセット", zh_hans: "选项卡组", zh_hant: "分頁群組", es: "Conjunto de pestañas", fr: "Jeu d’onglets", de: "Tab-Gruppe" },
    MenuTranslation { en: "Page Break", ko: "페이지 나누기", ja: "改ページ", zh_hans: "分页符", zh_hant: "分頁符號", es: "Salto de página", fr: "Saut de page", de: "Seitenumbruch" },
    MenuTranslation { en: "Links", ko: "링크", ja: "リンク", zh_hans: "链接", zh_hant: "連結", es: "Enlaces", fr: "Liens", de: "Links" },
    MenuTranslation { en: "Wikilink", ko: "위키링크", ja: "Wikiリンク", zh_hans: "Wiki 链接", zh_hant: "Wiki 連結", es: "Enlace wiki", fr: "Lien wiki", de: "Wikilink" },
    MenuTranslation { en: "Footnote", ko: "각주", ja: "脚注", zh_hans: "脚注", zh_hant: "腳註", es: "Nota al pie", fr: "Note de bas de page", de: "Fußnote" },
    MenuTranslation { en: "Cross Reference", ko: "상호 참조", ja: "相互参照", zh_hans: "交叉引用", zh_hant: "交互參照", es: "Referencia cruzada", fr: "Renvoi", de: "Querverweis" },
    MenuTranslation { en: "Advanced", ko: "고급", ja: "高度", zh_hans: "高级", zh_hant: "進階", es: "Avanzado", fr: "Avancé", de: "Erweitert" },
    MenuTranslation { en: "Variable Substitution", ko: "변수 치환", ja: "変数置換", zh_hans: "变量替换", zh_hant: "變數替換", es: "Sustitución de variables", fr: "Substitution de variable", de: "Variablenersetzung" },
    MenuTranslation { en: "File Inclusion", ko: "파일 포함", ja: "ファイル読み込み", zh_hans: "文件包含", zh_hant: "檔案包含", es: "Inclusión de archivos", fr: "Inclusion de fichier", de: "Dateieinbindung" },
    MenuTranslation { en: "Keyboard Key", ko: "키보드 키", ja: "キーボードキー", zh_hans: "键盘按键", zh_hant: "鍵盤按鍵", es: "Tecla de teclado", fr: "Touche clavier", de: "Tastaturtaste" },
    MenuTranslation { en: "Execution Chunk", ko: "실행 청크", ja: "実行チャンク", zh_hans: "可执行代码块", zh_hant: "可執行程式碼區塊", es: "Bloque ejecutable", fr: "Bloc exécutable", de: "Ausführbarer Block" },
    MenuTranslation { en: "Diagram Chunk", ko: "다이어그램 청크", ja: "図表チャンク", zh_hans: "图表代码块", zh_hant: "圖表程式碼區塊", es: "Bloque de diagrama", fr: "Bloc de diagramme", de: "Diagramm-Block" },
    MenuTranslation { en: "Math Numbering", ko: "수식 번호 매기기", ja: "数式番号付け", zh_hans: "公式编号", zh_hant: "公式編號", es: "Numeración matemática", fr: "Numérotation mathématique", de: "Formelnummerierung" },
    MenuTranslation { en: "Definition List", ko: "정의 목록", ja: "定義リスト", zh_hans: "定义列表", zh_hant: "定義清單", es: "Lista de definiciones", fr: "Liste de définitions", de: "Definitionsliste" },
    MenuTranslation { en: "Bold", ko: "굵게", ja: "太字", zh_hans: "加粗", zh_hant: "粗體", es: "Negrita", fr: "Gras", de: "Fett" },
    MenuTranslation { en: "Italic", ko: "기울임꼴", ja: "斜体", zh_hans: "斜体", zh_hant: "斜體", es: "Cursiva", fr: "Italique", de: "Kursiv" },
    MenuTranslation { en: "Strikethrough", ko: "취소선", ja: "取り消し線", zh_hans: "删除线", zh_hant: "刪除線", es: "Tachado", fr: "Barré", de: "Durchgestrichen" },
    MenuTranslation { en: "Bullet List", ko: "글머리 기호 목록", ja: "箇条書き", zh_hans: "无序列表", zh_hant: "項目符號清單", es: "Lista con viñetas", fr: "Liste à puces", de: "Aufzählung" },
    MenuTranslation { en: "Numbered List", ko: "번호 매기기 목록", ja: "番号付きリスト", zh_hans: "有序列表", zh_hant: "編號清單", es: "Lista numerada", fr: "Liste numérotée", de: "Nummerierte Liste" },
    MenuTranslation { en: "Todo List", ko: "할 일 목록", ja: "チェックリスト", zh_hans: "待办列表", zh_hant: "待辦事項清單", es: "Lista de tareas", fr: "Liste de tâches", de: "Aufgabenliste" },
    MenuTranslation { en: "Inline Code", ko: "인라인 코드", ja: "インラインコード", zh_hans: "行内代码", zh_hant: "行內程式碼", es: "Código en línea", fr: "Code en ligne", de: "Inline-Code" },
    MenuTranslation { en: "Code Block", ko: "코드 블록", ja: "コードブロック", zh_hans: "代码块", zh_hant: "程式碼區塊", es: "Bloque de código", fr: "Bloc de code", de: "Codeblock" },
    MenuTranslation { en: "Inline Math", ko: "인라인 수식", ja: "インライン数式", zh_hans: "行内公式", zh_hant: "行內公式", es: "Fórmula en línea", fr: "Formule en ligne", de: "Inline-Formel" },
    MenuTranslation { en: "Math Block", ko: "수식 블록", ja: "数式ブロック", zh_hans: "公式块", zh_hant: "公式區塊", es: "Bloque de fórmula", fr: "Bloc de formule", de: "Formelblock" },
    MenuTranslation { en: "Blockquote", ko: "인용 블록", ja: "引用ブロック", zh_hans: "引用块", zh_hant: "引用區塊", es: "Cita en bloque", fr: "Citation", de: "Blockzitat" },
    MenuTranslation { en: "Insert Hyperlink", ko: "하이퍼링크 삽입", ja: "ハイパーリンクを挿入", zh_hans: "插入超链接", zh_hant: "插入超連結", es: "Insertar hipervínculo", fr: "Insérer un lien", de: "Hyperlink einfügen" },
    MenuTranslation { en: "Insert Image", ko: "이미지 삽입", ja: "画像を挿入", zh_hans: "插入图片", zh_hant: "插入圖片", es: "Insertar imagen", fr: "Insérer une image", de: "Bild einfügen" },
    MenuTranslation { en: "Insert Table", ko: "표 삽입", ja: "表を挿入", zh_hans: "插入表格", zh_hant: "插入表格", es: "Insertar tabla", fr: "Insérer un tableau", de: "Tabelle einfügen" },
    MenuTranslation { en: "Horizontal Rule", ko: "가로 구분선", ja: "水平線", zh_hans: "分隔线", zh_hant: "分隔線", es: "Línea horizontal", fr: "Ligne horizontale", de: "Horizontale Linie" },

    // View Menu
    MenuTranslation { en: "Edit", ko: "편집", ja: "編集", zh_hans: "编辑", zh_hant: "編輯", es: "Editar", fr: "Édition", de: "Bearbeiten" },
    MenuTranslation { en: "Preview", ko: "미리보기", ja: "プレビュー", zh_hans: "预览", zh_hant: "預覽", es: "Vista previa", fr: "Aperçu", de: "Vorschau" },
    MenuTranslation { en: "Split View", ko: "분할 보기", ja: "分割表示", zh_hans: "分栏视图", zh_hant: "分割檢視", es: "Vista dividida", fr: "Vue scindée", de: "Geteilte Ansicht" },
    MenuTranslation { en: "Markdown Parser", ko: "마크다운 파서", ja: "Markdown パーサー", zh_hans: "Markdown 解析器", zh_hant: "Markdown 解析器", es: "Analizador Markdown", fr: "Parseur Markdown", de: "Markdown-Parser" },
    MenuTranslation { en: "Sync Preview Scroll", ko: "미리보기 스크롤 동기화", ja: "プレビュースクロールを同期", zh_hans: "同步预览滚动", zh_hant: "同步預覽捲動", es: "Sincronizar desplazamiento", fr: "Synchroniser le défilement", de: "Vorschau-Scrollen synchronisieren" },
    MenuTranslation { en: "Copy Preview HTML", ko: "미리보기 HTML 복사", ja: "プレビュー HTML をコピー", zh_hans: "复制预览 HTML", zh_hant: "複製預覽 HTML", es: "Copiar HTML de vista previa", fr: "Copier le HTML de l’aperçu", de: "Vorschau-HTML kopieren" },
    MenuTranslation { en: "Slide Preview", ko: "슬라이드 미리보기", ja: "スライドプレビュー", zh_hans: "幻灯片预览", zh_hant: "投影片預覽", es: "Vista previa de diapositivas", fr: "Aperçu diaporama", de: "Folienvorschau" },
    MenuTranslation { en: "Document Statistics", ko: "문서 통계", ja: "文書統計", zh_hans: "文档统计", zh_hant: "文件統計", es: "Estadísticas del documento", fr: "Statistiques du document", de: "Dokumentstatistik" },
    MenuTranslation { en: "Knowledge Graph...", ko: "지식 그래프...", ja: "ナレッジグラフ...", zh_hans: "知识图谱...", zh_hant: "知識圖譜...", es: "Grafo de conocimiento...", fr: "Graphe de connaissances...", de: "Wissensgraph..." },
    MenuTranslation { en: "Toggle Reference Note Pane", ko: "참조 노트 패널 토글", ja: "参照ノートペインを切り替え", zh_hans: "切换参考笔记面板", zh_hant: "切換參考筆記面板", es: "Alternar panel de nota de referencia", fr: "Afficher/masquer le panneau de référence", de: "Referenznotiz-Bereich umschalten" },
    MenuTranslation { en: "Workspace Link & Asset Check...", ko: "작업 폴더 링크·리소스 검사...", ja: "ワークスペースのリンク・アセット検査...", zh_hans: "工作区链接与资源检查...", zh_hant: "工作區連結與資源檢查...", es: "Comprobar enlaces y recursos...", fr: "Vérifier les liens et ressources...", de: "Links & Ressourcen prüfen..." },
    MenuTranslation { en: "Toggle Line Numbers", ko: "줄 번호 토글", ja: "行番号を切り替え", zh_hans: "切换行号", zh_hant: "切換行號", es: "Alternar números de línea", fr: "Afficher/masquer les numéros de ligne", de: "Zeilennummern umschalten" },
    MenuTranslation { en: "Toggle Active Line Indicator", ko: "현재 줄 표시 토글", ja: "現在行の強調を切り替え", zh_hans: "切换当前行高亮", zh_hant: "切換目前行標示", es: "Alternar indicador de línea activa", fr: "Surlignage de la ligne active", de: "Aktive Zeile hervorheben" },
    MenuTranslation { en: "Toggle Line Wrapping", ko: "자동 줄 바꿈 토글", ja: "行の折り返しを切り替え", zh_hans: "切换自动换行", zh_hant: "切換自動換行", es: "Alternar ajuste de línea", fr: "Retour automatique à la ligne", de: "Zeilenumbruch umschalten" },
    MenuTranslation { en: "Toggle Invisible Characters", ko: "보이지 않는 문자 토글", ja: "不可視文字を切り替え", zh_hans: "切换不可见字符", zh_hant: "切換不可見字元", es: "Alternar caracteres invisibles", fr: "Afficher les caractères invisibles", de: "Unsichtbare Zeichen umschalten" },
    MenuTranslation { en: "Toggle Typewriter Mode", ko: "타자기 모드 토글", ja: "タイプライターモードを切り替え", zh_hans: "切换打字机模式", zh_hant: "切換打字機模式", es: "Alternar modo máquina de escribir", fr: "Mode machine à écrire", de: "Schreibmaschinenmodus" },
    MenuTranslation { en: "Toggle Focus Mode", ko: "집중 모드 토글", ja: "フォーカスモードを切り替え", zh_hans: "切换专注模式", zh_hant: "切換專注模式", es: "Alternar modo enfoque", fr: "Mode concentration", de: "Fokusmodus" },
    MenuTranslation { en: "Light Mode", ko: "라이트 모드", ja: "ライトモード", zh_hans: "浅色模式", zh_hant: "淺色模式", es: "Modo claro", fr: "Mode clair", de: "Heller Modus" },
    MenuTranslation { en: "Dark Mode", ko: "다크 모드", ja: "ダークモード", zh_hans: "深色模式", zh_hant: "深色模式", es: "Modo oscuro", fr: "Mode sombre", de: "Dunkler Modus" },
    MenuTranslation { en: "Zoom In", ko: "확대", ja: "拡大", zh_hans: "放大", zh_hant: "放大", es: "Acercar", fr: "Zoom avant", de: "Vergrößern" },
    MenuTranslation { en: "Zoom Out", ko: "축소", ja: "縮小", zh_hans: "缩小", zh_hant: "縮小", es: "Alejar", fr: "Zoom arrière", de: "Verkleinern" },
    MenuTranslation { en: "Actual Size", ko: "실제 크기", ja: "実際のサイズ", zh_hans: "实际大小", zh_hant: "實際大小", es: "Tamaño real", fr: "Taille réelle", de: "Originalgröße" },
    MenuTranslation { en: "Toggle Full Screen", ko: "전체 화면 토글", ja: "フルスクリーン切り替え", zh_hans: "切换全屏", zh_hant: "切換全螢幕", es: "Alternar pantalla completa", fr: "Plein écran", de: "Vollbild umschalten" },
    MenuTranslation { en: "Toggle Sidebar", ko: "사이드바 토글", ja: "サイドバーを切り替え", zh_hans: "切换侧边栏", zh_hant: "切換側邊欄", es: "Alternar barra lateral", fr: "Afficher/masquer la barre latérale", de: "Seitenleiste umschalten" },
    MenuTranslation { en: "Line Endings", ko: "줄바꿈 방식", ja: "改行コード", zh_hans: "换行符", zh_hant: "換行符號", es: "Fines de línea", fr: "Fins de ligne", de: "Zeilenenden" },

    // Go Menu
    MenuTranslation { en: "Go Back", ko: "뒤로 이동", ja: "戻る", zh_hans: "返回", zh_hant: "返回", es: "Atrás", fr: "Retour", de: "Zurück" },
    MenuTranslation { en: "Go to Line...", ko: "줄 번호로 이동...", ja: "行へ移動...", zh_hans: "跳转到行...", zh_hant: "移至行...", es: "Ir a la línea...", fr: "Aller à la ligne...", de: "Zu Zeile gehen..." },
    MenuTranslation { en: "Go to Header...", ko: "제목으로 이동...", ja: "見出しへ移動...", zh_hans: "跳转到标题...", zh_hant: "移至標題...", es: "Ir al encabezado...", fr: "Aller au titre...", de: "Zu Überschrift gehen..." },
    MenuTranslation { en: "Previous Section", ko: "이전 섹션", ja: "前のセクション", zh_hans: "上一节", zh_hant: "上一節", es: "Sección anterior", fr: "Section précédente", de: "Vorheriger Abschnitt" },
    MenuTranslation { en: "Next Section", ko: "다음 섹션", ja: "次のセクション", zh_hans: "下一节", zh_hant: "下一節", es: "Siguiente sección", fr: "Section suivante", de: "Nächster Abschnitt" },

    // Extensions Menu
    MenuTranslation { en: "Manage Theme...", ko: "테마 관리...", ja: "テーマ管理...", zh_hans: "管理主题...", zh_hant: "管理主題...", es: "Gestionar temas...", fr: "Gérer les thèmes...", de: "Themes verwalten..." },
    MenuTranslation { en: "Manage Parsers...", ko: "파서 관리...", ja: "パーサー管理...", zh_hans: "管理解析器...", zh_hant: "管理解析器...", es: "Gestionar analizadores...", fr: "Gérer les parseurs...", de: "Parser verwalten..." },
    MenuTranslation { en: "Manage Exporters...", ko: "내보내기 도구 관리...", ja: "エクスポーター管理...", zh_hans: "管理导出器...", zh_hant: "管理匯出工具...", es: "Gestionar exportadores...", fr: "Gérer les exportateurs...", de: "Exporter verwalten..." },
    MenuTranslation { en: "Install Extension from URL...", ko: "URL에서 확장 설치...", ja: "URL から拡張機能をインストール...", zh_hans: "从 URL 安装扩展...", zh_hant: "從 URL 安裝擴充功能...", es: "Instalar extensión desde URL...", fr: "Installer une extension depuis une URL...", de: "Erweiterung per URL installieren..." },
    MenuTranslation { en: "Open Extensions Folder", ko: "확장 폴더 열기", ja: "拡張機能フォルダを開く", zh_hans: "打开扩展文件夹", zh_hant: "開啟擴充功能資料夾", es: "Abrir carpeta de extensiones", fr: "Ouvrir le dossier des extensions", de: "Erweiterungsordner öffnen" },
    MenuTranslation { en: "Reload Extensions", ko: "확장 다시 불러오기", ja: "拡張機能を再読み込み", zh_hans: "重新加载扩展", zh_hant: "重新載入擴充功能", es: "Recargar extensiones", fr: "Recharger les extensions", de: "Erweiterungen neu laden" },

    // Window Menu
    MenuTranslation { en: "Minimize", ko: "최소화", ja: "最小化", zh_hans: "最小化", zh_hant: "最小化", es: "Minimizar", fr: "Réduire", de: "Minimieren" },
    MenuTranslation { en: "Zoom", ko: "확대/축소", ja: "ズーム", zh_hans: "缩放", zh_hant: "縮放", es: "Zoom", fr: "Zoom", de: "Zoomen" },
    MenuTranslation { en: "Toggle Float on Top", ko: "항상 위에 표시 토글", ja: "常に最前面に表示を切り替え", zh_hans: "切换窗口置顶", zh_hant: "切換視窗置頂", es: "Alternar siempre visible", fr: "Toujours au premier plan", de: "Immer im Vordergrund" },
    MenuTranslation { en: "Bring All to Front", ko: "모두 앞으로 가져오기", ja: "すべてを手前に移動", zh_hans: "前置全部窗口", zh_hant: "將此程式所有視窗移至最前", es: "Traer todo al frente", fr: "Tout amener au premier plan", de: "Alle nach vorne bringen" },

    // Help Menu
    MenuTranslation { en: "User Manual...", ko: "사용자 매뉴얼...", ja: "ユーザーマニュアル...", zh_hans: "用户手册...", zh_hant: "使用手冊...", es: "Manual de usuario...", fr: "Manuel d’utilisation...", de: "Benutzerhandbuch..." },
    MenuTranslation { en: "SuperMark-Edit Home Page", ko: "SuperMark-Edit 홈페이지", ja: "SuperMark-Edit ホームページ", zh_hans: "SuperMark-Edit 主页", zh_hant: "SuperMark-Edit 首頁", es: "Página principal de SuperMark-Edit", fr: "Site web de SuperMark-Edit", de: "SuperMark-Edit-Webseite" },
    MenuTranslation { en: "Version History & Releases", ko: "버전 기록 및 릴리즈", ja: "更新履歴とリリース", zh_hans: "版本历史与发布", zh_hant: "版本紀錄與發佈", es: "Historial de versiones", fr: "Historique des versions", de: "Versionsverlauf & Releases" },
    MenuTranslation { en: "Report an Issue...", ko: "문제 보고...", ja: "問題を報告...", zh_hans: "报告问题...", zh_hant: "回報問題...", es: "Informar de un problema...", fr: "Signaler un problème...", de: "Problem melden..." },
    MenuTranslation { en: "Licenses...", ko: "라이선스...", ja: "ライセンス...", zh_hans: "许可证...", zh_hant: "授權條款...", es: "Licencias...", fr: "Licences...", de: "Lizenzen..." },
];

pub fn has_menu_translation(key: &str) -> bool {
    MENU_TRANSLATIONS.iter().any(|item| item.en == key)
}

pub fn translate_menu(lang: &str, key: &'static str) -> &'static str {
    if lang == "en" {
        return key;
    }
    if let Some(entry) = MENU_TRANSLATIONS.iter().find(|item| item.en == key) {
        match lang {
            "ko" => entry.ko,
            "ja" => entry.ja,
            "zh-Hans" => entry.zh_hans,
            "zh-Hant" => entry.zh_hant,
            "es" => entry.es,
            "fr" => entry.fr,
            "de" => entry.de,
            _ => entry.en,
        }
    } else {
        key
    }
}

pub fn active_menu_language() -> &'static str {
    let settings = crate::settings::SettingsManager::new().load_user_settings();
    crate::settings::resolve_ui_language(&settings.language)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn has_hangul(text: &str) -> bool {
        text.chars().any(|c| ('\u{AC00}'..='\u{D7AF}').contains(&c))
    }

    #[test]
    fn every_menu_translation_covers_all_8_languages_without_hangul_leak() {
        assert!(MENU_TRANSLATIONS.len() >= 100);
        for item in MENU_TRANSLATIONS {
            for lang in MENU_LANGUAGES {
                let translated = translate_menu(lang, item.en);
                assert!(!translated.trim().is_empty(), "empty translation for '{}' in {}", item.en, lang);
                if lang != "ko" {
                    assert!(
                        !has_hangul(translated),
                        "Hangul leaked into '{}' for key '{}': {}",
                        lang,
                        item.en,
                        translated
                    );
                }
            }
        }
    }
}
