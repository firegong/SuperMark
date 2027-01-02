import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test, afterEach } from '@jest/globals';
import {
  I18N_MESSAGES,
  SUPPORTED_UI_LANGUAGES,
  t,
  type UiLanguage,
} from '../src/chrome/i18n';
import { createCompileModal } from '../src/chrome/compileModal';
import { SLASH_COMMANDS } from '../src/modules/completion/slashCommands';

const NON_EN_LANGS = SUPPORTED_UI_LANGUAGES.filter(l => l !== 'en') as Exclude<UiLanguage, 'en'>[];

function setUiLanguage(lang: UiLanguage): void {
  document.documentElement.dataset.uiLanguage = lang;
  window.dispatchEvent(new CustomEvent('markedit-language-changed', { detail: { language: lang } }));
}

function extractPlaceholders(str: string): string[] {
  return [...str.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map(m => m[1]).sort();
}

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== '@vendor' && !full.endsWith(`${path.sep}chrome${path.sep}i18n`)) {
        results.push(...collectSourceFiles(full));
      }
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
      results.push(full);
    }
  }
  return results;
}

describe('Multilingual UI Localization Guardrails', () => {
  afterEach(() => {
    delete document.documentElement.dataset.uiLanguage;
    document.body.innerHTML = '';
  });

  test('every I18N_MESSAGES entry has non-empty translations and matching placeholders for all 7 non-English languages', () => {
    const keys = Object.keys(I18N_MESSAGES);
    expect(keys.length).toBeGreaterThan(400);

    const incomplete: string[] = [];
    const placeholderMismatches: string[] = [];

    for (const key of keys) {
      const entry = I18N_MESSAGES[key];
      const expectedTokens = extractPlaceholders(key);
      for (const lang of NON_EN_LANGS) {
        const value = entry[lang];
        if (typeof value !== 'string' || value.trim().length === 0) {
          incomplete.push(`${key} [${lang}]`);
          continue;
        }
        const actualTokens = extractPlaceholders(value);
        if (expectedTokens.join(',') !== actualTokens.join(',')) {
          placeholderMismatches.push(`${key} [${lang}]: expected {${expectedTokens.join(',')}} got {${actualTokens.join(',')}}`);
        }
      }
    }

    expect(incomplete).toEqual([]);
    expect(placeholderMismatches).toEqual([]);
  });

  test('every static t() / tf() call across src/ exists in I18N_MESSAGES', () => {
    const srcRoot = path.resolve(__dirname, '../src');
    const missing: string[] = [];
    const callRegex = /\btf?\(\s*(?:'([^']+)'|"([^"]+)")\s*(?:,|\))/g;

    for (const filePath of collectSourceFiles(srcRoot)) {
      if (filePath.endsWith('i18n.ts')) {
        continue;
      }
      const source = fs.readFileSync(filePath, 'utf8');
      let match = callRegex.exec(source);
      while (match !== null) {
        const after = source.slice(match.index + match[0].length, match.index + match[0].length + 45);
        const hasInlineOverride = match[0].endsWith(',') && /^\s*\{[^}]*\bko\s*:/.test(after);
        if (!hasInlineOverride) {
          const rawKey = match[1] || match[2] || '';
          const key = rawKey.replace(/\\([\\'"nrt])/g, (_, ch: string) => {
            if (ch === 'n') return '\n';
            if (ch === 'r') return '\r';
            if (ch === 't') return '\t';
            return ch;
          });
          if (!Object.prototype.hasOwnProperty.call(I18N_MESSAGES, key)) {
            missing.push(`${path.relative(srcRoot, filePath)}: "${key}"`);
          }
        }
        match = callRegex.exec(source);
      }
    }

    expect(missing).toEqual([]);
  });

  test('every authoringText() call in src/chrome/authoring/ has a complete 8-language entry in I18N_MESSAGES', () => {
    const authoringRoot = path.resolve(__dirname, '../src/chrome/authoring');
    const missing: string[] = [];
    const callRegex = /\bauthoringText\(\s*(?:'[^']*'|"[^"]*")\s*,\s*(?:'([^']+)'|"([^"]+)")\s*\)/g;

    for (const filePath of collectSourceFiles(authoringRoot)) {
      const source = fs.readFileSync(filePath, 'utf8');
      let match = callRegex.exec(source);
      while (match !== null) {
        const key = match[1] || match[2];
        if (!Object.prototype.hasOwnProperty.call(I18N_MESSAGES, key)) {
          missing.push(`${path.relative(authoringRoot, filePath)}: "${key}"`);
        }
        match = callRegex.exec(source);
      }
    }

    expect(missing).toEqual([]);
  });

  test('createCompileModal translates UI across all 8 languages with zero Hangul leakage in non-Korean locales and updates live', () => {
    const modal = createCompileModal({ onClose: () => undefined, initialFolderPath: '/mock-i18n' });
    document.body.appendChild(modal.element);

    const unifiedSelect = modal.element.querySelector<HTMLSelectElement>('select[data-role="output-target"]');
    expect(unifiedSelect).not.toBeNull();

    const inspectAllTabs = (lang: UiLanguage) => {
      // Check PDF format box too so PDF labels are exercised.
      if (unifiedSelect !== null) {
        unifiedSelect.value = 'pdf';
        unifiedSelect.dispatchEvent(new Event('change'));
      }
      const checkText = (label: string) => {
        if (lang !== 'ko') {
          const match = /[가-힣]+/.exec(label);
          expect(match === null ? null : `${lang}: leaked Hangul "${match[0]}" in "${label.slice(0, 80)}"`).toBeNull();
        }
      };

      // Check all buttons, labels, section heads, optgroup labels, and options across right-pane tabs.
      const tabs = Array.from(modal.element.querySelectorAll<HTMLButtonElement>('.markedit-compile-right-tab'));
      for (const tabBtn of tabs) {
        tabBtn.click();
        modal.element
          .querySelectorAll('button, label, option, optgroup, .markedit-compile-section-head, .markedit-compile-subhead, .sm-target-spec-chip, .sm-preflight-title, .markedit-compile-pdf-hint')
          .forEach(el => {
            if (el.tagName === 'OPTGROUP') {
              checkText(el.getAttribute('label') ?? '');
            } else {
              // Exclude dynamic user profile name (defaults to Korean only when created under ko).
              if (el.classList.contains('markedit-compile-profile-item')) {
                return;
              }
              checkText(el.textContent);
            }
          });
      }

      // Switch back to EPUB 3 for next assertions.
      const curSelect = modal.element.querySelector<HTMLSelectElement>('select[data-role="output-target"]');
      if (curSelect !== null) {
        curSelect.value = 'epub:apple-books';
        curSelect.dispatchEvent(new Event('change'));
      }
    };

    for (const lang of SUPPORTED_UI_LANGUAGES) {
      setUiLanguage(lang);
      expect(modal.element.textContent).toContain(t('Save Profile'));
      expect(modal.element.textContent).toContain(t('Compile…'));
      expect(modal.element.textContent).toContain(t('Output Format & Store Target'));
      if (lang !== 'en') {
        expect(t('Save Profile')).not.toBe('Save Profile');
        expect(t('Output Format & Store Target')).not.toBe('Output Format & Store Target');
      }
      inspectAllTabs(lang);
    }

    // Verify dynamic live switching from en -> ko -> ja -> de
    setUiLanguage('en');
    expect(modal.element.textContent).toContain('Save Profile');
    setUiLanguage('ko');
    expect(modal.element.textContent).toContain('프로필 저장');
    setUiLanguage('ja');
    expect(modal.element.textContent).toContain('プロファイルを保存');
    setUiLanguage('de');
    expect(modal.element.textContent).toContain('Profil speichern');

    modal.close();
  });

  test('slash commands localize labels and categories across all 8 languages', () => {
    for (const lang of SUPPORTED_UI_LANGUAGES) {
      setUiLanguage(lang);
      expect(SLASH_COMMANDS.length).toBeGreaterThan(10);
      for (const item of SLASH_COMMANDS) {
        const label = t(item.label);
        const category = t(item.category);
        expect(label.trim().length).toBeGreaterThan(0);
        expect(category.trim().length).toBeGreaterThan(0);
        expect(Object.prototype.hasOwnProperty.call(I18N_MESSAGES, item.label)).toBe(true);
        expect(Object.prototype.hasOwnProperty.call(I18N_MESSAGES, item.category)).toBe(true);
        if (lang !== 'ko') {
          expect(/[가-힣]/.test(label)).toBe(false);
          expect(/[가-힣]/.test(category)).toBe(false);
        }
      }
    }
  });
});
