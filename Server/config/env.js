import dotenv from 'dotenv';

// ---------------------------------------------------------------------------
// Single place that loads environment variables.
//
// This MUST be imported before any module that reads process.env at import time
// (config/passportJs.js throws if GOOGLE_* is missing). ES modules evaluate the
// whole import graph before a module's body runs, so a `dotenv.config()` call
// sitting further down in app.js would execute TOO LATE. Importing this module
// first guarantees the ordering.
//
// Path selection:
//   • test    → `./.env.test` (empty placeholder) so test runs never read a
//               developer's real .env (live Atlas URI, SMTP/JWT secrets)
//   • local   → `./.env`
//   • Vercel  → no .env file exists; the platform injects the variables, and a
//               missing file is not an error
//
// dotenv.config() with no path always loads `./.env` and ignores
// DOTENV_CONFIG_PATH, so the path is passed explicitly.
// ---------------------------------------------------------------------------

if (!globalThis.__MEALMATE_ENV_LOADED__) {
    globalThis.__MEALMATE_ENV_LOADED__ = true;

    if (!process.env.DOTENV_CONFIG_PATH && process.env.NODE_ENV === 'test') {
        process.env.DOTENV_CONFIG_PATH = './.env.test';
    }

    try {
        const result = dotenv.config(
            process.env.DOTENV_CONFIG_PATH
                ? { path: process.env.DOTENV_CONFIG_PATH }
                : { quiet: true }
        );
        if (result.error && result.error.code !== 'ENOENT') throw result.error;
    } catch (err) {
        if (process.env.NODE_ENV !== 'production') {
            console.warn('[env] dotenv:', err.message);
        }
    }
}
