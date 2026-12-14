//
//  NativeModuleCompletion.rs
//
//  Generated using https://github.com/microsoft/ts-gyb
//
//  Don't modify this file manually, it's auto generated.
//
//  To make changes, edit template files under /packages/core-editor/src/@codegen

use serde_json::Value;
#[allow(unused_imports)]
use super::shared_types::*;

#[allow(non_snake_case, dead_code)]
pub trait NativeModuleCompletion: Send + Sync {
    fn requestCompletions(&self, anchor: TextTokenizeAnchor, full_text: Option<String>, user_initiated: bool);
    fn commitCompletion(&self, insert: Option<String>);
    fn cancelCompletion(&self);
    fn selectPrevious(&self);
    fn selectNext(&self);
    fn selectTop(&self);
    fn selectBottom(&self);
}

#[allow(dead_code)]
pub struct NativeBridgeCompletion<T: NativeModuleCompletion> {
    module: T,
}

#[allow(non_snake_case, dead_code)]
impl<T: NativeModuleCompletion> NativeBridgeCompletion<T> {
    pub const NAME: &'static str = "completion";

    pub fn new(module: T) -> Self {
        Self { module }
    }

    pub fn invoke(&self, method: &str, parameters: &Value) -> Result<Value, String> {
        let _ = parameters;
        match method {
            "requestCompletions" => {
                let parameter_anchor: TextTokenizeAnchor = serde_json::from_value(
                    parameters.get("anchor").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'anchor': {e}"))?;
                let parameter_fullText: Option<String> = serde_json::from_value(
                    parameters.get("fullText").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'fullText': {e}"))?;
                let parameter_userInitiated: bool = serde_json::from_value(
                    parameters.get("userInitiated").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'userInitiated': {e}"))?;
                self.module.requestCompletions(parameter_anchor, parameter_fullText, parameter_userInitiated);
                Ok(Value::Null)
            }
            "commitCompletion" => {
                let parameter_insert: Option<String> = serde_json::from_value(
                    parameters.get("insert").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'insert': {e}"))?;
                self.module.commitCompletion(parameter_insert);
                Ok(Value::Null)
            }
            "cancelCompletion" => {
                self.module.cancelCompletion();
                Ok(Value::Null)
            }
            "selectPrevious" => {
                self.module.selectPrevious();
                Ok(Value::Null)
            }
            "selectNext" => {
                self.module.selectNext();
                Ok(Value::Null)
            }
            "selectTop" => {
                self.module.selectTop();
                Ok(Value::Null)
            }
            "selectBottom" => {
                self.module.selectBottom();
                Ok(Value::Null)
            }
            _ => Err(format!("Unknown method on {}: {method}", Self::NAME)),
        }
    }
}
