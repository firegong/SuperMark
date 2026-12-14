//
//  NativeModuleSecretStorage.rs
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
pub trait NativeModuleSecretStorage: Send + Sync {
    fn has(&self, capability: Option<String>, key: String) -> String;
    fn get(&self, capability: Option<String>, key: String) -> String;
    fn set(&self, capability: Option<String>, key: String, value: String) -> String;
    fn delete(&self, capability: Option<String>, key: String) -> String;
}

#[allow(dead_code)]
pub struct NativeBridgeSecretStorage<T: NativeModuleSecretStorage> {
    module: T,
}

#[allow(non_snake_case, dead_code)]
impl<T: NativeModuleSecretStorage> NativeBridgeSecretStorage<T> {
    pub const NAME: &'static str = "secretStorage";

    pub fn new(module: T) -> Self {
        Self { module }
    }

    pub fn invoke(&self, method: &str, parameters: &Value) -> Result<Value, String> {
        let _ = parameters;
        match method {
            "has" => {
                let parameter_capability: Option<String> = serde_json::from_value(
                    parameters.get("capability").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'capability': {e}"))?;
                let parameter_key: String = serde_json::from_value(
                    parameters.get("key").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'key': {e}"))?;
                let result = self.module.has(parameter_capability, parameter_key);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "get" => {
                let parameter_capability: Option<String> = serde_json::from_value(
                    parameters.get("capability").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'capability': {e}"))?;
                let parameter_key: String = serde_json::from_value(
                    parameters.get("key").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'key': {e}"))?;
                let result = self.module.get(parameter_capability, parameter_key);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "set" => {
                let parameter_capability: Option<String> = serde_json::from_value(
                    parameters.get("capability").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'capability': {e}"))?;
                let parameter_key: String = serde_json::from_value(
                    parameters.get("key").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'key': {e}"))?;
                let parameter_value: String = serde_json::from_value(
                    parameters.get("value").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'value': {e}"))?;
                let result = self.module.set(parameter_capability, parameter_key, parameter_value);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "delete" => {
                let parameter_capability: Option<String> = serde_json::from_value(
                    parameters.get("capability").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'capability': {e}"))?;
                let parameter_key: String = serde_json::from_value(
                    parameters.get("key").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'key': {e}"))?;
                let result = self.module.delete(parameter_capability, parameter_key);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            _ => Err(format!("Unknown method on {}: {method}", Self::NAME)),
        }
    }
}
