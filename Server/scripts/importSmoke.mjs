import 'dotenv/config';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Module-import smoke test (S3.9): every route/controller/service/model must be
// loadable. A syntax or import error in a route file silently kills its endpoints
// while pure rule tests still pass — this catches that before deployment.

const roots = ['routes', 'controllers', 'services', 'models', 'validation', 'utils', 'middleware'];
const skip = new Set(['config/passportJs.js', 'middleware/receiptUpload.js']);
let failures = 0;
let loaded = 0;

// Recursive walk instead of fs.glob (Node 22+ only) so the check also runs on
// Node 20. Yields posix-style relative paths, matching the skip set.
async function* walk(dir, rel = '') {
    let entries;
    try {
        entries = await readdir(dir, { withFileTypes: true });
    } catch (err) {
        if (err.code === 'ENOENT') return; // root not present in this checkout
        throw err;
    }
    for (const entry of entries) {
        const relPath = rel ? `${rel}/${entry.name}` : entry.name;
        if (entry.isDirectory()) yield* walk(path.join(dir, entry.name), relPath);
        else if (entry.name.endsWith('.js')) yield { file: relPath, absolute: path.join(dir, entry.name) };
    }
}

for (const root of roots) {
    for await (const { file, absolute } of walk(root, root)) {
        if (skip.has(file)) continue;
        try {
            // pathToFileURL is required on Windows (bare `d:\...` is not a valid ESM specifier)
            await import(pathToFileURL(absolute).href);
            loaded++;
        } catch (err) {
            failures++;
            console.error(`FAIL ${file}: ${err.message}`);
        }
    }
}

console.log(`import smoke: ${loaded} modules loaded, ${failures} failures`);
if (failures) process.exitCode = 1;
