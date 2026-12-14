//
//  NativeModuleCore.rs
//
//  Generated using https://github.com/microsoft/ts-gyb
//
//  Don't modify this file manually, it's auto generated.
//
//  To make changes, edit template files under /packages/core-editor/src/@codegen

use serde_json::Value;
#[allow(unused_imports)]
use super::shared_types::*;

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, PartialEq, Eq)]
#[allow(dead_code)]
pub enum NativeModuleCoreNotifyWindowResizeMethod {
  #[serde(rename = "to")]
  To,
  #[serde(rename = "by")]
  By,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, PartialEq, Eq)]
#[allow(dead_code)]
pub enum NativeModuleCoreNotifyWindowMoveMethod {
  #[serde(rename = "to")]
  To,
  #[serde(rename = "by")]
  By,
}

#[allow(non_snake_case, dead_code)]
pub trait NativeModuleCore: Send + Sync {
    fn notifyWindowDidLoad(&self);
    fn notifyWindowResize(&self, method: NativeModuleCoreNotifyWindowResizeMethod, width: f64, height: f64);
    fn notifyWindowMove(&self, method: NativeModuleCoreNotifyWindowMoveMethod, x: f64, y: f64);
    fn notifyWindowClose(&self);
    fn notifyEditorDidBecomeIdle(&self);
    fn notifyBackgroundColorDidChange(&self, color: i64, alpha: f64);
    fn notifyViewportScaleDidChange(&self);
    fn notifyViewDidUpdate(&self, content_edited: bool, composition_ended: bool, is_dirty: bool, selected_line_column: super::super::LineColumnInfo);
    fn notifyContentHeightDidChange(&self, bottom_panel_height: f64);
    fn notifyContentOffsetDidChange(&self);
    fn notifyCompositionEnded(&self, selected_line_column: super::super::LineColumnInfo);
    fn notifyLinkClicked(&self, link: String);
    fn notifyLightWarning(&self);
}

#[allow(dead_code)]
pub struct NativeBridgeCore<T: NativeModuleCore> {
    module: T,
}

#[allow(non_snake_case, dead_code)]
impl<T: NativeModuleCore> NativeBridgeCore<T> {
    pub const NAME: &'static str = "core";

    pub fn new(module: T) -> Self {
        Self { module }
    }

    pub fn invoke(&self, method: &str, parameters: &Value) -> Result<Value, String> {
        let _ = parameters;
        match method {
            "notifyWindowDidLoad" => {
                self.module.notifyWindowDidLoad();
                Ok(Value::Null)
            }
            "notifyWindowResize" => {
                let parameter_method: NativeModuleCoreNotifyWindowResizeMethod = serde_json::from_value(
                    parameters.get("method").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'method': {e}"))?;
                let parameter_width: f64 = serde_json::from_value(
                    parameters.get("width").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'width': {e}"))?;
                let parameter_height: f64 = serde_json::from_value(
                    parameters.get("height").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'height': {e}"))?;
                self.module.notifyWindowResize(parameter_method, parameter_width, parameter_height);
                Ok(Value::Null)
            }
            "notifyWindowMove" => {
                let parameter_method: NativeModuleCoreNotifyWindowMoveMethod = serde_json::from_value(
                    parameters.get("method").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'method': {e}"))?;
                let parameter_x: f64 = serde_json::from_value(
                    parameters.get("x").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'x': {e}"))?;
                let parameter_y: f64 = serde_json::from_value(
                    parameters.get("y").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'y': {e}"))?;
                self.module.notifyWindowMove(parameter_method, parameter_x, parameter_y);
                Ok(Value::Null)
            }
            "notifyWindowClose" => {
                self.module.notifyWindowClose();
                Ok(Value::Null)
            }
            "notifyEditorDidBecomeIdle" => {
                self.module.notifyEditorDidBecomeIdle();
                Ok(Value::Null)
            }
            "notifyBackgroundColorDidChange" => {
                let parameter_color: i64 = serde_json::from_value(
                    parameters.get("color").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'color': {e}"))?;
                let parameter_alpha: f64 = serde_json::from_value(
                    parameters.get("alpha").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'alpha': {e}"))?;
                self.module.notifyBackgroundColorDidChange(parameter_color, parameter_alpha);
                Ok(Value::Null)
            }
            "notifyViewportScaleDidChange" => {
                self.module.notifyViewportScaleDidChange();
                Ok(Value::Null)
            }
            "notifyViewDidUpdate" => {
                let parameter_contentEdited: bool = serde_json::from_value(
                    parameters.get("contentEdited").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'contentEdited': {e}"))?;
                let parameter_compositionEnded: bool = serde_json::from_value(
                    parameters.get("compositionEnded").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'compositionEnded': {e}"))?;
                let parameter_isDirty: bool = serde_json::from_value(
                    parameters.get("isDirty").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'isDirty': {e}"))?;
                let parameter_selectedLineColumn: super::super::LineColumnInfo = serde_json::from_value(
                    parameters.get("selectedLineColumn").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'selectedLineColumn': {e}"))?;
                self.module.notifyViewDidUpdate(parameter_contentEdited, parameter_compositionEnded, parameter_isDirty, parameter_selectedLineColumn);
                Ok(Value::Null)
            }
            "notifyContentHeightDidChange" => {
                let parameter_bottomPanelHeight: f64 = serde_json::from_value(
                    parameters.get("bottomPanelHeight").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'bottomPanelHeight': {e}"))?;
                self.module.notifyContentHeightDidChange(parameter_bottomPanelHeight);
                Ok(Value::Null)
            }
            "notifyContentOffsetDidChange" => {
                self.module.notifyContentOffsetDidChange();
                Ok(Value::Null)
            }
            "notifyCompositionEnded" => {
                let parameter_selectedLineColumn: super::super::LineColumnInfo = serde_json::from_value(
                    parameters.get("selectedLineColumn").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'selectedLineColumn': {e}"))?;
                self.module.notifyCompositionEnded(parameter_selectedLineColumn);
                Ok(Value::Null)
            }
            "notifyLinkClicked" => {
                let parameter_link: String = serde_json::from_value(
                    parameters.get("link").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'link': {e}"))?;
                self.module.notifyLinkClicked(parameter_link);
                Ok(Value::Null)
            }
            "notifyLightWarning" => {
                self.module.notifyLightWarning();
                Ok(Value::Null)
            }
            _ => Err(format!("Unknown method on {}: {method}", Self::NAME)),
        }
    }
}
