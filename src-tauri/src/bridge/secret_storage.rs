use base64::Engine as _;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

const LEGACY_PLAINTEXT_FILE: &str = "secrets.json";
const PROTECTED_STORE_FILE: &str = "secrets.protected.json";
#[cfg_attr(not(all(target_os = "macos", not(test))), allow(dead_code))]
const KEYCHAIN_SERVICE: &str = "app.supermark.edit.secrets";

trait SecretProtector: Send + Sync {
    fn protect(&self, key: &str, plain: &[u8]) -> Result<String, String>;
    fn unprotect(&self, key: &str, token: &str) -> Result<Vec<u8>, String>;
}

struct OsSecretProtector {
    data_dir: PathBuf,
}

impl OsSecretProtector {
    fn new(data_dir: PathBuf) -> Self {
        Self { data_dir }
    }

    #[cfg(target_os = "windows")]
    fn dpapi_protect(plain: &[u8]) -> Result<String, String> {
        use windows::Win32::Foundation::{LocalFree, HLOCAL};
        use windows::Win32::Security::Cryptography::{
            CryptProtectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
        };
        use windows_core::PCWSTR;

        let input = CRYPT_INTEGER_BLOB {
            cbData: u32::try_from(plain.len()).map_err(|_| "Secret too large".to_string())?,
            pbData: plain.as_ptr().cast_mut(),
        };
        let mut output = CRYPT_INTEGER_BLOB::default();
        unsafe {
            CryptProtectData(
                &input,
                PCWSTR::null(),
                None,
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
            .map_err(|e| e.to_string())?;
            let slice = std::slice::from_raw_parts(output.pbData, output.cbData as usize);
            let encoded = base64::engine::general_purpose::STANDARD.encode(slice);
            let _ = LocalFree(Some(HLOCAL(output.pbData.cast())));
            Ok(format!("dpapi:{encoded}"))
        }
    }

    #[cfg(target_os = "windows")]
    fn dpapi_unprotect(token: &str) -> Result<Vec<u8>, String> {
        use windows::Win32::Foundation::{LocalFree, HLOCAL};
        use windows::Win32::Security::Cryptography::{
            CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
        };

        let payload = token
            .strip_prefix("dpapi:")
            .ok_or_else(|| "Unsupported secret envelope".to_string())?;
        let raw = base64::engine::general_purpose::STANDARD
            .decode(payload)
            .map_err(|e| e.to_string())?;
        let input = CRYPT_INTEGER_BLOB {
            cbData: u32::try_from(raw.len()).map_err(|_| "Secret too large".to_string())?,
            pbData: raw.as_ptr().cast_mut(),
        };
        let mut output = CRYPT_INTEGER_BLOB::default();
        unsafe {
            CryptUnprotectData(
                &input,
                None,
                None,
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
            .map_err(|e| e.to_string())?;
            let plain = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
            let _ = LocalFree(Some(HLOCAL(output.pbData.cast())));
            Ok(plain)
        }
    }

    #[cfg(all(target_os = "macos", not(test)))]
    fn keychain_protect(account: &str, plain: &[u8]) -> Result<String, String> {
        let hex_val: String = plain.iter().map(|b| format!("{b:02x}")).collect();
        let status = std::process::Command::new("/usr/bin/security")
            .args([
                "add-generic-password",
                "-s",
                KEYCHAIN_SERVICE,
                "-a",
                account,
                "-w",
                &hex_val,
                "-U",
            ])
            .status()
            .map_err(|e| e.to_string())?;
        if status.success() {
            Ok("keychain:v1".to_string())
        } else {
            Err("macOS Keychain write failed".to_string())
        }
    }

    #[cfg(all(target_os = "macos", not(test)))]
    fn keychain_unprotect(account: &str) -> Result<Vec<u8>, String> {
        let output = std::process::Command::new("/usr/bin/security")
            .args([
                "find-generic-password",
                "-s",
                KEYCHAIN_SERVICE,
                "-a",
                account,
                "-w",
            ])
            .output()
            .map_err(|e| e.to_string())?;
        if !output.status.success() {
            return Err("macOS Keychain read failed".to_string());
        }
        let hex = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if hex.len() % 2 != 0 {
            return Err("Corrupted hex secret".to_string());
        }
        (0..hex.len())
            .step_by(2)
            .map(|i| u8::from_str_radix(&hex[i..i + 2], 16).map_err(|e| e.to_string()))
            .collect()
    }

    /// Keyed SHA-256 stream envelope for platforms without DPAPI or when Keychain is unavailable.
    fn local_key(&self) -> [u8; 32] {
        let mut hasher = Sha256::new();
        hasher.update(b"supermark.secret.v1:");
        hasher.update(self.data_dir.to_string_lossy().as_bytes());
        if let Ok(user) = std::env::var("USER").or_else(|_| std::env::var("USERNAME")) {
            hasher.update(user.as_bytes());
        }
        hasher.finalize().into()
    }

    fn xor_stream(key: &[u8; 32], nonce: &[u8; 16], data: &[u8]) -> Vec<u8> {
        let mut out = Vec::with_capacity(data.len());
        let mut block_idx: u64 = 0;
        for chunk in data.chunks(32) {
            let mut hasher = Sha256::new();
            hasher.update(key);
            hasher.update(nonce);
            hasher.update(block_idx.to_le_bytes());
            let pad: [u8; 32] = hasher.finalize().into();
            for (b, k) in chunk.iter().zip(pad.iter()) {
                out.push(b ^ k);
            }
            block_idx += 1;
        }
        out
    }

    fn sealed_protect(&self, key_name: &str, plain: &[u8]) -> String {
        let mut nonce_hasher = Sha256::new();
        nonce_hasher.update(key_name.as_bytes());
        nonce_hasher.update(plain);
        let nonce_digest: [u8; 32] = nonce_hasher.finalize().into();
        let mut nonce = [0u8; 16];
        nonce.copy_from_slice(&nonce_digest[..16]);

        let master = self.local_key();
        let cipher = Self::xor_stream(&master, &nonce, plain);
        let mut combined = Vec::with_capacity(16 + cipher.len());
        combined.extend_from_slice(&nonce);
        combined.extend_from_slice(&cipher);
        let encoded = base64::engine::general_purpose::STANDARD.encode(combined);
        format!("sealed:{encoded}")
    }

    fn sealed_unprotect(&self, token: &str) -> Result<Vec<u8>, String> {
        let payload = token
            .strip_prefix("sealed:")
            .ok_or_else(|| "Unsupported secret token".to_string())?;
        let combined = base64::engine::general_purpose::STANDARD
            .decode(payload)
            .map_err(|e| e.to_string())?;
        if combined.len() < 16 {
            return Err("Corrupted secret envelope".to_string());
        }
        let mut nonce = [0u8; 16];
        nonce.copy_from_slice(&combined[..16]);
        let master = self.local_key();
        Ok(Self::xor_stream(&master, &nonce, &combined[16..]))
    }
}

impl SecretProtector for OsSecretProtector {
    fn protect(&self, key: &str, plain: &[u8]) -> Result<String, String> {
        #[cfg(target_os = "windows")]
        {
            let _ = key;
            Self::dpapi_protect(plain)
        }
        #[cfg(not(target_os = "windows"))]
        {
            #[cfg(all(target_os = "macos", not(test)))]
            if let Ok(token) = Self::keychain_protect(key, plain) {
                return Ok(token);
            }
            Ok(self.sealed_protect(key, plain))
        }
    }

    fn unprotect(&self, key: &str, token: &str) -> Result<Vec<u8>, String> {
        #[cfg(target_os = "windows")]
        if token.starts_with("dpapi:") {
            return Self::dpapi_unprotect(token);
        }
        #[cfg(all(target_os = "macos", not(test)))]
        if token == "keychain:v1" {
            return Self::keychain_unprotect(key);
        }
        #[cfg(not(all(target_os = "macos", not(test))))]
        let _ = key;
        self.sealed_unprotect(token)
    }
}

/// Provides persistent secret storage for `MarkEdit.secretStorage` (`NativeModuleSecretStorage`),
/// protecting secrets using Windows DPAPI / macOS Keychain (or sealed envelopes) and migrating any
/// legacy plaintext `secrets.json` automatically on first load.
pub struct SecretStorageManager {
    protected_file: PathBuf,
    legacy_plaintext_file: PathBuf,
    protector: OsSecretProtector,
    cache: Mutex<HashMap<String, String>>,
}

impl SecretStorageManager {
    pub fn new(data_dir: impl Into<PathBuf>) -> Self {
        let dir = data_dir.into();
        let protected_file = dir.join(PROTECTED_STORE_FILE);
        let legacy_plaintext_file = dir.join(LEGACY_PLAINTEXT_FILE);
        let protector = OsSecretProtector::new(dir);

        let mut loaded = HashMap::new();
        if let Ok(raw) = fs::read_to_string(&protected_file) {
            if let Ok(envelopes) = serde_json::from_str::<HashMap<String, String>>(&raw) {
                for (key, token) in envelopes {
                    if let Ok(bytes) = protector.unprotect(&key, &token) {
                        if let Ok(plain) = String::from_utf8(bytes) {
                            loaded.insert(key, plain);
                        }
                    }
                }
            }
        }

        let mut migrated = false;
        if let Ok(raw_legacy) = fs::read_to_string(&legacy_plaintext_file) {
            if let Ok(legacy_map) = serde_json::from_str::<HashMap<String, String>>(&raw_legacy) {
                for (key, value) in legacy_map {
                    loaded.entry(key).or_insert(value);
                }
                migrated = true;
            }
        }

        let manager = Self {
            protected_file,
            legacy_plaintext_file,
            protector,
            cache: Mutex::new(loaded),
        };

        if migrated {
            let guard = manager.cache.lock().expect("SecretStorage lock");
            if manager.flush(&guard) {
                let _ = fs::remove_file(&manager.legacy_plaintext_file);
            }
        }

        manager
    }

    fn flush(&self, map: &HashMap<String, String>) -> bool {
        if let Some(parent) = self.protected_file.parent() {
            if fs::create_dir_all(parent).is_err() {
                return false;
            }
        }

        let mut protected_map = HashMap::with_capacity(map.len());
        for (key, value) in map {
            match self.protector.protect(key, value.as_bytes()) {
                Ok(token) => {
                    protected_map.insert(key.clone(), token);
                }
                Err(_) => return false,
            }
        }

        let Ok(json_str) = serde_json::to_string_pretty(&protected_map) else {
            return false;
        };
        fs::write(&self.protected_file, json_str).is_ok()
    }

    pub fn has(&self, key: &str) -> bool {
        let guard = self.cache.lock().expect("SecretStorage lock");
        guard.contains_key(key)
    }

    pub fn keys(&self) -> Vec<String> {
        let guard = self.cache.lock().expect("SecretStorage lock");
        let mut keys: Vec<String> = guard.keys().cloned().collect();
        keys.sort();
        keys
    }

    pub fn get(&self, key: &str) -> Option<String> {
        let guard = self.cache.lock().expect("SecretStorage lock");
        guard.get(key).cloned()
    }

    pub fn set(&self, key: &str, value: &str) -> bool {
        let mut guard = self.cache.lock().expect("SecretStorage lock");
        guard.insert(key.to_string(), value.to_string());
        self.flush(&guard)
    }

    pub fn delete(&self, key: &str) -> bool {
        let mut guard = self.cache.lock().expect("SecretStorage lock");
        guard.remove(key);
        #[cfg(all(target_os = "macos", not(test)))]
        let _ = std::process::Command::new("/usr/bin/security")
            .args(["delete-generic-password", "-s", KEYCHAIN_SERVICE, "-a", key])
            .status();
        self.flush(&guard)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn secret_storage_crud_persists_to_disk() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let store = SecretStorageManager::new(tmp.path());

        assert!(!store.has("api_token"));
        assert!(store.set("api_token", "secret-12345"));
        assert!(store.has("api_token"));
        assert_eq!(store.get("api_token").as_deref(), Some("secret-12345"));

        // Plaintext value must never sit unencrypted on disk
        let raw_on_disk = fs::read_to_string(tmp.path().join(PROTECTED_STORE_FILE)).expect("protected");
        assert!(!raw_on_disk.contains("secret-12345"));

        // Reload from disk
        let store2 = SecretStorageManager::new(tmp.path());
        assert!(store2.has("api_token"));
        assert_eq!(store2.get("api_token").as_deref(), Some("secret-12345"));

        assert!(store2.delete("api_token"));
        assert!(!store2.has("api_token"));
        assert_eq!(store2.get("api_token"), None);
    }

    #[test]
    fn migrates_legacy_plaintext_secrets_json_and_removes_it() {
        let tmp = tempfile::tempdir().expect("tempdir");
        let legacy_path = tmp.path().join(LEGACY_PLAINTEXT_FILE);
        fs::write(&legacy_path, r#"{"gh_token":"ghp_legacy_secret_987"}"#).expect("write legacy");

        let store = SecretStorageManager::new(tmp.path());
        assert_eq!(store.get("gh_token").as_deref(), Some("ghp_legacy_secret_987"));
        assert!(!legacy_path.exists());
        let raw_protected = fs::read_to_string(tmp.path().join(PROTECTED_STORE_FILE)).expect("protected");
        assert!(!raw_protected.contains("ghp_legacy_secret_987"));

        let reloaded = SecretStorageManager::new(tmp.path());
        assert_eq!(reloaded.get("gh_token").as_deref(), Some("ghp_legacy_secret_987"));
    }
}
