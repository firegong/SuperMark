//
//  shared_types.rs
//
//  Generated using https://github.com/microsoft/ts-gyb
//
//  Don't modify this file manually, it's auto generated.
//
//  To make changes, edit template files under /packages/core-editor/src/@codegen

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, PartialEq, Eq)]
#[allow(dead_code)]
pub enum EditorHost {
  #[serde(rename = "mainApp")]
  MainApp,
  #[serde(rename = "quicklook")]
  Quicklook,
}

/// Font face attributes to control the font styles.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)]
pub struct WebFontFace {
  pub family: String,
  pub weight: Option<String>,
  pub style: Option<String>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, PartialEq, Eq)]
#[allow(dead_code)]
pub enum EditorInvisiblesBehavior {
  #[serde(rename = "never")]
  Never,
  #[serde(rename = "selection")]
  Selection,
  #[serde(rename = "trailing")]
  Trailing,
  #[serde(rename = "always")]
  Always,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, PartialEq, Eq)]
#[allow(dead_code)]
pub enum EditorIndentBehavior {
  #[serde(rename = "never")]
  Never,
  #[serde(rename = "paragraph")]
  Paragraph,
  #[serde(rename = "line")]
  Line,
}

/// Information about the runtime.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)]
pub struct RuntimeInfo {
  /// Application version, such as `1.0`.
  pub app_version: String,
  /// Application build number, such as `100`.
  pub app_build: String,
  /// Operating system version, such as `15.0`.
  pub os_version: String,
  /// WebKit version, such as `620.1.16`.
  pub webkit_version: String,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)]
pub struct SelectionRange {
  pub anchor: i64,
  pub head: i64,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)]
pub struct TextTokenizeAnchor {
  pub text: String,
  pub pos: i64,
  pub offset: i64,
}
