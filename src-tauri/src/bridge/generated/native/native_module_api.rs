//
//  NativeModuleAPI.rs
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
pub enum NativeModuleAPIOpenDocumentTarget {
  #[serde(rename = "automatic")]
  Automatic,
  #[serde(rename = "window")]
  Window,
  #[serde(rename = "tab")]
  Tab,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, PartialEq, Eq)]
#[allow(dead_code)]
pub enum OpenPanelOptionsMembersSelectionTypeType {
  #[serde(rename = "files")]
  Files,
  #[serde(rename = "directories")]
  Directories,
  #[serde(rename = "both")]
  Both,
}

#[allow(non_snake_case, dead_code)]
pub trait NativeModuleAPI: Send + Sync {
    fn openDocument(&self, path: String, target: Option<NativeModuleAPIOpenDocumentTarget>) -> bool;
    fn saveDocument(&self) -> bool;
    fn closeDocument(&self) -> bool;
    fn recentDocumentPaths(&self) -> Vec<String>;
    fn addMainMenuItems(&self, items: Vec<super::super::MenuItem>);
    fn showContextMenu(&self, items: Vec<super::super::MenuItem>, location: serde_json::Value, highlighted_index: Option<i64>);
    fn showAlert(&self, title: Option<String>, message: Option<String>, buttons: Option<Vec<String>>) -> i64;
    fn showTextBox(&self, title: Option<String>, placeholder: Option<String>, default_value: Option<String>) -> Option<String>;
    fn showOpenPanel(&self, options: serde_json::Value) -> Option<Vec<String>>;
    fn showSavePanel(&self, options: serde_json::Value) -> bool;
    fn showPrintPanel(&self, options: serde_json::Value) -> bool;
    fn runService(&self, name: String, input: Option<String>) -> bool;
    fn openFile(&self, path: String) -> bool;
    fn createFile(&self, options: serde_json::Value) -> bool;
    fn deleteFile(&self, path: String) -> bool;
    fn moveFile(&self, options: serde_json::Value) -> bool;
    fn revealFile(&self, path: Option<String>) -> bool;
    fn listFiles(&self, path: String) -> Option<Vec<String>>;
    fn getFileContent(&self, path: Option<String>) -> Option<String>;
    fn getFileObject(&self, path: Option<String>) -> Option<String>;
    fn getFileInfo(&self, path: Option<String>) -> Option<String>;
    fn getFileVersions(&self) -> Option<String>;
    fn getFileVersionContent(&self, id: String) -> Option<String>;
    fn restoreFileVersion(&self, id: String) -> bool;
    fn deleteLocalFileVersions(&self, ids: Vec<String>) -> bool;
    fn getPasteboardItems(&self) -> Option<String>;
    fn getPasteboardString(&self) -> Option<String>;
    fn terminateApp(&self);
    fn relaunchApp(&self);
    fn playSystemBeep(&self);
}

#[allow(dead_code)]
pub struct NativeBridgeAPI<T: NativeModuleAPI> {
    module: T,
}

#[allow(non_snake_case, dead_code)]
impl<T: NativeModuleAPI> NativeBridgeAPI<T> {
    pub const NAME: &'static str = "api";

    pub fn new(module: T) -> Self {
        Self { module }
    }

    pub fn invoke(&self, method: &str, parameters: &Value) -> Result<Value, String> {
        let _ = parameters;
        match method {
            "openDocument" => {
                let parameter_path: String = serde_json::from_value(
                    parameters.get("path").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'path': {e}"))?;
                let parameter_target: Option<NativeModuleAPIOpenDocumentTarget> = serde_json::from_value(
                    parameters.get("target").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'target': {e}"))?;
                let result = self.module.openDocument(parameter_path, parameter_target);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "saveDocument" => {
                let result = self.module.saveDocument();
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "closeDocument" => {
                let result = self.module.closeDocument();
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "recentDocumentPaths" => {
                let result = self.module.recentDocumentPaths();
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "addMainMenuItems" => {
                let parameter_items: Vec<super::super::MenuItem> = serde_json::from_value(
                    parameters.get("items").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'items': {e}"))?;
                self.module.addMainMenuItems(parameter_items);
                Ok(Value::Null)
            }
            "showContextMenu" => {
                let parameter_items: Vec<super::super::MenuItem> = serde_json::from_value(
                    parameters.get("items").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'items': {e}"))?;
                let parameter_location: serde_json::Value = serde_json::from_value(
                    parameters.get("location").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'location': {e}"))?;
                let parameter_highlightedIndex: Option<i64> = serde_json::from_value(
                    parameters.get("highlightedIndex").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'highlightedIndex': {e}"))?;
                self.module.showContextMenu(parameter_items, parameter_location, parameter_highlightedIndex);
                Ok(Value::Null)
            }
            "showAlert" => {
                let parameter_title: Option<String> = serde_json::from_value(
                    parameters.get("title").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'title': {e}"))?;
                let parameter_message: Option<String> = serde_json::from_value(
                    parameters.get("message").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'message': {e}"))?;
                let parameter_buttons: Option<Vec<String>> = serde_json::from_value(
                    parameters.get("buttons").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'buttons': {e}"))?;
                let result = self.module.showAlert(parameter_title, parameter_message, parameter_buttons);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "showTextBox" => {
                let parameter_title: Option<String> = serde_json::from_value(
                    parameters.get("title").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'title': {e}"))?;
                let parameter_placeholder: Option<String> = serde_json::from_value(
                    parameters.get("placeholder").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'placeholder': {e}"))?;
                let parameter_defaultValue: Option<String> = serde_json::from_value(
                    parameters.get("defaultValue").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'defaultValue': {e}"))?;
                let result = self.module.showTextBox(parameter_title, parameter_placeholder, parameter_defaultValue);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "showOpenPanel" => {
                let parameter_options: serde_json::Value = serde_json::from_value(
                    parameters.get("options").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'options': {e}"))?;
                let result = self.module.showOpenPanel(parameter_options);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "showSavePanel" => {
                let parameter_options: serde_json::Value = serde_json::from_value(
                    parameters.get("options").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'options': {e}"))?;
                let result = self.module.showSavePanel(parameter_options);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "showPrintPanel" => {
                let parameter_options: serde_json::Value = serde_json::from_value(
                    parameters.get("options").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'options': {e}"))?;
                let result = self.module.showPrintPanel(parameter_options);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "runService" => {
                let parameter_name: String = serde_json::from_value(
                    parameters.get("name").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'name': {e}"))?;
                let parameter_input: Option<String> = serde_json::from_value(
                    parameters.get("input").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'input': {e}"))?;
                let result = self.module.runService(parameter_name, parameter_input);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "openFile" => {
                let parameter_path: String = serde_json::from_value(
                    parameters.get("path").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'path': {e}"))?;
                let result = self.module.openFile(parameter_path);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "createFile" => {
                let parameter_options: serde_json::Value = serde_json::from_value(
                    parameters.get("options").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'options': {e}"))?;
                let result = self.module.createFile(parameter_options);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "deleteFile" => {
                let parameter_path: String = serde_json::from_value(
                    parameters.get("path").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'path': {e}"))?;
                let result = self.module.deleteFile(parameter_path);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "moveFile" => {
                let parameter_options: serde_json::Value = serde_json::from_value(
                    parameters.get("options").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'options': {e}"))?;
                let result = self.module.moveFile(parameter_options);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "revealFile" => {
                let parameter_path: Option<String> = serde_json::from_value(
                    parameters.get("path").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'path': {e}"))?;
                let result = self.module.revealFile(parameter_path);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "listFiles" => {
                let parameter_path: String = serde_json::from_value(
                    parameters.get("path").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'path': {e}"))?;
                let result = self.module.listFiles(parameter_path);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "getFileContent" => {
                let parameter_path: Option<String> = serde_json::from_value(
                    parameters.get("path").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'path': {e}"))?;
                let result = self.module.getFileContent(parameter_path);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "getFileObject" => {
                let parameter_path: Option<String> = serde_json::from_value(
                    parameters.get("path").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'path': {e}"))?;
                let result = self.module.getFileObject(parameter_path);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "getFileInfo" => {
                let parameter_path: Option<String> = serde_json::from_value(
                    parameters.get("path").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'path': {e}"))?;
                let result = self.module.getFileInfo(parameter_path);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "getFileVersions" => {
                let result = self.module.getFileVersions();
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "getFileVersionContent" => {
                let parameter_id: String = serde_json::from_value(
                    parameters.get("id").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'id': {e}"))?;
                let result = self.module.getFileVersionContent(parameter_id);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "restoreFileVersion" => {
                let parameter_id: String = serde_json::from_value(
                    parameters.get("id").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'id': {e}"))?;
                let result = self.module.restoreFileVersion(parameter_id);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "deleteLocalFileVersions" => {
                let parameter_ids: Vec<String> = serde_json::from_value(
                    parameters.get("ids").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'ids': {e}"))?;
                let result = self.module.deleteLocalFileVersions(parameter_ids);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "getPasteboardItems" => {
                let result = self.module.getPasteboardItems();
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "getPasteboardString" => {
                let result = self.module.getPasteboardString();
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "terminateApp" => {
                self.module.terminateApp();
                Ok(Value::Null)
            }
            "relaunchApp" => {
                self.module.relaunchApp();
                Ok(Value::Null)
            }
            "playSystemBeep" => {
                self.module.playSystemBeep();
                Ok(Value::Null)
            }
            _ => Err(format!("Unknown method on {}: {method}", Self::NAME)),
        }
    }
}
