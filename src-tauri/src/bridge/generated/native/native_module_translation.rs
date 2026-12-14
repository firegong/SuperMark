//
//  NativeModuleTranslation.rs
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
pub trait NativeModuleTranslation: Send + Sync {
    fn translate(&self, text: String, from: Option<String>, to: Option<String>) -> String;
}

#[allow(dead_code)]
pub struct NativeBridgeTranslation<T: NativeModuleTranslation> {
    module: T,
}

#[allow(non_snake_case, dead_code)]
impl<T: NativeModuleTranslation> NativeBridgeTranslation<T> {
    pub const NAME: &'static str = "translation";

    pub fn new(module: T) -> Self {
        Self { module }
    }

    pub fn invoke(&self, method: &str, parameters: &Value) -> Result<Value, String> {
        let _ = parameters;
        match method {
            "translate" => {
                let parameter_text: String = serde_json::from_value(
                    parameters.get("text").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'text': {e}"))?;
                let parameter_from: Option<String> = serde_json::from_value(
                    parameters.get("from").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'from': {e}"))?;
                let parameter_to: Option<String> = serde_json::from_value(
                    parameters.get("to").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'to': {e}"))?;
                let result = self.module.translate(parameter_text, parameter_from, parameter_to);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            _ => Err(format!("Unknown method on {}: {method}", Self::NAME)),
        }
    }
}
