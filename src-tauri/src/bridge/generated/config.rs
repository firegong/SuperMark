//
//  config.rs
//
//  Generated using https://github.com/microsoft/ts-gyb
//
//  Don't modify this file manually, it's auto generated.
//
//  To make changes, edit template files under /packages/core-editor/src/@codegen

use super::shared_types::*;

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EditorLocalizable {
  pub control_character: String,
  pub folded_lines: String,
  pub unfolded_lines: String,
  pub folded_code: String,
  pub unfold: String,
  pub fold_line: String,
  pub unfold_line: String,
  pub preview_button_title: String,
  pub close_button_title: String,
  pub cmd_click_to_follow: String,
  pub cmd_click_to_toggle_todo: String,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EditorConfig {
  pub host: EditorHost,
  pub text: String,
  pub font_face: WebFontFace,
  pub invisibles_behavior: EditorInvisiblesBehavior,
  pub tab_key_behavior: Option<i64>,
  pub localizable: Option<EditorLocalizable>,
  pub auto_character_pairs: bool,
  pub image_paste_folder: Option<String>,
  pub indent_behavior: EditorIndentBehavior,
  pub undo_grouping_interval: Option<f64>,
  pub header_font_size_diffs: Option<Vec<f64>>,
  pub visible_whitespace_character: Option<String>,
  pub visible_line_break_character: Option<String>,
  pub search_normalizers: Option<std::collections::HashMap<String, String>>,
  pub theme: String,
  pub font_size: f64,
  pub show_line_numbers: bool,
  pub show_active_line_indicator: bool,
  pub read_only_mode: bool,
  pub typewriter_mode: bool,
  pub focus_mode: bool,
  pub line_wrapping: bool,
  pub line_height: f64,
  pub suggest_while_typing: bool,
  pub standard_directories: std::collections::HashMap<String, String>,
  pub runtime_info: Option<RuntimeInfo>,
  pub default_line_break: Option<String>,
  pub indent_unit: Option<String>,
  pub smart_quotes_enabled: bool,
}

