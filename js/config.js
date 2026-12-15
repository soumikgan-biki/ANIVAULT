/**
 * ANIVAULT Public Client Configuration
 * Reads public keys injected via /env.js (from .env) or falls back to local values here.
 * NEVER put secret keys (service_role, Google client_secret, Turnstile secret) in frontend code.
 */
const runtimeEnv = (typeof window !== 'undefined' && window.__ANIVAULT_ENV__) || {};

export const ANIVAULT_CONFIG = {
  SUPABASE_URL: runtimeEnv.SUPABASE_URL || '',
  SUPABASE_ANON_KEY: runtimeEnv.SUPABASE_ANON_KEY || '',
  TURNSTILE_SITE_KEY: runtimeEnv.TURNSTILE_SITE_KEY || '',
  TURNSTILE_SITEVERIFY_ENABLED: Boolean(runtimeEnv.TURNSTILE_SITEVERIFY_ENABLED),
  ACCOUNT_DELETE_ENABLED: Boolean(runtimeEnv.ACCOUNT_DELETE_ENABLED),
  DISCORD_INVITE_URL: runtimeEnv.DISCORD_INVITE_URL || '',
};
