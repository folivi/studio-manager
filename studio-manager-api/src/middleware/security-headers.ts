import { Elysia } from 'elysia';

export const securityHeaders = new Elysia({ name: 'security-headers' })
  .onBeforeHandle({ as: 'global' }, ({ set }) => {
    set.headers['X-Content-Type-Options'] = 'nosniff';
    set.headers['X-Frame-Options'] = 'DENY';
    set.headers['X-XSS-Protection'] = '0';
    set.headers['Referrer-Policy'] = 'strict-origin-when-cross-origin';
    set.headers['Permissions-Policy'] = 'camera=(), microphone=(), geolocation=()';
    set.headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  });
