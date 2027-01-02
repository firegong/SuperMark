//! OS file-manager folder context menu integration ("Open Folder in SuperMark-Edit").
//!
//! - **macOS Finder**: Installs/updates a lightweight Automator Quick Action workflow in
//!   `~/Library/Services/Open Folder in SuperMark-Edit.workflow` that appears when right-clicking any
//!   folder in Finder (under Quick Actions / Services), in addition to `Info.plist` registering
//!   `public.folder` for Finder's "Open With" menu and Dock folder drop.
//! - **Windows File Explorer**: Registers per-user (`HKCU`) `Directory\shell\SuperMark-Edit` and
//!   `Directory\Background\shell\SuperMark-Edit` keys (no admin elevation required), complementing the
//!   NSIS installer hooks in `windows/hooks.nsh`.

#[cfg(target_os = "macos")]
use std::path::{Path, PathBuf};

/// Ensures the OS folder right-click context menu points to this SuperMark installation.
/// Safe to invoke on a background thread during startup; errors are logged and ignored.
pub fn ensure_folder_context_menu_registered() {
    #[cfg(target_os = "macos")]
    if let Err(err) = install_macos_finder_quick_action() {
        crate::diagnostics::log(&format!("finder quick action registration skipped: {err}"));
    }

    #[cfg(target_os = "windows")]
    if let Err(err) = register_windows_explorer_context_menu() {
        crate::diagnostics::log(&format!("explorer context menu registration skipped: {err}"));
    }
}

#[cfg(target_os = "macos")]
fn resolve_macos_app_bundle_path() -> PathBuf {
    if let Ok(exe) = std::env::current_exe() {
        for ancestor in exe.ancestors() {
            if ancestor.extension().and_then(|e| e.to_str()) == Some("app") {
                return ancestor.to_path_buf();
            }
        }
    }
    PathBuf::from("/Applications/SuperMark-Edit.app")
}

#[cfg(target_os = "macos")]
fn xml_escape(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

#[cfg(target_os = "macos")]
fn shell_single_quote(input: &str) -> String {
    format!("'{}'", input.replace('\'', "'\\''"))
}

#[cfg(target_os = "macos")]
pub(crate) fn build_macos_workflow_info_plist() -> String {
    r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>NSServices</key>
	<array>
		<dict>
			<key>NSBackgroundColorName</key>
			<string>background</string>
			<key>NSIconName</key>
			<string>NSActionTemplate</string>
			<key>NSMenuItem</key>
			<dict>
				<key>default</key>
				<string>Open Folder in SuperMark-Edit</string>
			</dict>
			<key>NSMessage</key>
			<string>runWorkflowAsService</string>
			<key>NSRequiredContext</key>
			<dict>
				<key>NSApplicationIdentifier</key>
				<string>com.apple.finder</string>
			</dict>
			<key>NSSendFileTypes</key>
			<array>
				<string>public.folder</string>
			</array>
		</dict>
	</array>
</dict>
</plist>
"#
    .to_string()
}

#[cfg(target_os = "macos")]
pub(crate) fn build_macos_workflow_document(app_bundle: &Path) -> String {
    let app_str = app_bundle.to_string_lossy();
    let command = format!(
        "for f in \"$@\"; do\n  /usr/bin/open -a {} \"$f\"\ndone",
        shell_single_quote(&app_str)
    );
    let escaped_command = xml_escape(&command);
    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>AMApplicationBuild</key>
	<string>523</string>
	<key>AMApplicationVersion</key>
	<string>2.10</string>
	<key>AMDocumentVersion</key>
	<string>2</string>
	<key>actions</key>
	<array>
		<dict>
			<key>action</key>
			<dict>
				<key>AMAccepts</key>
				<dict>
					<key>Container</key>
					<string>List</string>
					<key>Optional</key>
					<true/>
					<key>Types</key>
					<array>
						<string>com.apple.cocoa.string</string>
					</array>
				</dict>
				<key>AMActionVersion</key>
				<string>2.0.3</string>
				<key>AMApplication</key>
				<array>
					<string>Automator</string>
				</array>
				<key>AMParameterProperties</key>
				<dict>
					<key>COMMAND_STRING</key>
					<dict/>
					<key>CheckedForUserDefaultShell</key>
					<dict/>
					<key>inputMethod</key>
					<dict/>
					<key>shell</key>
					<dict/>
					<key>source</key>
					<dict/>
				</dict>
				<key>AMProvides</key>
				<dict>
					<key>Container</key>
					<string>List</string>
					<key>Types</key>
					<array>
						<string>com.apple.cocoa.string</string>
					</array>
				</dict>
				<key>ActionBundlePath</key>
				<string>/System/Library/Automator/Run Shell Script.action</string>
				<key>ActionName</key>
				<string>Run Shell Script</string>
				<key>ActionParameters</key>
				<dict>
					<key>COMMAND_STRING</key>
					<string>{escaped_command}</string>
					<key>CheckedForUserDefaultShell</key>
					<true/>
					<key>inputMethod</key>
					<integer>1</integer>
					<key>shell</key>
					<string>/bin/zsh</string>
					<key>source</key>
					<string></string>
				</dict>
				<key>BundleIdentifier</key>
				<string>com.apple.RunShellScript</string>
				<key>CFBundleVersion</key>
				<string>2.0.3</string>
				<key>CanShowSelectedItemsWhenRun</key>
				<false/>
				<key>CanShowWhenRun</key>
				<true/>
				<key>Category</key>
				<array>
					<string>AMCategoryUtilities</string>
				</array>
				<key>Class Name</key>
				<string>RunShellScriptAction</string>
				<key>InputUUID</key>
				<string>4B0E3F8A-8D42-4B7C-9D31-5D01F2E44A10</string>
				<key>Keywords</key>
				<array>
					<string>Shell</string>
					<string>Script</string>
					<string>Command</string>
					<string>Run</string>
					<string>Unix</string>
				</array>
				<key>OutputUUID</key>
				<string>9B2D7A5E-0E4B-4F7A-83C9-3C117A2F5E9B</string>
				<key>UUID</key>
				<string>7C8B94A2-1F4E-4C81-9E20-8F7A6D4E1B22</string>
				<key>UnlocalizedApplications</key>
				<array>
					<string>Automator</string>
				</array>
			</dict>
		</dict>
	</array>
	<key>connectors</key>
	<dict/>
	<key>workflowMetaData</key>
	<dict>
		<key>applicationBundleID</key>
		<string>com.apple.finder</string>
		<key>applicationBundleIDsByPath</key>
		<dict>
			<key>/System/Library/CoreServices/Finder.app</key>
			<string>com.apple.finder</string>
		</dict>
		<key>applicationPath</key>
		<string>/System/Library/CoreServices/Finder.app</string>
		<key>applicationPaths</key>
		<array>
			<string>/System/Library/CoreServices/Finder.app</string>
		</array>
		<key>inputTypeIdentifier</key>
		<string>com.apple.Automator.fileSystemObject.folder</string>
		<key>outputTypeIdentifier</key>
		<string>com.apple.Automator.nothing</string>
		<key>presentationMode</key>
		<integer>15</integer>
		<key>processesInput</key>
		<integer>0</integer>
		<key>serviceApplicationBundleID</key>
		<string>com.apple.finder</string>
		<key>serviceApplicationPath</key>
		<string>/System/Library/CoreServices/Finder.app</string>
		<key>serviceInputTypeIdentifier</key>
		<string>com.apple.Automator.fileSystemObject.folder</string>
		<key>serviceOutputTypeIdentifier</key>
		<string>com.apple.Automator.nothing</string>
		<key>serviceProcessesInput</key>
		<integer>0</integer>
		<key>systemImageName</key>
		<string>NSActionTemplate</string>
		<key>useAutomaticInputType</key>
		<integer>0</integer>
		<key>workflowTypeIdentifier</key>
		<string>com.apple.Automator.servicesMenu</string>
	</dict>
</dict>
</plist>
"#
    )
}

#[cfg(target_os = "macos")]
fn install_macos_finder_quick_action() -> Result<(), String> {
    let Some(home) = dirs::home_dir() else {
        return Err("could not resolve home directory".to_string());
    };
    let app_bundle = resolve_macos_app_bundle_path();
    let contents_dir = home
        .join("Library")
        .join("Services")
        .join("Open Folder in SuperMark-Edit.workflow")
        .join("Contents");
    let info_path = contents_dir.join("Info.plist");
    let wflow_path = contents_dir.join("document.wflow");

    let expected_info = build_macos_workflow_info_plist();
    let expected_wflow = build_macos_workflow_document(&app_bundle);

    let info_matches = std::fs::read_to_string(&info_path)
        .map(|s| s == expected_info)
        .unwrap_or(false);
    let wflow_matches = std::fs::read_to_string(&wflow_path)
        .map(|s| s == expected_wflow)
        .unwrap_or(false);

    if info_matches && wflow_matches {
        return Ok(());
    }

    std::fs::create_dir_all(&contents_dir)
        .map_err(|e| format!("create Services workflow dir: {e}"))?;
    std::fs::write(&info_path, expected_info)
        .map_err(|e| format!("write workflow Info.plist: {e}"))?;
    std::fs::write(&wflow_path, expected_wflow)
        .map_err(|e| format!("write workflow document.wflow: {e}"))?;

    let _ = std::process::Command::new("/System/Library/CoreServices/pbs")
        .arg("-update")
        .status();
    Ok(())
}

#[cfg(target_os = "windows")]
fn register_windows_explorer_context_menu() -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let exe = std::env::current_exe().map_err(|e| format!("current_exe: {e}"))?;
    let exe_str = exe.to_string_lossy().into_owned();
    let icon_val = format!("{exe_str},0");
    let dir_cmd = format!("\"{exe_str}\" \"%1\"");
    let bg_cmd = format!("\"{exe_str}\" \"%V\"");

    let entries = [
        (
            r"HKCU\Software\Classes\Directory\shell\SuperMark-Edit",
            None,
            "Open Folder in SuperMark-Edit",
        ),
        (
            r"HKCU\Software\Classes\Directory\shell\SuperMark-Edit",
            Some("Icon"),
            icon_val.as_str(),
        ),
        (
            r"HKCU\Software\Classes\Directory\shell\SuperMark-Edit\command",
            None,
            dir_cmd.as_str(),
        ),
        (
            r"HKCU\Software\Classes\Directory\Background\shell\SuperMark-Edit",
            None,
            "Open Folder in SuperMark-Edit",
        ),
        (
            r"HKCU\Software\Classes\Directory\Background\shell\SuperMark-Edit",
            Some("Icon"),
            icon_val.as_str(),
        ),
        (
            r"HKCU\Software\Classes\Directory\Background\shell\SuperMark-Edit\command",
            None,
            bg_cmd.as_str(),
        ),
    ];

    for (key, value_name, data) in entries {
        let mut cmd = std::process::Command::new("reg");
        cmd.creation_flags(CREATE_NO_WINDOW).args(["add", key]);
        match value_name {
            Some(name) => {
                cmd.args(["/v", name]);
            }
            None => {
                cmd.arg("/ve");
            }
        }
        let status = cmd
            .args(["/t", "REG_SZ", "/d", data, "/f"])
            .status()
            .map_err(|e| format!("reg add {key}: {e}"))?;
        if !status.success() {
            return Err(format!("reg add {key} exited with {status}"));
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    #[cfg(target_os = "macos")]
    #[test]
    fn macos_workflow_targets_finder_folders_and_escapes_app_path() {
        use super::{build_macos_workflow_document, build_macos_workflow_info_plist};
        use std::path::Path;

        let info = build_macos_workflow_info_plist();
        assert!(info.contains("Open Folder in SuperMark-Edit"));
        assert!(info.contains("public.folder"));
        assert!(info.contains("com.apple.finder"));

        let wflow = build_macos_workflow_document(Path::new("/Applications/SuperMark-Edit.app"));
        assert!(wflow.contains("com.apple.Automator.fileSystemObject.folder"));
        assert!(wflow.contains("/usr/bin/open -a &apos;/Applications/SuperMark-Edit.app&apos; &quot;$f&quot;"));
    }
}
