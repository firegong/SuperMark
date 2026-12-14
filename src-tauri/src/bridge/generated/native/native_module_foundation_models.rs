//
//  NativeModuleFoundationModels.rs
//
//  Generated using https://github.com/microsoft/ts-gyb
//
//  Don't modify this file manually, it's auto generated.
//
//  To make changes, edit template files under /packages/core-editor/src/@codegen

use serde_json::Value;
#[allow(unused_imports)]
use super::shared_types::*;

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)]
pub struct LanguageModelSampling {
  pub greedy: Option<bool>,
  pub top_k: Option<i64>,
  pub top_p: Option<f64>,
  pub seed: Option<u64>,
}

#[allow(non_snake_case, dead_code)]
pub trait NativeModuleFoundationModels: Send + Sync {
    fn availability(&self, model_name: String) -> String;
    fn createSession(&self, model_name: String, instructions: Option<String>) -> Option<String>;
    fn isResponding(&self, session_id: Option<String>) -> bool;
    fn respondTo(&self, session_id: Option<String>, prompt: String, options: Option<serde_json::Value>) -> String;
    fn streamResponseTo(&self, session_id: Option<String>, stream_id: String, prompt: String, options: Option<serde_json::Value>);
}

#[allow(dead_code)]
pub struct NativeBridgeFoundationModels<T: NativeModuleFoundationModels> {
    module: T,
}

#[allow(non_snake_case, dead_code)]
impl<T: NativeModuleFoundationModels> NativeBridgeFoundationModels<T> {
    pub const NAME: &'static str = "foundationModels";

    pub fn new(module: T) -> Self {
        Self { module }
    }

    pub fn invoke(&self, method: &str, parameters: &Value) -> Result<Value, String> {
        let _ = parameters;
        match method {
            "availability" => {
                let parameter_modelName: String = serde_json::from_value(
                    parameters.get("modelName").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'modelName': {e}"))?;
                let result = self.module.availability(parameter_modelName);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "createSession" => {
                let parameter_modelName: String = serde_json::from_value(
                    parameters.get("modelName").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'modelName': {e}"))?;
                let parameter_instructions: Option<String> = serde_json::from_value(
                    parameters.get("instructions").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'instructions': {e}"))?;
                let result = self.module.createSession(parameter_modelName, parameter_instructions);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "isResponding" => {
                let parameter_sessionID: Option<String> = serde_json::from_value(
                    parameters.get("sessionID").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'sessionID': {e}"))?;
                let result = self.module.isResponding(parameter_sessionID);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "respondTo" => {
                let parameter_sessionID: Option<String> = serde_json::from_value(
                    parameters.get("sessionID").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'sessionID': {e}"))?;
                let parameter_prompt: String = serde_json::from_value(
                    parameters.get("prompt").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'prompt': {e}"))?;
                let parameter_options: Option<serde_json::Value> = serde_json::from_value(
                    parameters.get("options").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'options': {e}"))?;
                let result = self.module.respondTo(parameter_sessionID, parameter_prompt, parameter_options);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }
            "streamResponseTo" => {
                let parameter_sessionID: Option<String> = serde_json::from_value(
                    parameters.get("sessionID").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'sessionID': {e}"))?;
                let parameter_streamID: String = serde_json::from_value(
                    parameters.get("streamID").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'streamID': {e}"))?;
                let parameter_prompt: String = serde_json::from_value(
                    parameters.get("prompt").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'prompt': {e}"))?;
                let parameter_options: Option<serde_json::Value> = serde_json::from_value(
                    parameters.get("options").cloned().unwrap_or(Value::Null)
                ).map_err(|e| format!("Failed to decode parameter 'options': {e}"))?;
                self.module.streamResponseTo(parameter_sessionID, parameter_streamID, parameter_prompt, parameter_options);
                Ok(Value::Null)
            }
            _ => Err(format!("Unknown method on {}: {method}", Self::NAME)),
        }
    }
}
