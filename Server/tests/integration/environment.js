// Disposable integration credentials. Local developer secrets and providers stay outside test flows.
Object.assign(process.env, {
    NODE_ENV: 'test',
    JWT_SECRET: 'integration-access-key',
    JWT_REFRESH_SECRET: 'integration-refresh-key',
    SESSION_SECRET: 'integration-session-key',
    GOOGLE_CLIENT_ID: 'integration-client',
    GOOGLE_CLIENT_SECRET: 'integration-client-secret',
    TOTP_ENCRYPTION_KEY: 'integration-totp-key',
    FRONTEND_URL: 'http://localhost:5174',
    ADMIN_PANEL_KEY: '',
    SMTP_HOST: '',
    WHATSAPP_TOKEN: '',
    CAPTCHA_PROVIDER: 'off',
});
