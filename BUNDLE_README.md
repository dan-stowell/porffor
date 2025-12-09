# Porffor Bundle

This directory contains a bundler that combines all Porffor source code and dependencies into a single, human-readable JavaScript file.

## Overview

The bundler (`bundle.js`) creates `porffor-bundle.js` - a ~3.4MB single-file distribution of the entire Porffor compiler with all dependencies included.

### Features

- ✅ **Human readable**: No minification or obfuscation
- ✅ **No tree shaking**: All code is preserved as-is
- ✅ **Self-contained**: Includes all dependencies (acorn, babel, hermes-parser, etc.)
- ✅ **Module system**: Uses a simple CommonJS-style require/module.exports system
- ✅ **Clear structure**: Each module is clearly labeled with its path

## Usage

### Creating the Bundle

```bash
node bundle.js
```

This will generate `porffor-bundle.js` in the current directory.

### Using the Bundle

The bundle exports the Porffor compiler wrapper as its default export:

```javascript
import porffor from './porffor-bundle.js';

// Use porffor compiler
```

## What's Included

The bundle includes:

### Porffor Source Code (20 modules)
- All compiler modules from `/compiler`
- Core utilities, parsers, code generators
- Built-in functions (precompiled)
- WebAssembly specifications and assembler

### Dependencies (6 modules)
- **acorn**: Default JavaScript parser
- **node-repl-polyfill**: REPL support
- **@babel/parser**: TypeScript and modern JS parsing
- **hermes-parser**: Alternative parser
- **meriyah**: Fast ECMAScript parser
- **oxc-parser**: Oxidation compiler parser

### Not Included (External Dependencies)

The following Node.js built-in modules are not bundled and must be available in the environment:

- `node:fs` - File system operations
- `node:path` - Path utilities
- `node:process` - Process information
- `node:child_process` - Child process spawning
- `node:url` - URL utilities

## Bundle Structure

```
porffor-bundle.js
├── Module System (lines 1-23)
│   ├── __modules: Object storing all module factory functions
│   ├── __moduleCache: Cache for loaded modules
│   └── __require: Module loader function
│
├── Modules (lines 24-50680)
│   ├── compiler/wasmSpec.js
│   ├── compiler/encoding.js
│   ├── compiler/builtins_precompiled.js
│   ├── ... (20 Porffor modules)
│   ├── node_modules/acorn/dist/acorn.js
│   ├── node_modules/@babel/parser/lib/index.js
│   └── ... (6 dependency modules)
│
└── Entry Point (lines 50681-50691)
    └── Exports the main compiler wrapper
```

## Implementation Details

### Module Transformation

The bundler transforms ES modules and CommonJS modules differently:

**ES Modules** (Porffor source):
- `import` statements → `const x = require(...)`
- `export` statements → `module.exports.x = x`
- Dynamic imports → `Promise.resolve(require(...))`

**CommonJS Modules** (node_modules):
- Preserved as-is with minimal changes
- Only external `require()` calls are rewritten to use bundle IDs

### Module IDs

Each module gets a unique ID based on its path:
- Porffor modules: `compiler/wrap`, `compiler/codegen`, etc.
- Dependencies: `node_modules/acorn/dist/acorn`, etc.

### Limitations

1. **Node.js built-ins**: Cannot be bundled, must be available at runtime
2. **Dynamic requires**: Only statically analyzable imports are included
3. **Conditional imports**: Handled but may need manual verification

## File Size

- **Bundle size**: ~3.4 MB
- **Line count**: ~50,691 lines
- **Modules**: 26 total (20 Porffor + 6 dependencies)

## Maintenance

To update the bundle after changes to Porffor source:

```bash
# Install dependencies if needed
npm install

# Regenerate bundle
node bundle.js
```

The bundle includes a timestamp header showing when it was generated.
