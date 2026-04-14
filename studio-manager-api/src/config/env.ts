function getEnv(key: string, defaultValue?: string): string {
  const value = process.env[key] ?? defaultValue;
  if (value === undefined) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

export const env = {
  PORT: parseInt(getEnv('PORT', '3000'), 10),
  NODE_ENV: getEnv('NODE_ENV', 'development'),
  get LOG_LEVEL() { return getEnv('LOG_LEVEL', this.NODE_ENV === 'production' ? 'info' : 'debug'); },

  // SurrealDB
  SURREALDB_URL: getEnv('SURREALDB_URL', 'http://localhost:8000'),
  SURREALDB_NAMESPACE: getEnv('SURREALDB_NAMESPACE', 'dev'),
  SURREALDB_DATABASE: getEnv('SURREALDB_DATABASE', 'dev'),
  SURREALDB_USER: getEnv('SURREALDB_USER', 'root'),
  SURREALDB_PASS: getEnv('SURREALDB_PASS', 'root'),

  // MinIO
  MINIO_ENDPOINT: getEnv('MINIO_ENDPOINT', 'localhost'),
  MINIO_PORT: parseInt(getEnv('MINIO_PORT', '9000'), 10),
  MINIO_ACCESS_KEY: getEnv('MINIO_ACCESS_KEY', 'minioadmin'),
  MINIO_SECRET_KEY: getEnv('MINIO_SECRET_KEY', 'minioadmin'),
  MINIO_BUCKET: getEnv('MINIO_BUCKET', 'uploads'),
  MINIO_USE_SSL: getEnv('MINIO_USE_SSL', 'false') === 'true',

  // Iggy (TCP) — set IGGY_ENABLED=true to activate
  IGGY_ENABLED: getEnv('IGGY_ENABLED', 'false') === 'true',
  IGGY_TCP_URL: getEnv('IGGY_TCP_URL', 'localhost:8090'),
  IGGY_USERNAME: getEnv('IGGY_USERNAME', 'iggy'),
  IGGY_PASSWORD: getEnv('IGGY_PASSWORD', 'iggy'),

  // Firebase Admin SDK (optional — leave empty to disable Firebase auth)
  FIREBASE_PROJECT_ID: getEnv('FIREBASE_PROJECT_ID', ''),
  FIREBASE_CLIENT_EMAIL: getEnv('FIREBASE_CLIENT_EMAIL', ''),
  /** Base64-encoded private key (avoids newline issues in .env) */
  FIREBASE_PRIVATE_KEY: getEnv('FIREBASE_PRIVATE_KEY', ''),
  /** Firebase Web API key — used for REST API calls (applyActionCode) */
  FIREBASE_API_KEY: getEnv('FIREBASE_API_KEY', ''),

  // SMTP (Email)
  SMTP_HOST: getEnv('SMTP_HOST', ''),
  SMTP_PORT: parseInt(getEnv('SMTP_PORT', '587'), 10),
  SMTP_SECURE: getEnv('SMTP_SECURE', 'false') === 'true',
  SMTP_USER: getEnv('SMTP_USER', ''),
  SMTP_PASSWORD: getEnv('SMTP_PASSWORD', ''),
  EMAIL_FROM: getEnv('EMAIL_FROM', ''),

  // Frontend
  FRONTEND_URL: getEnv('FRONTEND_URL', 'http://localhost:5173'),

  // Stripe (subscription billing). Leave keys empty in dev/test to disable
  // Stripe-touching code paths (Checkout / webhook will refuse to run rather
  // than hit Stripe with bad creds). The gate stays off until the catalog +
  // founding-customer comp subscriptions are seeded — see BILLING_ROLLOUT.md.
  STRIPE_SECRET_KEY: getEnv('STRIPE_SECRET_KEY', ''),
  STRIPE_WEBHOOK_SECRET: getEnv('STRIPE_WEBHOOK_SECRET', ''),
  SUBSCRIPTION_GATE_ENABLED: getEnv('SUBSCRIPTION_GATE_ENABLED', 'false') === 'true',
  STRIPE_CHECKOUT_SUCCESS_URL: getEnv('STRIPE_CHECKOUT_SUCCESS_URL', 'http://localhost:5173/billing/success'),
  STRIPE_CHECKOUT_CANCEL_URL: getEnv('STRIPE_CHECKOUT_CANCEL_URL', 'http://localhost:5173/billing/cancel'),
  STRIPE_CUSTOMER_PORTAL_RETURN_URL: getEnv('STRIPE_CUSTOMER_PORTAL_RETURN_URL', 'http://localhost:5173/billing'),
} as const;

export type Env = typeof env;

// ─── Startup validation ───────────────────────────────────────────────────────

function validateEnv(): void {
  const errors: string[] = [];

  if (env.NODE_ENV === 'production') {
    if (env.SURREALDB_PASS === 'root')
      errors.push('SURREALDB_PASS must not be "root" in production');
    if (env.MINIO_ACCESS_KEY === 'minioadmin')
      errors.push('MINIO_ACCESS_KEY must not be the default in production');
    if (env.MINIO_SECRET_KEY === 'minioadmin')
      errors.push('MINIO_SECRET_KEY must not be the default in production');
    // If the subscription gate is on in prod, Stripe must be configured —
    // otherwise the Checkout / webhook routes return 500 the first time
    // someone tries to renew.
    if (env.SUBSCRIPTION_GATE_ENABLED && env.STRIPE_SECRET_KEY === '')
      errors.push('STRIPE_SECRET_KEY must be set when SUBSCRIPTION_GATE_ENABLED=true');
    if (env.SUBSCRIPTION_GATE_ENABLED && env.STRIPE_WEBHOOK_SECRET === '')
      errors.push('STRIPE_WEBHOOK_SECRET must be set when SUBSCRIPTION_GATE_ENABLED=true');
  }

  if (errors.length > 0) {
    console.error('\n❌ Environment validation failed:');
    errors.forEach((e) => console.error(`  • ${e}`));
    console.error('');
    process.exit(1);
  }
}

validateEnv();
