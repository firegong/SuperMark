//! Windows title bar, native menu bar (`HMENU`), and popup menu theming.
//!
//! Why this module exists:
//! - In Light Mode, `muda` 0.20.0 does not custom-draw the Win32 menu bar, so Windows paints a
//!   stark `#FFFFFF` strip between the `#F3F3F3` title bar and the `#F3F3F3` sidebar/tab strip.
//! - In Dark Mode on Windows 11, `muda`'s `MenuTheme::Auto` relies on undocumented `uxtheme.dll`
//!   ordinal 132 (`ShouldAppsUseDarkMode`), which can return `false`, leaving a white menu bar.
//! - Calling `DWMWA_USE_IMMERSIVE_DARK_MODE`, `DWMWA_CAPTION_COLOR`, `DWMWA_TEXT_COLOR`,
//!   `SetPreferredAppMode` (`ForceDark`/`ForceLight`), and `FlushMenuThemes` keeps the title bar
//!   and dropdown popup menus synchronized with SuperMark's active theme.

use crate::settings::UserSettings;
use tauri::{window::Color, AppHandle, Manager, Runtime, WebviewWindow};

/// Returns the solid chrome background color matching `--chrome-bg-solid` (`#F3F3F3` / `#202020`)
/// so new WebViews/HWNDs paint with the exact theme polarity from frame 0 without flashing white.
pub const fn window_background_color(is_dark: bool) -> Color {
    if is_dark {
        Color(0x20, 0x20, 0x20, 0xFF)
    } else {
        Color(0xF3, 0xF3, 0xF3, 0xFF)
    }
}

/// Converts 8-bit RGB channels to a Win32 `COLORREF` (`0x00BBGGRR`).
pub const fn rgb_to_colorref(r: u8, g: u8, b: u8) -> u32 {
    (r as u32) | ((g as u32) << 8) | ((b as u32) << 16)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MenuBarPalette {
    pub caption_bg: u32,
    pub caption_text: u32,
    pub bg: u32,
    pub hover_bg: u32,
    pub text: u32,
    pub inactive_text: u32,
    pub disabled_text: u32,
    pub bottom_border: u32,
}

/// Harmonizes with `--chrome-bg-solid: #f3f3f3` in `packages/core-editor/src/chrome/index.css`.
pub const LIGHT_PALETTE: MenuBarPalette = MenuBarPalette {
    caption_bg: rgb_to_colorref(0xF3, 0xF3, 0xF3),
    caption_text: rgb_to_colorref(0x1A, 0x1A, 0x1A),
    bg: rgb_to_colorref(0xF3, 0xF3, 0xF3),
    hover_bg: rgb_to_colorref(0xE5, 0xE5, 0xE5),
    text: rgb_to_colorref(0x1A, 0x1A, 0x1A),
    inactive_text: rgb_to_colorref(0x66, 0x66, 0x66),
    disabled_text: rgb_to_colorref(0x9A, 0x9A, 0x9A),
    bottom_border: rgb_to_colorref(0xE0, 0xE0, 0xE0),
};

/// Harmonizes with `--chrome-bg-solid: #202020` in `packages/core-editor/src/chrome/index.css`.
pub const DARK_PALETTE: MenuBarPalette = MenuBarPalette {
    caption_bg: rgb_to_colorref(0x20, 0x20, 0x20),
    caption_text: rgb_to_colorref(0xF3, 0xF3, 0xF3),
    bg: rgb_to_colorref(0x20, 0x20, 0x20),
    hover_bg: rgb_to_colorref(0x33, 0x33, 0x33),
    text: rgb_to_colorref(0xF3, 0xF3, 0xF3),
    inactive_text: rgb_to_colorref(0x9A, 0x9A, 0x9A),
    disabled_text: rgb_to_colorref(0x6D, 0x6D, 0x6D),
    bottom_border: rgb_to_colorref(0x32, 0x32, 0x32),
};

pub const fn palette_for_mode(is_dark: bool) -> MenuBarPalette {
    if is_dark {
        DARK_PALETTE
    } else {
        LIGHT_PALETTE
    }
}

/// Heuristic check for dark editor theme identifiers when `appearance` is `"system"`.
pub fn is_dark_theme_name(theme_id: &str) -> bool {
    let lower = theme_id.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return false;
    }
    const DARK_TOKENS: &[&str] = &[
        "-dark",
        "dark",
        "night",
        "dracula",
        "monokai",
        "nord",
        "mocha",
        "macchiato",
        "frappe",
        "obsidian",
        "midnight",
    ];
    DARK_TOKENS.iter().any(|token| lower.contains(token))
}

/// Determines the initial window chrome dark/light mode from `UserSettings`.
///
/// The frontend pushes the exact rendered editor polarity via `sync_window_chrome_theme` once
/// CoreEditor initializes, so `"system"` defaults to matching the effective editor theme name.
pub fn is_dark_for_settings(settings: &UserSettings) -> bool {
    match settings.appearance.as_str() {
        "dark" => true,
        "light" => false,
        _ => is_dark_theme_name(&settings.effective_theme()),
    }
}

#[cfg(windows)]
mod windows_impl {
    use super::{palette_for_mode, MenuBarPalette};
    use std::cell::Cell;
    use std::ffi::c_void;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::OnceLock;
    use tauri::{AppHandle, Manager, Runtime, Theme, WebviewWindow};
    use windows::core::{s, w, BOOL, PCSTR};
    use windows::Win32::Foundation::{
        COLORREF, ERROR_SUCCESS, HMODULE, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM,
    };
    use windows::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWINDOWATTRIBUTE, DWMWA_CAPTION_COLOR, DWMWA_TEXT_COLOR,
    };
    use windows::Win32::Graphics::Gdi::{
        CreateSolidBrush, DeleteObject, DrawTextW, FillRect, GetWindowDC, MapWindowPoints,
        OffsetRect, RedrawWindow, ReleaseDC, SetBkMode, SetTextColor, DT_CENTER, DT_HIDEPREFIX,
        DT_SINGLELINE, DT_VCENTER, HBRUSH, HDC, HGDIOBJ, RDW_FRAME, RDW_INVALIDATE, RDW_UPDATENOW,
        TRANSPARENT,
    };
    use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryA};
    use windows::Win32::System::Registry::{RegGetValueW, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ};
    use windows::Win32::UI::Accessibility::{HCF_HIGHCONTRASTON, HIGHCONTRASTW};
    use windows::Win32::UI::Controls::{
        DRAWITEMSTRUCT, ODS_DISABLED, ODS_GRAYED, ODS_HOTLIGHT, ODS_INACTIVE, ODS_NOACCEL,
        ODS_SELECTED,
    };
    use windows::Win32::UI::Input::KeyboardAndMouse::GetActiveWindow;
    use windows::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
    use windows::Win32::UI::WindowsAndMessaging::{
        DrawMenuBar, GetClientRect, GetMenu, GetMenuBarInfo, GetMenuItemInfoW, GetWindowRect,
        PostMessageW, SystemParametersInfoW, HMENU, MENUBARINFO, MENUITEMINFOW, MIIM_STRING,
        OBJID_MENU, SPI_GETHIGHCONTRAST, WM_NCACTIVATE, WM_NCDESTROY, WM_NCPAINT,
    };

    static CURRENT_IS_DARK: AtomicBool = AtomicBool::new(false);

    const SUPERMARK_MENUBAR_SUBCLASS_ID: usize = 0x534D_4D42;
    const WM_UAHDRAWMENU: u32 = 0x0091;
    const WM_UAHDRAWMENUITEM: u32 = 0x0092;

    #[repr(C)]
    struct UAHMENUITEMMETRICS0 {
        cx: u32,
        cy: u32,
    }

    #[repr(C)]
    struct UAHMENUITEMMETRICS {
        rgsize_bar: [UAHMENUITEMMETRICS0; 2],
        rgsize_popup: [UAHMENUITEMMETRICS0; 4],
    }

    #[repr(C)]
    struct UAHMENUPOPUPMETRICS {
        rgcx: [u32; 4],
        f_update_max_widths: u32,
    }

    #[repr(C)]
    struct UAHMENU {
        hmenu: HMENU,
        hdc: HDC,
        dw_flags: u32,
    }

    #[repr(C)]
    struct UAHMENUITEM {
        i_position: u32,
        umim: UAHMENUITEMMETRICS,
        umpm: UAHMENUPOPUPMETRICS,
    }

    #[repr(C)]
    struct UAHDRAWMENUITEM {
        dis: DRAWITEMSTRUCT,
        um: UAHMENU,
        umi: UAHMENUITEM,
    }

    struct Win32Brush(Cell<HBRUSH>);

    impl Win32Brush {
        const fn null() -> Self {
            Self(Cell::new(HBRUSH(std::ptr::null_mut())))
        }

        fn get_or_create(&self, color: u32) -> HBRUSH {
            let current = self.0.get();
            if current.0.is_null() {
                let created = unsafe { CreateSolidBrush(COLORREF(color)) };
                self.0.set(created);
                created
            } else {
                current
            }
        }
    }

    impl Drop for Win32Brush {
        fn drop(&mut self) {
            let hbr = self.0.get();
            if !hbr.0.is_null() {
                unsafe {
                    let _ = DeleteObject(HGDIOBJ(hbr.0));
                }
            }
        }
    }

    struct PaletteBrushes {
        bg: Win32Brush,
        hover_bg: Win32Brush,
        bottom_border: Win32Brush,
    }

    impl PaletteBrushes {
        const fn new() -> Self {
            Self {
                bg: Win32Brush::null(),
                hover_bg: Win32Brush::null(),
                bottom_border: Win32Brush::null(),
            }
        }
    }

    fn with_brushes<R>(is_dark: bool, f: impl FnOnce(HBRUSH, HBRUSH, HBRUSH, MenuBarPalette) -> R) -> R {
        thread_local! {
            static LIGHT_BRUSHES: PaletteBrushes = const { PaletteBrushes::new() };
            static DARK_BRUSHES: PaletteBrushes = const { PaletteBrushes::new() };
        }
        let palette = palette_for_mode(is_dark);
        if is_dark {
            DARK_BRUSHES.with(|b| {
                f(
                    b.bg.get_or_create(palette.bg),
                    b.hover_bg.get_or_create(palette.hover_bg),
                    b.bottom_border.get_or_create(palette.bottom_border),
                    palette,
                )
            })
        } else {
            LIGHT_BRUSHES.with(|b| {
                f(
                    b.bg.get_or_create(palette.bg),
                    b.hover_bg.get_or_create(palette.hover_bg),
                    b.bottom_border.get_or_create(palette.bottom_border),
                    palette,
                )
            })
        }
    }

    fn uxtheme_module() -> HMODULE {
        static HUXTHEME: OnceLock<isize> = OnceLock::new();
        let raw = *HUXTHEME.get_or_init(|| {
            unsafe { LoadLibraryA(s!("uxtheme.dll")) }
                .map(|m| m.0 as isize)
                .unwrap_or(0)
        });
        HMODULE(raw as *mut c_void)
    }

    fn windows_build_number() -> u32 {
        static BUILD: OnceLock<u32> = OnceLock::new();
        *BUILD.get_or_init(|| {
            let mut buf = [0u16; 32];
            let mut size = std::mem::size_of_val(&buf) as u32;
            let status = unsafe {
                RegGetValueW(
                    HKEY_LOCAL_MACHINE,
                    w!(r"SOFTWARE\Microsoft\Windows NT\CurrentVersion"),
                    w!("CurrentBuildNumber"),
                    RRF_RT_REG_SZ,
                    None,
                    Some(buf.as_mut_ptr() as *mut c_void),
                    Some(&mut size),
                )
            };
            if status != ERROR_SUCCESS {
                return 0;
            }
            let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
            String::from_utf16_lossy(&buf[..len])
                .trim()
                .parse::<u32>()
                .unwrap_or(0)
        })
    }

    fn apply_app_uxtheme(is_dark: bool) {
        let build = windows_build_number();
        if build < 17763 {
            return;
        }
        let hux = uxtheme_module();
        if hux.0.is_null() {
            return;
        }

        unsafe {
            if build >= 18362 {
                // PreferredAppMode: 2 = ForceDark, 3 = ForceLight.
                type SetPreferredAppMode = unsafe extern "system" fn(i32) -> i32;
                if let Some(proc) = GetProcAddress(hux, PCSTR::from_raw(135usize as *const u8)) {
                    let func: SetPreferredAppMode = std::mem::transmute(proc);
                    let mode = if is_dark { 2 } else { 3 };
                    let _ = func(mode);
                }
            } else {
                type AllowDarkModeForApp = unsafe extern "system" fn(bool) -> bool;
                if let Some(proc) = GetProcAddress(hux, PCSTR::from_raw(135usize as *const u8)) {
                    let func: AllowDarkModeForApp = std::mem::transmute(proc);
                    let _ = func(is_dark);
                }
            }

            // RefreshImmersiveColorPolicyState (ordinal 104)
            type RefreshImmersiveColorPolicyState = unsafe extern "system" fn();
            if let Some(proc) = GetProcAddress(hux, PCSTR::from_raw(104usize as *const u8)) {
                let func: RefreshImmersiveColorPolicyState = std::mem::transmute(proc);
                func();
            }

            // FlushMenuThemes (ordinal 136)
            type FlushMenuThemes = unsafe extern "system" fn();
            if let Some(proc) = GetProcAddress(hux, PCSTR::from_raw(136usize as *const u8)) {
                let func: FlushMenuThemes = std::mem::transmute(proc);
                func();
            }
        }
    }

    fn allow_dark_mode_for_window(hwnd: HWND, is_dark: bool) {
        if windows_build_number() < 17763 {
            return;
        }
        let hux = uxtheme_module();
        if hux.0.is_null() {
            return;
        }
        type AllowDarkModeForWindow = unsafe extern "system" fn(HWND, bool) -> bool;
        unsafe {
            if let Some(proc) = GetProcAddress(hux, PCSTR::from_raw(133usize as *const u8)) {
                let func: AllowDarkModeForWindow = std::mem::transmute(proc);
                let _ = func(hwnd, is_dark);
            }
        }
    }

    fn is_high_contrast() -> bool {
        let mut hc = HIGHCONTRASTW {
            cbSize: std::mem::size_of::<HIGHCONTRASTW>() as u32,
            ..Default::default()
        };
        let ok = unsafe {
            SystemParametersInfoW(
                SPI_GETHIGHCONTRAST,
                std::mem::size_of::<HIGHCONTRASTW>() as u32,
                Some(&mut hc as *mut HIGHCONTRASTW as *mut c_void),
                Default::default(),
            )
        };
        ok.is_ok() && hc.dwFlags.contains(HCF_HIGHCONTRASTON)
    }

    fn apply_dwm_titlebar(hwnd: HWND, is_dark: bool) {
        let build = windows_build_number();
        if build < 17763 {
            return;
        }

        allow_dark_mode_for_window(hwnd, is_dark);

        let dark_attr = if build >= 19041 {
            DWMWINDOWATTRIBUTE(20)
        } else {
            DWMWINDOWATTRIBUTE(19)
        };
        let dark_val = BOOL::from(is_dark);
        let palette = palette_for_mode(is_dark);
        let caption_bg = COLORREF(palette.caption_bg);
        let caption_text = COLORREF(palette.caption_text);

        unsafe {
            let _ = DwmSetWindowAttribute(
                hwnd,
                dark_attr,
                &dark_val as *const BOOL as *const c_void,
                std::mem::size_of::<BOOL>() as u32,
            );
            // Windows 11 22000+ supports explicit caption/text colors; silently ignored on Win10.
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_CAPTION_COLOR,
                &caption_bg as *const COLORREF as *const c_void,
                std::mem::size_of::<COLORREF>() as u32,
            );
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_TEXT_COLOR,
                &caption_text as *const COLORREF as *const c_void,
                std::mem::size_of::<COLORREF>() as u32,
            );
        }
    }

    fn install_or_bump_subclass(hwnd: HWND) {
        unsafe {
            let _ = RemoveWindowSubclass(
                hwnd,
                Some(menubar_subclass_proc),
                SUPERMARK_MENUBAR_SUBCLASS_ID,
            );
            let _ = SetWindowSubclass(
                hwnd,
                Some(menubar_subclass_proc),
                SUPERMARK_MENUBAR_SUBCLASS_ID,
                0,
            );
        }
    }

    fn redraw_window_chrome(hwnd: HWND) {
        unsafe {
            let _ = DrawMenuBar(hwnd);
            let _ = RedrawWindow(
                Some(hwnd),
                None,
                None,
                RDW_FRAME | RDW_INVALIDATE | RDW_UPDATENOW,
            );
            if GetActiveWindow() == hwnd {
                let _ = PostMessageW(Some(hwnd), WM_NCACTIVATE, WPARAM(0), LPARAM(0));
                let _ = PostMessageW(Some(hwnd), WM_NCACTIVATE, WPARAM(1), LPARAM(0));
            } else {
                let _ = PostMessageW(Some(hwnd), WM_NCACTIVATE, WPARAM(1), LPARAM(0));
                let _ = PostMessageW(Some(hwnd), WM_NCACTIVATE, WPARAM(0), LPARAM(0));
            }
        }
    }

    unsafe extern "system" fn menubar_subclass_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _uid_subclass: usize,
        _dw_ref_data: usize,
    ) -> LRESULT {
        match msg {
            WM_NCDESTROY => {
                let _ = RemoveWindowSubclass(
                    hwnd,
                    Some(menubar_subclass_proc),
                    SUPERMARK_MENUBAR_SUBCLASS_ID,
                );
                DefSubclassProc(hwnd, msg, wparam, lparam)
            }

            WM_UAHDRAWMENU => {
                if is_high_contrast() || lparam.0 == 0 {
                    return DefSubclassProc(hwnd, msg, wparam, lparam);
                }
                let pudm = lparam.0 as *const UAHMENU;
                let mut mbi = MENUBARINFO {
                    cbSize: std::mem::size_of::<MENUBARINFO>() as u32,
                    ..Default::default()
                };
                if GetMenuBarInfo(hwnd, OBJID_MENU, 0, &mut mbi).is_err() {
                    return DefSubclassProc(hwnd, msg, wparam, lparam);
                }
                let mut window_rc = RECT::default();
                if GetWindowRect(hwnd, &mut window_rc).is_err() {
                    return DefSubclassProc(hwnd, msg, wparam, lparam);
                }
                let mut rc = mbi.rcBar;
                let _ = OffsetRect(&mut rc, -window_rc.left, -window_rc.top);
                rc.top -= 1;

                let is_dark = CURRENT_IS_DARK.load(Ordering::Relaxed);
                with_brushes(is_dark, |bg_brush, _, _, _| {
                    FillRect((*pudm).hdc, &rc, bg_brush);
                });
                LRESULT(0)
            }

            WM_UAHDRAWMENUITEM => {
                if is_high_contrast() || lparam.0 == 0 {
                    return DefSubclassProc(hwnd, msg, wparam, lparam);
                }
                let pudmi = lparam.0 as *mut UAHDRAWMENUITEM;
                let mut info = MENUITEMINFOW {
                    cbSize: std::mem::size_of::<MENUITEMINFOW>() as u32,
                    fMask: MIIM_STRING,
                    ..Default::default()
                };
                if GetMenuItemInfoW((*pudmi).um.hmenu, (*pudmi).umi.i_position, true, &mut info)
                    .is_err()
                {
                    return DefSubclassProc(hwnd, msg, wparam, lparam);
                }
                let mut label = vec![0u16; info.cch as usize + 1];
                info.cch += 1;
                info.dwTypeData = windows::core::PWSTR(label.as_mut_ptr());
                if GetMenuItemInfoW((*pudmi).um.hmenu, (*pudmi).umi.i_position, true, &mut info)
                    .is_err()
                {
                    return DefSubclassProc(hwnd, msg, wparam, lparam);
                }

                let state = (*pudmi).dis.itemState;
                let is_hot = (state.0 & (ODS_HOTLIGHT.0 | ODS_SELECTED.0)) != 0;
                let is_disabled = (state.0 & (ODS_GRAYED.0 | ODS_DISABLED.0)) != 0;
                let is_inactive = (state.0 & ODS_INACTIVE.0) != 0;

                let mut flags = DT_CENTER | DT_SINGLELINE | DT_VCENTER;
                if (state.0 & ODS_NOACCEL.0) != 0 {
                    flags |= DT_HIDEPREFIX;
                }

                let is_dark = CURRENT_IS_DARK.load(Ordering::Relaxed);
                let cch = (info.cch as usize).min(label.len());
                let mut rc_item = (*pudmi).dis.rcItem;
                let hdc = (*pudmi).um.hdc;

                with_brushes(is_dark, |bg_brush, hover_brush, _, palette| {
                    let fill = if is_hot && !is_disabled {
                        hover_brush
                    } else {
                        bg_brush
                    };
                    FillRect(hdc, &rc_item, fill);

                    let text_color = if is_disabled {
                        palette.disabled_text
                    } else if is_inactive {
                        palette.inactive_text
                    } else {
                        palette.text
                    };
                    SetBkMode(hdc, TRANSPARENT);
                    SetTextColor(hdc, COLORREF(text_color));
                    DrawTextW(hdc, &mut label[..cch], &mut rc_item, flags);
                });

                LRESULT(0)
            }

            WM_NCACTIVATE | WM_NCPAINT => {
                let res = DefSubclassProc(hwnd, msg, wparam, lparam);
                if !is_high_contrast() && !GetMenu(hwnd).0.is_null() {
                    let mut client_rc = RECT::default();
                    let mut window_rc = RECT::default();
                    if GetClientRect(hwnd, &mut client_rc).is_ok()
                        && GetWindowRect(hwnd, &mut window_rc).is_ok()
                    {
                        let mut pts = [
                            POINT {
                                x: client_rc.left,
                                y: client_rc.top,
                            },
                            POINT {
                                x: client_rc.right,
                                y: client_rc.bottom,
                            },
                        ];
                        let _ = MapWindowPoints(Some(hwnd), None, &mut pts);
                        client_rc.left = pts[0].x;
                        client_rc.top = pts[0].y;
                        client_rc.right = pts[1].x;
                        client_rc.bottom = pts[1].y;
                        let _ = OffsetRect(&mut client_rc, -window_rc.left, -window_rc.top);

                        let mut seam_rc = client_rc;
                        seam_rc.bottom = seam_rc.top;
                        seam_rc.top -= 1;

                        let hdc = GetWindowDC(Some(hwnd));
                        if !hdc.0.is_null() {
                            let is_dark = CURRENT_IS_DARK.load(Ordering::Relaxed);
                            with_brushes(is_dark, |_, _, border_brush, _| {
                                FillRect(hdc, &seam_rc, border_brush);
                            });
                            let _ = ReleaseDC(Some(hwnd), hdc);
                        }
                    }
                }
                res
            }

            _ => DefSubclassProc(hwnd, msg, wparam, lparam),
        }
    }

    pub fn apply_window_theme<R: Runtime>(window: &WebviewWindow<R>, is_dark: bool) {
        let theme = if is_dark { Theme::Dark } else { Theme::Light };
        let _ = window.set_theme(Some(theme));
        let _ = window.set_background_color(Some(super::window_background_color(is_dark)));
        let win = window.clone();
        let _ = window.run_on_main_thread(move || {
            if let Ok(hwnd) = win.hwnd() {
                apply_dwm_titlebar(hwnd, is_dark);
                install_or_bump_subclass(hwnd);
                redraw_window_chrome(hwnd);
            }
        });
    }

    pub fn apply_app_theme<R: Runtime>(app: &AppHandle<R>, is_dark: bool) {
        CURRENT_IS_DARK.store(is_dark, Ordering::Relaxed);
        let theme = if is_dark { Theme::Dark } else { Theme::Light };
        app.set_theme(Some(theme));

        let app_clone = app.clone();
        let _ = app.run_on_main_thread(move || {
            apply_app_uxtheme(is_dark);
            let bg = super::window_background_color(is_dark);
            for window in app_clone.webview_windows().values() {
                let _ = window.set_background_color(Some(bg));
                if let Ok(hwnd) = window.hwnd() {
                    apply_dwm_titlebar(hwnd, is_dark);
                    install_or_bump_subclass(hwnd);
                    redraw_window_chrome(hwnd);
                }
            }
        });
    }

    pub fn reattach_after_menu_refresh<R: Runtime>(app: &AppHandle<R>) {
        let is_dark = CURRENT_IS_DARK.load(Ordering::Relaxed);
        let app_clone = app.clone();
        let _ = app.run_on_main_thread(move || {
            for window in app_clone.webview_windows().values() {
                if let Ok(hwnd) = window.hwnd() {
                    apply_dwm_titlebar(hwnd, is_dark);
                    install_or_bump_subclass(hwnd);
                    redraw_window_chrome(hwnd);
                }
            }
        });
    }
}

#[cfg(windows)]
pub use windows_impl::{apply_app_theme, apply_window_theme, reattach_after_menu_refresh};

#[cfg(not(windows))]
pub fn apply_window_theme<R: Runtime>(window: &WebviewWindow<R>, is_dark: bool) {
    let _ = window.set_background_color(Some(window_background_color(is_dark)));
}

#[cfg(not(windows))]
pub fn apply_app_theme<R: Runtime>(app: &AppHandle<R>, is_dark: bool) {
    let bg = window_background_color(is_dark);
    for window in app.webview_windows().values() {
        let _ = window.set_background_color(Some(bg));
    }
}

#[cfg(not(windows))]
pub fn reattach_after_menu_refresh<R: Runtime>(_app: &AppHandle<R>) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rgb_to_colorref_uses_bgr_byte_order() {
        assert_eq!(rgb_to_colorref(0x11, 0x22, 0x33), 0x0033_2211);
        assert_eq!(rgb_to_colorref(0xF3, 0xF3, 0xF3), 0x00F3_F3F3);
        assert_eq!(rgb_to_colorref(0x20, 0x20, 0x20), 0x0020_2020);
        assert_eq!(rgb_to_colorref(0xFF, 0x00, 0x00), 0x0000_00FF);
    }

    #[test]
    fn palettes_match_chrome_bg_solid_and_avoid_stark_white() {
        let white = rgb_to_colorref(0xFF, 0xFF, 0xFF);
        assert_eq!(LIGHT_PALETTE.bg, rgb_to_colorref(0xF3, 0xF3, 0xF3));
        assert_eq!(LIGHT_PALETTE.caption_bg, rgb_to_colorref(0xF3, 0xF3, 0xF3));
        assert_ne!(LIGHT_PALETTE.bg, white);
        assert_ne!(LIGHT_PALETTE.bottom_border, white);

        assert_eq!(DARK_PALETTE.bg, rgb_to_colorref(0x20, 0x20, 0x20));
        assert_eq!(DARK_PALETTE.caption_bg, rgb_to_colorref(0x20, 0x20, 0x20));
        assert_ne!(DARK_PALETTE.bg, white);
        assert_ne!(DARK_PALETTE.bottom_border, white);

        assert_eq!(palette_for_mode(false), LIGHT_PALETTE);
        assert_eq!(palette_for_mode(true), DARK_PALETTE);
    }

    #[test]
    fn detects_dark_theme_names() {
        assert!(is_dark_theme_name("supermark-dark"));
        assert!(is_dark_theme_name("GitHub Dark"));
        assert!(is_dark_theme_name("Tokyo Night"));
        assert!(is_dark_theme_name("Dracula"));
        assert!(is_dark_theme_name("catppuccin-mocha"));
        assert!(!is_dark_theme_name("supermark-light"));
        assert!(!is_dark_theme_name("GitHub Light"));
        assert!(!is_dark_theme_name(""));
    }

    #[test]
    fn resolves_dark_mode_from_settings() {
        let mut settings = UserSettings::default();
        settings.appearance = "dark".to_string();
        settings.dark_theme = "supermark-light".to_string();
        assert!(is_dark_for_settings(&settings));

        settings.appearance = "light".to_string();
        settings.light_theme = "supermark-dark".to_string();
        assert!(!is_dark_for_settings(&settings));

        settings.appearance = "system".to_string();
        settings.light_theme = "supermark-light".to_string();
        assert!(!is_dark_for_settings(&settings));

        settings.light_theme = "supermark-dark".to_string();
        assert!(is_dark_for_settings(&settings));
    }

    #[test]
    fn window_background_color_matches_chrome_bg_solid() {
        assert_eq!(window_background_color(false), Color(0xF3, 0xF3, 0xF3, 0xFF));
        assert_eq!(window_background_color(true), Color(0x20, 0x20, 0x20, 0xFF));
    }
}
