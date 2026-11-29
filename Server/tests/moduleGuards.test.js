import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

// Static guards (S3.9) — cheap checks that catch the failure modes CI exists for.

/**
 * Recursively list .js files under a directory, relative to the server root.
 * Uses readdir instead of `fs/promises.glob` so the guard runs on Node 20 too.
 */
const listJsFiles = async (dir, out = []) => {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) await listJsFiles(full, out);
        else if (entry.isFile() && entry.name.endsWith('.js')) out.push(full);
    }
    return out;
};

describe('Module import guards (S3.9)', () => {
    test('every model declares a default export', async () => {
        const files = await listJsFiles('models');
        assert.ok(files.length > 20, `expected many models, found ${files.length}`);
        for (const file of files) {
            const mod = await import(pathToFileURL(path.resolve(file)).href);
            // Some models export named collections only (e.g. JobRun: { JobLock, JobRun })
            assert.ok(mod.default || Object.values(mod).some(v => v?.schema), `${file} exports no model`);
        }
    });

    test('every route file exports an Express router', async () => {
        const files = await listJsFiles('routes');
        for (const file of files) {
            const mod = await import(pathToFileURL(path.resolve(file)).href);
            assert.ok(typeof mod.default === 'function', `${file} has no default router export`);
        }
    });

    test('no controller/route re-declares its own zod object schemas', async () => {
        // S3.6: schemas live in validation/ only. Kitchen/poll/shopping/TOTP/admin
        // ids were the last offenders.
        const offenders = [];
        for (const dir of ['routes', 'controllers']) {
            for (const file of await listJsFiles(dir)) {
                if (/validation[/\\]/.test(file)) continue;
                const src = await fs.readFile(file, 'utf8');
                const localSchemas = [...src.matchAll(/^(?:const|let) (\w+Schema) = z\.object\(/gm)].map(m => m[1]);
                if (localSchemas.length) offenders.push(`${file}: ${localSchemas.join(', ')}`);
            }
        }
        assert.deepEqual(offenders, [], 'move these inline schemas into validation/');
    });
});
