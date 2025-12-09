import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Simple regex-based import parser (good enough for most cases)
const parseImports = (code) => {
  const imports = [];

  // Match: import ... from 'source'
  const importRegex = /import\s+(?:(?:[\w*\s{},]*)\s+from\s+)?['"]([^'"]+)['"]/g;

  let match;
  while ((match = importRegex.exec(code)) !== null) {
    imports.push(match[1]);
  }

  // Also match dynamic imports: import('source')
  const dynamicImportRegex = /import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  while ((match = dynamicImportRegex.exec(code)) !== null) {
    imports.push(match[1]);
  }

  return [...new Set(imports)]; // Deduplicate
};

// Resolve import specifier to absolute path
const resolveImport = (specifier, fromFile) => {
  // Node built-ins - keep as-is (can't be bundled)
  if (specifier.startsWith('node:')) {
    return null;
  }

  // Relative imports
  if (specifier.startsWith('.')) {
    const resolved = path.resolve(path.dirname(fromFile), specifier);
    // Try with .js extension if it doesn't exist
    if (fs.existsSync(resolved)) {
      return resolved;
    }
    if (fs.existsSync(resolved + '.js')) {
      return resolved + '.js';
    }
    if (fs.existsSync(resolved + '.ts')) {
      return resolved + '.ts';
    }
    // Try as directory with index.js
    if (fs.existsSync(path.join(resolved, 'index.js'))) {
      return path.join(resolved, 'index.js');
    }
    return resolved;
  }

  // node_modules imports
  const nodeModulesPath = path.join(__dirname, 'node_modules', specifier);

  // Check if it's a package
  const packageJsonPath = path.join(nodeModulesPath, 'package.json');
  if (fs.existsSync(packageJsonPath)) {
    const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));

    // Try different entry points (prefer main for CJS compatibility)
    const mainFile = pkg.main || pkg.module || 'index.js';
    const resolvedMain = path.join(nodeModulesPath, mainFile);

    if (fs.existsSync(resolvedMain)) {
      return resolvedMain;
    }
  }

  // Direct file in node_modules
  if (fs.existsSync(nodeModulesPath + '.js')) {
    return nodeModulesPath + '.js';
  }
  if (fs.existsSync(nodeModulesPath + '.mjs')) {
    return nodeModulesPath + '.mjs';
  }

  return null;
};

// Build dependency graph
const buildDependencyGraph = (entryPoint) => {
  const modules = new Map(); // path -> { code, imports, id }
  const visited = new Set();
  let moduleId = 0;

  const visit = (filePath) => {
    if (!filePath || visited.has(filePath)) {
      return;
    }

    visited.add(filePath);

    if (!fs.existsSync(filePath)) {
      console.warn(`Warning: File not found: ${filePath}`);
      return;
    }

    const code = fs.readFileSync(filePath, 'utf8');
    const imports = parseImports(code);
    const resolvedImports = [];

    for (const imp of imports) {
      const resolved = resolveImport(imp, filePath);
      if (resolved) {
        resolvedImports.push({ specifier: imp, path: resolved });
        visit(resolved);
      } else if (!imp.startsWith('node:')) {
        console.warn(`Warning: Could not resolve import "${imp}" from ${filePath}`);
      }
    }

    modules.set(filePath, {
      id: moduleId++,
      code,
      imports: resolvedImports,
      path: filePath
    });
  };

  visit(entryPoint);

  return modules;
};

// Generate module ID from path
const getModuleId = (filePath) => {
  return filePath
    .replace(__dirname, '')
    .replace(/^\//, '')
    .replace(/\\/g, '/')
    .replace(/\.js$/, '')
    .replace(/\.ts$/, '');
};

// Topological sort for modules
const topologicalSort = (modules) => {
  const sorted = [];
  const visited = new Set();
  const visiting = new Set();

  const visit = (filePath) => {
    if (visited.has(filePath)) return;
    if (visiting.has(filePath)) {
      // Circular dependency - just continue
      return;
    }

    const moduleInfo = modules.get(filePath);
    if (!moduleInfo) {
      // Module not in graph, skip it
      return;
    }

    visiting.add(filePath);

    for (const imp of moduleInfo.imports) {
      visit(imp.path);
    }

    visiting.delete(filePath);
    visited.add(filePath);
    sorted.push([filePath, moduleInfo]);
  };

  for (const filePath of modules.keys()) {
    visit(filePath);
  }

  return sorted;
};

// Helper to escape regex special characters
const escapeRegex = (str) => {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
};

// Main
const entryPoint = path.join(__dirname, 'compiler', 'wrap.js');
const outputPath = path.join(__dirname, 'porffor-bundle.js');

// Additionally, explicitly add common dependencies that might be dynamically imported
const additionalDependencies = [
  'acorn',
  'node-repl-polyfill',
  '@babel/parser',
  'hermes-parser',
  'meriyah',
  'oxc-parser'
];

// Modified bundle function to handle multiple entry points
const bundleMultiple = (mainEntry, deps, outputPath) => {
  console.log('Building dependency graph...');
  const modules = buildDependencyGraph(mainEntry);

  // Add additional dependencies
  for (const dep of deps) {
    try {
      const depPath = resolveImport(dep, mainEntry);
      if (depPath && fs.existsSync(depPath)) {
        console.log(`Adding dependency: ${dep}`);
        const depModules = buildDependencyGraph(depPath);
        // Merge into main modules
        for (const [key, value] of depModules) {
          if (!modules.has(key)) {
            modules.set(key, value);
          }
        }
      }
    } catch (e) {
      console.warn(`Could not add dependency ${dep}: ${e.message}`);
    }
  }

  console.log(`Found ${modules.size} modules`);

  // Generate bundle (rest is same as bundle function)
  const bundleLines = [];

  // Add header
  bundleLines.push('// Porffor Bundle - Generated by bundle.js');
  bundleLines.push('// This file contains all Porffor source code and dependencies in a single file');
  bundleLines.push('// Entry point: ' + path.relative(__dirname, mainEntry));
  bundleLines.push('// Generated: ' + new Date().toISOString());
  bundleLines.push('');
  bundleLines.push('// ============================================================================');
  bundleLines.push('// Module System');
  bundleLines.push('// ============================================================================');
  bundleLines.push('');
  bundleLines.push('const __modules = {};');
  bundleLines.push('const __moduleCache = {};');
  bundleLines.push('');
  bundleLines.push('const __require = (id) => {');
  bundleLines.push('  if (__moduleCache[id]) return __moduleCache[id].exports;');
  bundleLines.push('  ');
  bundleLines.push('  const module = { exports: {} };');
  bundleLines.push('  __moduleCache[id] = module;');
  bundleLines.push('  ');
  bundleLines.push('  __modules[id](module, module.exports, __require);');
  bundleLines.push('  ');
  bundleLines.push('  return module.exports;');
  bundleLines.push('};');
  bundleLines.push('');
  bundleLines.push('// ============================================================================');
  bundleLines.push('// Modules');
  bundleLines.push('// ============================================================================');
  bundleLines.push('');

  // Sort modules in topological order (dependencies first)
  const sortedModules = topologicalSort(modules);

  // Add each module (using same logic as original bundle function)
  for (const [filePath, moduleInfo] of sortedModules) {
    const moduleId = getModuleId(filePath);
    const relPath = path.relative(__dirname, filePath);

    bundleLines.push('');
    bundleLines.push('// ----------------------------------------------------------------------------');
    bundleLines.push(`// Module: ${relPath}`);
    bundleLines.push('// ----------------------------------------------------------------------------');
    bundleLines.push('');
    bundleLines.push(`__modules["${moduleId}"] = (module, exports, require) => {`);
    bundleLines.push('');

    // Determine if this is a CommonJS module (from node_modules typically)
    const isCommonJS = /(?:module\.exports|exports\.|exports\s*=)/.test(moduleInfo.code) &&
                        !/(?:^|\n)\s*(?:import|export)\s/.test(moduleInfo.code);

    // Transform the module code
    let transformedCode = moduleInfo.code;

    // If it's already CommonJS, wrap it with minimal changes
    if (isCommonJS) {
      // CommonJS modules already use module, exports, and possibly require
      // Just need to replace any external requires
      for (const imp of moduleInfo.imports) {
        const importedModuleId = getModuleId(imp.path);
        transformedCode = transformedCode.replace(
          new RegExp(`require\\s*\\(\\s*['"]${escapeRegex(imp.specifier)}['"]\\s*\\)`, 'g'),
          `require("${importedModuleId}")`
        );
      }
    } else {
      // ES Module - convert to CommonJS
      // Replace imports with require calls
      for (const imp of moduleInfo.imports) {
        const importedModuleId = getModuleId(imp.path);

        // Handle different import styles
        // import foo from './bar' -> const foo = require('./bar').default || require('./bar')
        transformedCode = transformedCode.replace(
          new RegExp(`import\\s+([\\w]+)\\s+from\\s+['"]${escapeRegex(imp.specifier)}['"]`, 'g'),
          `const $1 = require("${importedModuleId}").default || require("${importedModuleId}")`
        );

        // import { a, b } from './bar' -> const { a, b } = require('./bar')
        transformedCode = transformedCode.replace(
          new RegExp(`import\\s+{([^}]+)}\\s+from\\s+['"]${escapeRegex(imp.specifier)}['"]`, 'g'),
          `const {$1} = require("${importedModuleId}")`
        );

        // import * as foo from './bar' -> const foo = require('./bar')
        transformedCode = transformedCode.replace(
          new RegExp(`import\\s+\\*\\s+as\\s+([\\w]+)\\s+from\\s+['"]${escapeRegex(imp.specifier)}['"]`, 'g'),
          `const $1 = require("${importedModuleId}")`
        );

        // Dynamic imports: await import('./bar') -> await Promise.resolve(require('./bar'))
        transformedCode = transformedCode.replace(
          new RegExp(`import\\s*\\(\\s*['"]${escapeRegex(imp.specifier)}['"]\\s*\\)`, 'g'),
          `Promise.resolve(require("${importedModuleId}"))`
        );
      }

      // Handle node: imports - keep them as actual imports (they need to be external)
      const hasNodeImports = /import\s*\(?\s*['"]node:/.test(moduleInfo.code);
      const hasAwaitImport = /await\s+import\s*\(/.test(moduleInfo.code);

      if (hasAwaitImport || hasNodeImports) {
        bundleLines.push('(async () => {');
        bundleLines.push('');
      }

      // Handle exports for ES modules
      transformedCode = transformedCode.replace(
        /export\s+default\s+/g,
        'module.exports.default = module.exports = '
      );

      transformedCode = transformedCode.replace(
        /export\s+{([^}]+)}/g,
        (match, exports) => {
          const exportNames = exports.split(',').map(e => e.trim());
          return exportNames.map(name => {
            const [from, to] = name.split(/\s+as\s+/).map(s => s.trim());
            const exportName = to || from;
            return `module.exports.${exportName} = ${from};`;
          }).join(' ');
        }
      );

      transformedCode = transformedCode.replace(
        /export\s+(const|let|var|function|class)\s+(\w+)/g,
        (match, keyword, name) => {
          return `${keyword} ${name}`;
        }
      );

      // Add export assignments after declarations
      transformedCode = transformedCode.replace(
        /((?:const|let|var|function|class)\s+(\w+)[^;]*(?:;|}|\n))/g,
        (match, declaration, name) => {
          // Check if this was originally an export
          const beforeMatch = transformedCode.substring(0, transformedCode.indexOf(match));
          const lastExportIndex = beforeMatch.lastIndexOf('export');
          const declarationIndex = transformedCode.indexOf(match);

          // If there was an export keyword right before this, add the export
          if (lastExportIndex !== -1 && declarationIndex - lastExportIndex < 50) {
            return declaration + `\nmodule.exports.${name} = ${name};`;
          }
          return declaration;
        }
      );
    }

    bundleLines.push(transformedCode);
    bundleLines.push('');

    if (!isCommonJS) {
      const hasAwaitImport = /await\s+import\s*\(/.test(moduleInfo.code);
      const hasNodeImports = /import\s*\(?\s*['"]node:/.test(moduleInfo.code);

      if (hasAwaitImport || hasNodeImports) {
        bundleLines.push('})();');
        bundleLines.push('');
      }
    }

    bundleLines.push('};');
    bundleLines.push('');
  }

  // Add entry point execution
  bundleLines.push('');
  bundleLines.push('// ============================================================================');
  bundleLines.push('// Entry Point');
  bundleLines.push('// ============================================================================');
  bundleLines.push('');
  bundleLines.push(`export default __require("${getModuleId(mainEntry)}");`);
  bundleLines.push('');

  // Write to file
  const bundleContent = bundleLines.join('\n');
  fs.writeFileSync(outputPath, bundleContent, 'utf8');

  console.log(`Bundle written to ${outputPath}`);
  console.log(`Total size: ${(bundleContent.length / 1024 / 1024).toFixed(2)} MB`);
};

bundleMultiple(entryPoint, additionalDependencies, outputPath);
