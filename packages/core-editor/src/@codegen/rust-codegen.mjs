#!/usr/bin/env node
/* global process */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { CodeGenerator } = require('ts-gyb/dist/generator/CodeGenerator');
const { renderCode } = require('ts-gyb/dist/renderer/renderer');
const views = require('ts-gyb/dist/renderer/views');
const types = require('ts-gyb/dist/types');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const RUST_KEYWORDS = new Set([
  'as', 'async', 'await', 'break', 'const', 'continue', 'crate', 'dyn', 'else', 'enum',
  'extern', 'false', 'fn', 'for', 'if', 'impl', 'in', 'let', 'loop', 'match', 'mod',
  'move', 'mut', 'pub', 'ref', 'return', 'self', 'Self', 'static', 'struct', 'super',
  'trait', 'true', 'type', 'unsafe', 'use', 'where', 'while', 'abstract', 'become',
  'box', 'do', 'final', 'macro', 'override', 'priv', 'try', 'typeof', 'unsized',
  'virtual', 'yield',
]);

function toSnakeCase(input) {
  return input
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1_$2')
    .replace(/[^a-zA-Z0-9_]/g, '_')
    .toLowerCase();
}

function toPascalCase(input) {
  const cleaned = String(input)
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim();
  if (!cleaned) {
    return 'Variant';
  }
  const pascal = cleaned
    .split(/\s+/)
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
  return /^[0-9]/.test(pascal) ? `V${pascal}` : pascal;
}

function rustFieldIdent(tsName) {
  const snake = toSnakeCase(tsName);
  if (RUST_KEYWORDS.has(snake)) {
    return `r#${snake}`;
  }
  return snake;
}

class RustValueTransformer {
  constructor(typeNameMap = {}) {
    this.typeNameMap = typeNameMap;
  }

  convertValueType(valueType) {
    if (types.isBasicType(valueType)) {
      switch (valueType.value) {
        case types.BasicTypeValue.string:
          return 'String';
        case types.BasicTypeValue.number:
          return 'f64';
        case types.BasicTypeValue.boolean:
          return 'bool';
        default:
          return 'serde_json::Value';
      }
    }
    if (types.isInterfaceType(valueType) || types.isEnumType(valueType) || types.isUnionType(valueType)) {
      return this.convertTypeNameFromCustomMap(valueType.name);
    }
    if (types.isArraryType(valueType)) {
      return `Vec<${this.convertValueType(valueType.elementType)}>`;
    }
    if (types.isDictionaryType(valueType)) {
      const keyType = valueType.keyType === types.DictionaryKeyType.number ? 'i64' : 'String';
      return `std::collections::HashMap<${keyType}, ${this.convertValueType(valueType.valueType)}>`;
    }
    if (types.isOptionalType(valueType)) {
      return `Option<${this.convertValueType(valueType.wrappedType)}>`;
    }
    if (types.isPredefinedType(valueType)) {
      return this.typeNameMap[valueType.name] ?? valueType.name;
    }
    return 'serde_json::Value';
  }

  convertNonOptionalValueType(valueType) {
    if (types.isOptionalType(valueType)) {
      return this.convertValueType(valueType.wrappedType);
    }
    return this.convertValueType(valueType);
  }

  convertValue(value, type) {
    if (types.isBasicType(type)) {
      if (type.value === types.BasicTypeValue.boolean) {
        return value ? 'true' : 'false';
      }
      return JSON.stringify(value);
    }
    if (types.isEnumType(type)) {
      return `${type.name}::${this.convertEnumKey(value)}`;
    }
    if (types.isArraryType(type)) {
      return `vec![${value.map(el => this.convertValue(el, type.elementType)).join(', ')}]`;
    }
    if (types.isOptionalType(type)) {
      return value === null ? 'None' : `Some(${this.convertValue(value, type.wrappedType)})`;
    }
    return JSON.stringify(value);
  }

  convertEnumKey(text) {
    return toPascalCase(text);
  }

  convertTypeNameFromCustomMap(name) {
    return this.typeNameMap[name] ?? name;
  }

  null() {
    return 'None';
  }
}

function cloneView(instance, keys) {
  const out = {};
  for (const key of keys) {
    if (instance[key] !== undefined) {
      out[key] = instance[key];
    }
  }
  return out;
}

function enrichNamedTypeView(rawView) {
  const view = cloneView(rawView, [
    'typeName',
    'unionTypeName',
    'documentationLines',
    'custom',
    'enum',
    'unionType',
    'isStringType',
    'isNumberType',
    'valueType',
    'members',
    'staticMembers',
  ]);

  if (view.enum && Array.isArray(view.members)) {
    return view;
  }

  if (Array.isArray(view.members)) {
    return {
      ...view,
      members: view.members.map(member => {
        const fieldName = member.name ?? member.key ?? 'field';
        const rustName = rustFieldIdent(fieldName);
        const rawName = rustName.startsWith('r#') ? rustName.slice(2) : rustName;
        return {
          ...member,
          rustName,
          serdeRename: rawName !== fieldName && rustName === `r#${rawName}` ? fieldName : undefined,
        };
      }),
    };
  }
  return view;
}

function buildNamedTypeView(namedType, transformer) {
  let view;
  if (types.isInterfaceType(namedType.type)) {
    view = new views.InterfaceTypeView(namedType.type, namedType.source, transformer);
    const enriched = enrichNamedTypeView(view);
    enriched.custom = true;
    return enriched;
  }
  if (types.isEnumType(namedType.type)) {
    view = new views.EnumTypeView(namedType.type, namedType.source, transformer);
    const enriched = enrichNamedTypeView(view);
    enriched.enum = true;
    return enriched;
  }
  view = new views.UnionTypeView(namedType.type, transformer);
  const enriched = enrichNamedTypeView(view);
  enriched.unionType = true;
  return enriched;
}

function buildModuleView(module, transformer) {
  const associated = module.associatedTypes
    .map(t => buildNamedTypeView(t, transformer))
    .filter(view => {
      const name = view.typeName ?? view.unionTypeName ?? '';
      return name.length > 0 && !name.includes('::');
    });
  const rawModuleView = new views.ModuleView(module, associated, transformer);
  const moduleView = cloneView(rawModuleView, [
    'moduleName',
    'documentationLines',
    'customTags',
    'associatedTypes',
    'members',
    'methods',
  ]);
  moduleView.associatedTypes = associated;
  moduleView.members = (moduleView.members ?? []).map(member => ({
    ...member,
    rustName: rustFieldIdent(member.name),
    serdeRename: undefined,
  }));
  moduleView.methods = (moduleView.methods ?? []).map(rawMethod => {
    const method = cloneView(rawMethod, [
      'methodName',
      'returnType',
      'parameters',
      'documentationLines',
    ]);
    return {
      ...method,
      rustMethodName: toSnakeCase(method.methodName),
      parameters: (method.parameters ?? []).map(param => ({
        ...param,
        rustParamName: rustFieldIdent(param.name),
      })),
    };
  });
  return moduleView;
}

export function generateRustBridge(configPath = path.join(__dirname, 'config.json')) {
  const configDir = path.dirname(configPath);
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const rustConfig = config.rendering?.rust;
  if (!rustConfig) {
    throw new Error('Missing rendering.rust configuration in config.json');
  }

  const generator = new CodeGenerator(
    new Set(config.parsing.predefinedTypes ?? []),
    config.parsing.defaultCustomTags ?? {},
    Boolean(config.parsing.skipInvalidMethods),
    Boolean(config.parsing.dropInterfaceIPrefix),
  );

  const namedTargets = Object.fromEntries(
    Object.entries(config.parsing.targets).map(([name, targetCfg]) => [
      name,
      generator.parseTarget(
        targetCfg.source.map(src => path.resolve(configDir, src)),
        targetCfg.exportedInterfaceBases ? new Set(targetCfg.exportedInterfaceBases) : undefined,
        targetCfg.tsconfigPath ? path.resolve(configDir, targetCfg.tsconfigPath) : undefined,
      ),
    ]),
  );

  let sharedTypes = generator.extractTargetsSharedTypes(Object.values(namedTargets));
  sharedTypes = sharedTypes.concat(Object.values(namedTargets).flatMap(t => t.sharedTypes));

  const transformer = new RustValueTransformer(rustConfig.typeNameMap ?? {});

  // 1. Shared types
  const sharedViews = sharedTypes.map(st => buildNamedTypeView(st, transformer));
  const sharedTemplate = path.resolve(configDir, rustConfig.namedTypesTemplatePath);
  const sharedOut = path.resolve(configDir, rustConfig.namedTypesOutputPath);
  fs.mkdirSync(path.dirname(sharedOut), { recursive: true });
  fs.writeFileSync(sharedOut, renderCode(sharedTemplate, sharedViews));

  // 2. Render targets (config & native modules)
  const written = [sharedOut];
  for (const renderCfg of rustConfig.renders) {
    const target = namedTargets[renderCfg.target];
    if (!target) {
      throw new Error(`Unknown ts-gyb target: ${renderCfg.target}`);
    }
    const moduleViews = target.modules.map(m => buildModuleView(m, transformer));
    const templatePath = path.resolve(configDir, renderCfg.template);
    const outPath = path.resolve(configDir, renderCfg.outputPath);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    if (path.extname(outPath) === '') {
      fs.mkdirSync(outPath, { recursive: true });
      const modNames = [];
      for (const mv of moduleViews) {
        const modName = toSnakeCase(mv.moduleName);
        const fileOut = path.join(outPath, `${modName}.rs`);
        fs.writeFileSync(fileOut, renderCode(templatePath, mv));
        written.push(fileOut);
        modNames.push(modName);
      }
      const modRsPath = path.join(outPath, 'mod.rs');
      const modRs = [
        '//',
        '//  mod.rs',
        '//',
        '//  Generated using https://github.com/microsoft/ts-gyb',
        '//',
        '//  Don\'t modify this file manually, it\'s auto generated.',
        '',
        'use super::shared_types;',
        ...modNames.map(name => `pub mod ${name};`),
        '',
      ].join('\n');
      fs.writeFileSync(modRsPath, modRs);
      written.push(modRsPath);
    } else {
      fs.writeFileSync(outPath, renderCode(templatePath, { modules: moduleViews }));
      written.push(outPath);
    }
  }
  return written;
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  generateRustBridge();
}
