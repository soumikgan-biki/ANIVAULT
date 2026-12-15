# ANIVAULT — Anime Discovery, Personal Library & Authorized Streaming Platform

ANIVAULT is a frosted-glass anime discovery platform powered by `https://api.tenrai.org/v1` with Supabase Auth (Google OAuth PKCE + Email/Password + Cloudflare Turnstile CAPTCHA).

---

## Project Structure

```
ANIVAULT/
├── index.html              # Application shell (English-only UI)
├── server.mjs              # Zero-dependency Node SPA server + /env.js public config
├── .env.example            # Public client environment variable template
├── supabase/
│   └── schema.sql          # Supabase user_library table & Row-Level Security policies
├── assets/
│   └── images/
│       └── auth-bg.jpg     # Clean full-screen anime-girl wallpaper (no text/watermarks)
├── css/
│   ├── style.css           # Design tokens, Ethnocentric @font-face, backdrop
│   ├── components.css      # Frosted glassmorphism, hero carousel, full-screen auth, modals
│   ├── animations.css      # Distinct modal/drawer/toast animations + reduced motion
│   └── responsive.css      # Desktop, tablet, and mobile breakpoints
├── js/
│   ├── config.js           # Reads /env.js (from .env) with fallback constants
│   ├── auth.js             # Supabase Google OAuth PKCE, Email/Password, Turnstile, /auth/callback
│   ├── app.js              # SPA router (/home, /browse, /login, /signup, 404 fallback)
│   ├── api.js              # Tenrai API client (timeout, retry+jitter, Retry-After, stale cache)
│   ├── anime.js            # Auto-sliding hero carousel, horizontal carousels, details, episodes
│   ├── search.js           # Search overlay & Discover filters + pagination
│   ├── character.js        # 3D holographic character modal & Japanese VA display
│   ├── library.js          # Personal Library view
│   ├── profile.js          # Account drawer & auth redirect
│   ├── filters.js          # English-only helpers, URL sanitization, escaping, toasts
│   └── storage.js          # Modular localStorage layer + cloud sync hooks
└── README.md
```

---

## Running Locally

1. (Optional for Auth) Copy `.env.example` to `.env` and fill in your public Supabase & Turnstile keys:
   ```bash
   cp .env.example .env
   ```
2. Start the SPA server:
   ```bash
   node server.mjs
   ```
3. Open **`http://localhost:5500/`** in your browser.

---

## Google OAuth & Supabase Setup Checklist

Google Sign-In requires all of the following external settings to match:

1. **Supabase Project**:
   - Copy **Project URL** (`SUPABASE_URL`, base origin like `https://<ref>.supabase.co` — `server.mjs` also auto-normalizes if `/rest/v1/` is pasted) and **Publishable / Anon Public Key** (`SUPABASE_ANON_KEY`) into `.env`. Never expose `SUPABASE_SERVICE_ROLE_KEY` in frontend code.
   - Run [supabase/schema.sql](supabase/schema.sql) in **Supabase → SQL Editor** to create `user_library`, `user_profiles`, and the `avatars` Storage bucket with per-user RLS policies.
   - *(Required for Permanent Account Deletion)*: Add `SUPABASE_SERVICE_ROLE_KEY` (legacy `service_role` JWT or `sb_secret_...` key) to `.env` on the backend server to enable `DELETE /api/auth/account`. Keep it strictly in `.env` (never in `.env.example` or frontend code).
2. **Supabase Auth URLs** (**Authentication → URL Configuration**):
   - **Site URL**: `http://localhost:5500` (or your production domain, e.g. `https://anivault.yourdomain.com`)
   - **Redirect URLs** (add BOTH):
     - `http://localhost:5500/auth/callback`
     - `http://localhost:5500/reset-password` (required for Gmail Forgot Password recovery!)
     - *(And their production `https://` equivalents when deployed)*
3. **Google Cloud Console** (**APIs & Services → Credentials → OAuth 2.0 Client IDs**):
   - **Authorized JavaScript origins**: `http://localhost:5500` (and your production domain)
   - **Authorized redirect URIs**: `https://<your-project-ref>.supabase.co/auth/v1/callback`
4. **Supabase Google Provider** (**Authentication → Providers → Google**):
   - Enable Google and paste the **Google Client ID** and **Google Client Secret**.
5. **Cloudflare Turnstile CAPTCHA**:
   - Set `TURNSTILE_SITE_KEY` (public) and `TURNSTILE_SECRET_KEY` (backend-only for `POST /api/auth/verify-turnstile`) in `.env`.
   - Also enable Turnstile under **Supabase → Authentication → Bot and Abuse Protection** with the same Secret Key.
   - When `TURNSTILE_SITE_KEY` is omitted, Turnstile stays cleanly disabled in local mode without breaking registration.

---

## Production Deployment

1. Set environment variables (`PORT`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` on backend only, `TURNSTILE_SITE_KEY`, optional `TURNSTILE_SECRET_KEY`, optional `DISCORD_INVITE_URL`) on your Node host (Render, Railway, Fly.io, VPS, etc.).
2. Start with `node server.mjs` (or put Nginx/Cloudflare in front with SPA fallback to `index.html` and `/env.js` generated or proxied).
3. Add your production `https://` origin and `/auth/callback` URL to both Google Cloud Console and Supabase URL Configuration.
