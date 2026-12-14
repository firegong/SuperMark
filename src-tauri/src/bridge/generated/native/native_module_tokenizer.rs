//
//  NativeModuleTokenizer.rs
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
pub trait NativeModuleTokenizer: Send + Sync {
    fn tokenize(&self, anchor: TextTokenizeAnchor) -> serde_json::Map<String, serde_json::Value>;
    fn moveWordBackward(&self, anchor: TextTokenizeAnchor) -> i64;
    fn moveWordForward(&self, anchor: TextTokenizeAnchor) -> i64;
}

#[allow(dead_code)]
pub struct NativeBridgeTokenizer<T: NativeModuleTokenizer> {
    module: T,
}

#[allow(non_snake_case, dead_code)]
impl<T: NativeModuleTokenizer> NativeBridgeTokenizer<T> {
    pub const NAME: &'static str = "tokenizer";

    pub fn new(module: T) -> Self {
        Self { module }
    }

    pub fn invoke(&self, method: &str, parameters: &Value) -> Result<Value, String> {
        let _ = parameters;
        match method {
            "tokenize" => {
                let parameter_anchor: TextTokenizeAnchor = serde_json::from_value(
                    parameters.get("anchor").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'anchor': {e}"))?;
                let result = self.module.tokenize(parameter_anchor);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "moveWordBackward" => {
                let parameter_anchor: TextTokenizeAnchor = serde_json::from_value(
                    parameters.get("anchor").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'anchor': {e}"))?;
                let result = self.module.moveWordBackward(parameter_anchor);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "moveWordForward" => {
                let parameter_anchor: TextTokenizeAnchor = serde_json::from_value(
                    parameters.get("anchor").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'anchor': {e}"))?;
                let result = self.module.moveWordForward(parameter_anchor);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            _ => Err(format!("Unknown method on {}: {method}", Self::NAME)),
        }
    }
}
