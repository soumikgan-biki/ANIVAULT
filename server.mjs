import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

function loadDotEnv() {
  const envPath = path.join(ROOT, '.env');
  const parsed = {};
  if (!fs.existsSync(envPath)) return parsed;
  try {
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      parsed[key] = val;
    }
  } catch {
    // ignore malformed .env
  }
  return parsed;
}

function normalizeSupabaseUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('your-project-ref')) return '';
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    return u.origin;
  } catch {
    return '';
  }
}

function getEnvConfig() {
  const fileEnv = loadDotEnv();
  const rawSupaUrl = process.env.SUPABASE_URL || fileEnv.SUPABASE_URL || '';
  const supaKey =
    process.env.SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    fileEnv.SUPABASE_ANON_KEY ||
    fileEnv.SUPABASE_PUBLISHABLE_KEY ||
    '';
  const cleanSupaKey = supaKey.includes('your-supabase') ? '' : supaKey.trim();

  return {
    port: Number(process.env.PORT || fileEnv.PORT) || 5500,
    supabaseUrl: normalizeSupabaseUrl(rawSupaUrl),
    supabaseAnonKey: cleanSupaKey,
    supabaseServiceRoleKey: (
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      fileEnv.SUPABASE_SERVICE_ROLE_KEY ||
      ''
    ).trim(),
    turnstileSiteKey: (process.env.TURNSTILE_SITE_KEY || fileEnv.TURNSTILE_SITE_KEY || '').trim(),
    turnstileSecretKey: (process.env.TURNSTILE_SECRET_KEY || fileEnv.TURNSTILE_SECRET_KEY || '').trim(),
    discordInviteUrl: (process.env.DISCORD_INVITE_URL || fileEnv.DISCORD_INVITE_URL || '').trim(),
  };
}

function readJsonBody(req, maxBytes = 16384) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.sql': 'text/plain; charset=utf-8',
};

const server = http.createServer(async (req, res) => {
  const rawUrl = (req.url || '/').split('?')[0];

  // Serve ONLY safe public client variables from .env / process.env
  if (rawUrl === '/env.js') {
    const cfg = getEnvConfig();
    const publicEnv = {
      SUPABASE_URL: cfg.supabaseUrl,
      SUPABASE_ANON_KEY: cfg.supabaseAnonKey,
      TURNSTILE_SITE_KEY: cfg.turnstileSiteKey,
      TURNSTILE_SITEVERIFY_ENABLED: Boolean(cfg.turnstileSiteKey && cfg.turnstileSecretKey),
      ACCOUNT_DELETE_ENABLED: Boolean(cfg.supabaseUrl && cfg.supabaseAnonKey && cfg.supabaseServiceRoleKey),
      DISCORD_INVITE_URL: cfg.discordInviteUrl,
    };
    res.writeHead(200, {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(`window.__ANIVAULT_ENV__ = ${JSON.stringify(publicEnv)};`);
    return;
  }

  // Backend Cloudflare Turnstile Siteverify endpoint (Secret Key stays strictly on server)
  if (rawUrl === '/api/auth/verify-turnstile' && req.method === 'POST') {
    const cfg = getEnvConfig();
    if (!cfg.turnstileSecretKey) {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          success: false,
          configured: false,
          error: 'TURNSTILE_SECRET_KEY is not configured on the server.',
        })
      );
      return;
    }

    try {
      const body = await readJsonBody(req);
      const token = typeof body.token === 'string' ? body.token.trim() : '';
      if (!token) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'Missing Turnstile CAPTCHA token.' }));
        return;
      }

      const form = new URLSearchParams({
        secret: cfg.turnstileSecretKey,
        response: token,
      });

      const verifyRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
        signal: AbortSignal.timeout(8000),
      });

      const verifyJson = await verifyRes.json();
      res.writeHead(verifyJson.success ? 200 : 400, {
        'Content-Type': 'application/json; charset=utf-8',
      });
      res.end(
        JSON.stringify({
          success: Boolean(verifyJson.success),
          configured: true,
          errorCodes: verifyJson['error-codes'] || [],
        })
      );
    } catch {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: 'Unable to verify CAPTCHA right now.' }));
    }
    return;
  }

function buildSupabaseAdminHeaders(serviceKey, extra = {}) {
  const headers = {
    apikey: serviceKey,
    ...extra,
  };
  // Legacy JWT service_role keys require Authorization: Bearer; sb_secret_ keys must ONLY be sent in apikey
  if (serviceKey && !serviceKey.startsWith('sb_')) {
    headers.Authorization = `Bearer ${serviceKey}`;
  }
  return headers;
}

async function deleteUserOwnedSupabaseData(cfg, userId) {
  const adminHeaders = buildSupabaseAdminHeaders(cfg.supabaseServiceRoleKey);

  // 1. Delete user library entries first
  const libRes = await fetch(
    `${cfg.supabaseUrl}/rest/v1/user_library?user_id=eq.${encodeURIComponent(userId)}`,
    {
      method: 'DELETE',
      headers: adminHeaders,
      signal: AbortSignal.timeout(8000),
    }
  );
  if (!libRes.ok && libRes.status !== 404) {
    const errText = await libRes.text().catch(() => '');
    if (!errText.includes('PGRST205')) {
      throw new Error('Failed to remove user library records prior to account deletion.');
    }
  }

  // 2. Delete user profile record
  const profRes = await fetch(
    `${cfg.supabaseUrl}/rest/v1/user_profiles?id=eq.${encodeURIComponent(userId)}`,
    {
      method: 'DELETE',
      headers: adminHeaders,
      signal: AbortSignal.timeout(8000),
    }
  );
  if (!profRes.ok && profRes.status !== 404) {
    const errText = await profRes.text().catch(() => '');
    if (!errText.includes('PGRST205')) {
      throw new Error('Failed to remove user profile record prior to account deletion.');
    }
  }

  // 3. Delete uploaded avatar objects from Storage bucket "avatars" (if present)
  const listRes = await fetch(`${cfg.supabaseUrl}/storage/v1/object/list/avatars`, {
    method: 'POST',
    headers: buildSupabaseAdminHeaders(cfg.supabaseServiceRoleKey, {
      'Content-Type': 'application/json',
    }),
    body: JSON.stringify({ prefix: userId, limit: 100, offset: 0 }),
    signal: AbortSignal.timeout(8000),
  });

  if (listRes.ok) {
    const files = await listRes.json().catch(() => []);
    const prefixes = Array.isArray(files)
      ? files.filter((f) => f && f.name).map((f) => `${userId}/${f.name}`)
      : [];
    if (prefixes.length > 0) {
      const rmRes = await fetch(`${cfg.supabaseUrl}/storage/v1/object/avatars`, {
        method: 'DELETE',
        headers: buildSupabaseAdminHeaders(cfg.supabaseServiceRoleKey, {
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({ prefixes }),
        signal: AbortSignal.timeout(8000),
      });
      if (!rmRes.ok && rmRes.status !== 404) {
        throw new Error('Failed to remove user avatar files from Storage.');
      }
    }
  }
}

  // Secure Backend Account Deletion (requires valid user Bearer token + SUPABASE_SERVICE_ROLE_KEY on server)
  if (rawUrl === '/api/auth/account' && req.method === 'DELETE') {
    const cfg = getEnvConfig();
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey || !cfg.supabaseServiceRoleKey) {
      res.writeHead(501, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          deleted: false,
          error:
            'Permanent account deletion requires SUPABASE_SERVICE_ROLE_KEY configured on the backend server.',
        })
      );
      return;
    }

    const authHeader = req.headers.authorization || '';
    const accessToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!accessToken) {
      res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ deleted: false, error: 'Missing active authentication token.' }));
      return;
    }

    try {
      const body = await readJsonBody(req).catch(() => ({}));
      if (body && typeof body.confirm === 'string' && body.confirm !== 'DELETE') {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ deleted: false, error: 'Explicit DELETE confirmation is required.' }));
        return;
      }

      // 1. Verify the caller's session token directly with Supabase Auth
      const userRes = await fetch(`${cfg.supabaseUrl}/auth/v1/user`, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          apikey: cfg.supabaseAnonKey,
        },
        signal: AbortSignal.timeout(8000),
      });

      if (!userRes.ok) {
        res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ deleted: false, error: 'Invalid or expired authentication session.' }));
        return;
      }

      const userData = await userRes.json();
      if (!userData?.id) {
        res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ deleted: false, error: 'Could not verify user identity.' }));
        return;
      }

      // 2. Delete user-owned DB rows & Storage avatars before deleting Auth identity
      await deleteUserOwnedSupabaseData(cfg, userData.id);

      // 3. Delete user via Supabase Admin API (service_role stays strictly on server)
      const delRes = await fetch(`${cfg.supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(userData.id)}`, {
        method: 'DELETE',
        headers: buildSupabaseAdminHeaders(cfg.supabaseServiceRoleKey, {
          'Content-Type': 'application/json',
        }),
        signal: AbortSignal.timeout(10000),
      });

      if (!delRes.ok) {
        const errPayload = await delRes.json().catch(() => ({}));
        res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            deleted: false,
            error: errPayload?.message || errPayload?.msg || 'Failed to delete account from Supabase.',
          })
        );
        return;
      }

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ deleted: true }));
    } catch {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ deleted: false, error: 'Network error while deleting account.' }));
    }
    return;
  }

  let safeRel = path.normalize(decodeURIComponent(rawUrl)).replace(/^(\.\.[/\\])+/, '');
  if (safeRel === '\\' || safeRel === '/') safeRel = 'index.html';

  let filePath = path.join(ROOT, safeRel);
  const ext = path.extname(filePath).toLowerCase();

  // SPA fallback for clean routes (/home, /login, /signup, /anime/1, /auth/callback, etc.)
  if (!ext || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    if (ext && !fs.existsSync(filePath)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    filePath = path.join(ROOT, 'index.html');
  }

  const finalExt = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[finalExt] || 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  });
  fs.createReadStream(filePath).pipe(res);
});

const bootPort = getEnvConfig().port;
server.listen(bootPort, () => {
  const cfg = getEnvConfig();
  console.log(`ANIVAULT SPA server running at http://localhost:${bootPort}/`);
  console.log(`Supabase configured: ${Boolean(cfg.supabaseUrl && cfg.supabaseAnonKey)}`);
  console.log(`Turnstile configured: ${Boolean(cfg.turnstileSiteKey)}`);
});
