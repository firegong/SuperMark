use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, Runtime, Webview, WebviewWindow};

/// True when a dropped path should open in the sidebar folder tree rather than as a document.
/// `.textbundle` packages are directories on disk, so they must open as documents instead.
pub fn is_dropped_directory(path: &Path) -> bool {
    path.is_dir() && !crate::document::textbundle::is_textbundle_path(path)
}

/// Opens dropped files in `label` (or new windows once that window holds content) and opens
/// dropped folders in `label`'s sidebar.
pub fn handle_dropped_paths<R: Runtime>(app: &AppHandle<R>, label: &str, paths: Vec<PathBuf>) {
    if paths.is_empty() {
        return;
    }
    crate::diagnostics::log(&format!("drag drop {paths:?} on {label}"));
    if let Some(window) = app.get_webview_window(label) {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    for path in paths {
        if is_dropped_directory(&path) {
            let path_json = serde_json::to_string(&path.to_string_lossy().into_owned())
                .unwrap_or_else(|_| "null".to_string());
            if let Some(webview) = app.get_webview_window(label) {
                let _ = webview.eval(&format!("window.__markeditOpenFolder?.({path_json});"));
            }
        } else {
            crate::menu::open_document_path_from(app, path, Some(label));
        }
    }
}

#[cfg(windows)]
mod windows_impl {
    use super::handle_dropped_paths;
    use std::cell::UnsafeCell;
    use std::ffi::OsString;
    use std::os::raw::c_void;
    use std::os::windows::ffi::OsStringExt;
    use std::path::PathBuf;
    use std::ptr;
    use tauri::{AppHandle, Manager, Runtime, Webview, WebviewWindow};
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Controller, ICoreWebView2Controller4,
    };
    use windows::core::{implement, w, BOOL, Interface};
    use windows::Win32::Foundation::{DRAGDROP_E_INVALIDHWND, HANDLE, HWND, LPARAM, POINT, POINTL};
    use windows::Win32::Graphics::Gdi::ScreenToClient;
    use windows::Win32::System::Com::{DVASPECT_CONTENT, FORMATETC, IDataObject, TYMED_HGLOBAL};
    use windows::Win32::System::Ole::{
        CF_HDROP, DROPEFFECT, DROPEFFECT_COPY, DROPEFFECT_NONE, IDropTarget, IDropTarget_Impl,
        RegisterDragDrop, ReleaseStgMedium, RevokeDragDrop,
    };
    use windows::Win32::System::SystemServices::MODIFIERKEYS_FLAGS;
    use windows::Win32::UI::Shell::{DragQueryFileW, HDROP};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumChildWindows, GetPropW, RemovePropW, SetPropW,
    };

    const DROP_PROP: windows::core::PCWSTR = w!("SuperMarkDropTarget");

    #[implement(IDropTarget)]
    struct DropTarget {
        hwnd: HWND,
        on_drop: Box<dyn Fn(Vec<PathBuf>)>,
        cursor_effect: UnsafeCell<DROPEFFECT>,
        enter_is_valid: UnsafeCell<bool>,
    }

    impl DropTarget {
        unsafe fn extract_paths(data_obj: windows::core::Ref<'_, IDataObject>) -> Option<Vec<PathBuf>> {
            let obj = data_obj.as_ref()?;
            let drop_format = FORMATETC {
                cfFormat: CF_HDROP.0,
                ptd: ptr::null_mut(),
                dwAspect: DVASPECT_CONTENT.0,
                lindex: -1,
                tymed: TYMED_HGLOBAL.0 as u32,
            };
            let mut medium = unsafe { obj.GetData(&drop_format) }.ok()?;
            let hdrop = HDROP(unsafe { medium.u.hGlobal.0 } as _);
            let count = unsafe { DragQueryFileW(hdrop, 0xFFFF_FFFF, None) };
            let mut paths = Vec::with_capacity(count as usize);
            for i in 0..count {
                let len = unsafe { DragQueryFileW(hdrop, i, None) } as usize;
                let mut buf = vec![0u16; len + 1];
                unsafe { DragQueryFileW(hdrop, i, Some(&mut buf)) };
                paths.push(PathBuf::from(OsString::from_wide(&buf[..len])));
            }
            unsafe { ReleaseStgMedium(&mut medium) };
            Some(paths)
        }
    }

    #[allow(non_snake_case)]
    impl IDropTarget_Impl for DropTarget_Impl {
        fn DragEnter(
            &self,
            pDataObj: windows::core::Ref<'_, IDataObject>,
            _grfKeyState: MODIFIERKEYS_FLAGS,
            pt: &POINTL,
            pdwEffect: *mut DROPEFFECT,
        ) -> windows::core::Result<()> {
            let mut point = POINT { x: pt.x, y: pt.y };
            let _ = unsafe { ScreenToClient(self.hwnd, &mut point) };

            let paths = unsafe { DropTarget::extract_paths(pDataObj) };
            let valid = paths.as_ref().is_some_and(|list| !list.is_empty());
            let effect = if valid { DROPEFFECT_COPY } else { DROPEFFECT_NONE };
            unsafe {
                *self.enter_is_valid.get() = valid;
                *self.cursor_effect.get() = effect;
                if !pdwEffect.is_null() {
                    *pdwEffect = effect;
                }
            }
            Ok(())
        }

        fn DragOver(
            &self,
            _grfKeyState: MODIFIERKEYS_FLAGS,
            _pt: &POINTL,
            pdwEffect: *mut DROPEFFECT,
        ) -> windows::core::Result<()> {
            unsafe {
                if !pdwEffect.is_null() {
                    *pdwEffect = *self.cursor_effect.get();
                }
            }
            Ok(())
        }

        fn DragLeave(&self) -> windows::core::Result<()> {
            unsafe {
                *self.enter_is_valid.get() = false;
                *self.cursor_effect.get() = DROPEFFECT_NONE;
            }
            Ok(())
        }

        fn Drop(
            &self,
            pDataObj: windows::core::Ref<'_, IDataObject>,
            _grfKeyState: MODIFIERKEYS_FLAGS,
            _pt: &POINTL,
            pdwEffect: *mut DROPEFFECT,
        ) -> windows::core::Result<()> {
            let was_valid = unsafe { *self.enter_is_valid.get() };
            unsafe {
                *self.enter_is_valid.get() = false;
                *self.cursor_effect.get() = DROPEFFECT_NONE;
            }
            if was_valid {
                if let Some(paths) = unsafe { DropTarget::extract_paths(pDataObj) } {
                    if !paths.is_empty() {
                        if !pdwEffect.is_null() {
                            unsafe { *pdwEffect = DROPEFFECT_COPY };
                        }
                        (self.on_drop)(paths);
                    }
                }
            }
            Ok(())
        }
    }

    fn attach_to_hwnd<R: Runtime>(hwnd: HWND, app: &AppHandle<R>, label: &str) {
        if !unsafe { GetPropW(hwnd, DROP_PROP) }.is_invalid() {
            return;
        }
        let app_handle = app.clone();
        let target_label = label.to_string();
        let target: IDropTarget = DropTarget {
            hwnd,
            on_drop: Box::new(move |paths| {
                let app_for_main = app_handle.clone();
                let label_for_main = target_label.clone();
                // Defer window creation/eval until OLE DoDragDrop returns to Explorer.
                let _ = app_handle.run_on_main_thread(move || {
                    handle_dropped_paths(&app_for_main, &label_for_main, paths);
                });
            }),
            cursor_effect: UnsafeCell::new(DROPEFFECT_NONE),
            enter_is_valid: UnsafeCell::new(false),
        }
        .into();
        if unsafe { RevokeDragDrop(hwnd) } != Err(DRAGDROP_E_INVALIDHWND.into())
            && unsafe { RegisterDragDrop(hwnd, &target) }.is_ok()
        {
            let _ = unsafe { SetPropW(hwnd, DROP_PROP, Some(HANDLE(1 as _))) };
        }
    }

    fn revoke_on_hwnd(hwnd: HWND) {
        if unsafe { GetPropW(hwnd, DROP_PROP) }.is_invalid() {
            return;
        }
        let _ = unsafe { RevokeDragDrop(hwnd) };
        let _ = unsafe { RemovePropW(hwnd, DROP_PROP) };
    }

    fn for_each_child_hwnd(parent: HWND, mut f: impl FnMut(HWND)) {
        unsafe extern "system" fn callback(hwnd: HWND, lparam: LPARAM) -> BOOL {
            let closure = unsafe { &mut *(lparam.0 as *mut c_void as *mut &mut dyn FnMut(HWND)) };
            closure(hwnd);
            BOOL(1)
        }
        let mut trait_obj: &mut dyn FnMut(HWND) = &mut f;
        let ptr = (&mut trait_obj as *mut &mut dyn FnMut(HWND)).cast::<c_void>();
        let _ = unsafe { EnumChildWindows(Some(parent), Some(callback), LPARAM(ptr as _)) };
    }

    fn install_for_controller<R: Runtime>(
        controller: &ICoreWebView2Controller,
        app: &AppHandle<R>,
        label: &str,
    ) {
        if let Ok(c4) = controller.cast::<ICoreWebView2Controller4>() {
            let _ = unsafe { c4.SetAllowExternalDrop(false) };
        }
        let mut container = HWND::default();
        if unsafe { controller.ParentWindow(&mut container) }.is_ok() && !container.is_invalid() {
            attach_to_hwnd(container, app, label);
            for_each_child_hwnd(container, |child| attach_to_hwnd(child, app, label));
        }
    }

    /// Ensures every WebView2 child HWND (including async `Chrome_RenderWidgetHostHWND`)
    /// has our `IDropTarget` registered so Explorer drops work even after `.visible(false)`.
    pub fn ensure_registered<R: Runtime>(window: &WebviewWindow<R>) {
        let app = window.app_handle().clone();
        let label = window.label().to_string();
        let _ = window.with_webview(move |platform| {
            install_for_controller(&platform.controller(), &app, &label);
        });
    }

    pub fn ensure_registered_webview<R: Runtime>(webview: &Webview<R>) {
        let app = webview.app_handle().clone();
        let label = webview.label().to_string();
        let _ = webview.with_webview(move |platform| {
            install_for_controller(&platform.controller(), &app, &label);
        });
    }

    pub fn revoke_for_window<R: Runtime>(window: &WebviewWindow<R>) {
        let _ = window.with_webview(|platform| {
            let mut container = HWND::default();
            if unsafe { platform.controller().ParentWindow(&mut container) }.is_ok()
                && !container.is_invalid()
            {
                revoke_on_hwnd(container);
                for_each_child_hwnd(container, revoke_on_hwnd);
            }
        });
    }
}

#[cfg(windows)]
pub fn ensure_registered<R: Runtime>(window: &WebviewWindow<R>) {
    windows_impl::ensure_registered(window);
}

#[cfg(not(windows))]
pub fn ensure_registered<R: Runtime>(_window: &WebviewWindow<R>) {}

#[cfg(windows)]
pub fn ensure_registered_webview<R: Runtime>(webview: &Webview<R>) {
    windows_impl::ensure_registered_webview(webview);
}

#[cfg(not(windows))]
pub fn ensure_registered_webview<R: Runtime>(_webview: &Webview<R>) {}

#[cfg(windows)]
pub fn revoke_for_window<R: Runtime>(window: &WebviewWindow<R>) {
    windows_impl::revoke_for_window(window);
}

#[cfg(not(windows))]
pub fn revoke_for_window<R: Runtime>(_window: &WebviewWindow<R>) {}

#[cfg(test)]
mod tests {
    use super::is_dropped_directory;
    use tempfile::TempDir;

    #[test]
    fn dropped_textbundle_directory_is_treated_as_document() {
        let dir = TempDir::new().expect("tempdir");
        let bundle = dir.path().join("Note.textbundle");
        let folder = dir.path().join("Workspace");
        std::fs::create_dir(&bundle).expect("create textbundle dir");
        std::fs::create_dir(&folder).expect("create folder");

        assert!(!is_dropped_directory(&bundle));
        assert!(is_dropped_directory(&folder));
    }
}
