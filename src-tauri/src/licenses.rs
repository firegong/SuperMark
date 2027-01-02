//! Open-source license notices and third-party attributions shown under Help -> Licenses...
//! Versions match packages/core-editor/package.json and installed node_modules; CodeMirror,
//! Lezer, mdast-util-*, mermaid and the micromark extensions are all MIT-licensed.

/// A third-party component bundled with the app.
struct ThirdParty {
    /// Component name as shown in the About dialog.
    name: &'static str,
    /// Installed version.
    version: &'static str,
    /// License the app uses the component under.
    license: &'static str,
}

/// Direct runtime dependencies of the app: everything the editor loads in the browser.
const THIRD_PARTY: &[ThirdParty] = &[
    ThirdParty { name: "CodeMirror autocomplete", version: "6.20.4", license: "MIT" },
    ThirdParty { name: "CodeMirror commands", version: "6.11.1", license: "MIT" },
    ThirdParty { name: "CodeMirror lang-markdown", version: "6.5.2", license: "MIT" },
    ThirdParty { name: "CodeMirror lang-yaml", version: "6.1.3", license: "MIT" },
    ThirdParty { name: "CodeMirror language", version: "6.13.1", license: "MIT" },
    ThirdParty { name: "CodeMirror legacy-modes", version: "6.5.5", license: "MIT" },
    ThirdParty { name: "CodeMirror search", version: "6.7.2", license: "MIT" },
    ThirdParty { name: "CodeMirror state", version: "6.7.6", license: "MIT" },
    ThirdParty { name: "CodeMirror view", version: "6.43.15", license: "MIT" },
    ThirdParty { name: "Lezer common", version: "1.5.4", license: "MIT" },
    ThirdParty { name: "Lezer highlight", version: "1.2.5", license: "MIT" },
    ThirdParty { name: "Lezer html", version: "1.3.13", license: "MIT" },
    ThirdParty { name: "Lezer lr", version: "1.4.11", license: "MIT" },
    ThirdParty { name: "Lezer markdown", version: "1.8.1", license: "MIT" },
    ThirdParty { name: "Graphviz (viz.js)", version: "3.31.0", license: "MIT" },
    ThirdParty { name: "Mermaid", version: "12.3.0", license: "MIT" },
    ThirdParty { name: "mdast-util-from-markdown", version: "2.1.0", license: "MIT" },
    ThirdParty { name: "mdast-util-gfm", version: "3.1.0", license: "MIT" },
    ThirdParty { name: "mdast-util-math", version: "3.0.0", license: "MIT" },
    ThirdParty { name: "micromark-extension-gfm", version: "3.0.0", license: "MIT" },
    ThirdParty { name: "micromark-extension-math", version: "3.1.0", license: "MIT" },
];

/// The "Third-party licenses" block: one line per component.
pub fn third_party_licenses_text() -> String {
    let mut text = String::from("Third-party licenses:");
    for component in THIRD_PARTY {
        text.push_str(&format!("\n- {} v{} — {}", component.name, component.version, component.license));
    }
    text
}

/// Complete license notice including SuperMark's MIT license, upstream MarkEdit attribution,
/// bundled font licenses, and runtime third-party packages.
pub fn all_licenses_text() -> String {
    format!(
        "SuperMark-Edit — MIT License\nCopyright (c) 2026 firegong\n\n\
        Permission is hereby granted, free of charge, to any person obtaining a copy of this software \
        and associated documentation files (the \"Software\"), to deal in the Software without restriction, \
        including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, \
        and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, \
        subject to the following conditions:\n\n\
        The above copyright notice and this permission notice shall be included in all copies or substantial \
        portions of the Software.\n\n\
        Upstream attribution:\n\
        - MarkEdit (MIT License, Copyright (c) 2023 MarkEdit.app / cyanzhong and contributors)\n\n\
        Bundled fonts:\n\
        - Pretendard (OFL-1.1, Copyright (c) 2021 Kil Hyung-jin)\n\
        - D2Coding (OFL-1.1, Copyright (c) 2016-2024 NAVER Corp.)\n\n{}",
        third_party_licenses_text()
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn license_notice_includes_supermark_mit_fonts_and_runtime_deps() {
        let notice = all_licenses_text();
        assert!(notice.contains("SuperMark-Edit — MIT License"));
        assert!(notice.contains("Copyright (c) 2026 firegong"));
        assert!(notice.contains("MarkEdit (MIT License"));
        assert!(notice.contains("Pretendard (OFL-1.1"));
        assert!(notice.contains("D2Coding (OFL-1.1"));
        assert!(notice.contains("Mermaid v12.3.0 — MIT"));
        assert!(notice.contains("Graphviz (viz.js) v3.31.0 — MIT"));
    }
}
