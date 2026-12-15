import { ANIVAULT_CONFIG } from './config.js';
import { storage } from './storage.js';
import { escapeHtml, showToast } from './filters.js';

let supabase = null;
let currentUser = null;
let isRecoverySession = false;
let turnstileToken = null;
let turnstileWidgetId = null;
let isSubmitting = false;
let onAuthChangedCallback = null;
let navigateFn = null;

const INTENDED_KEY = 'anivault_intended_path';
const AUTH_ARTWORK_URL = '/assets/images/auth-bg.jpg';

function getNormalizedSupabaseUrl() {
  const raw = (ANIVAULT_CONFIG.SUPABASE_URL || '').trim();
  if (!raw || raw.includes('your-project-ref')) return '';
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    return u.origin;
  } catch {
    return '';
  }
}

export function isAuthConfigured() {
  const url = getNormalizedSupabaseUrl();
  const key = (ANIVAULT_CONFIG.SUPABASE_ANON_KEY || '').trim();
  return Boolean(url && key && !key.includes('your-supabase'));
}

export function isCaptchaConfigured() {
  return Boolean(ANIVAULT_CONFIG.TURNSTILE_SITE_KEY);
}

export function getCurrentUser() {
  return currentUser;
}

export function isInRecoveryMode() {
  return isRecoverySession;
}

export function setIntendedPath(path) {
  try {
    if (
      path &&
      !path.startsWith('/login') &&
      !path.startsWith('/signup') &&
      !path.startsWith('/reset-password') &&
      !path.startsWith('/forgot-password')
    ) {
      sessionStorage.setItem(INTENDED_KEY, path);
    }
  } catch {
    // ignore storage errors
  }
}

export function consumeIntendedPath() {
  try {
    const p = sessionStorage.getItem(INTENDED_KEY);
    sessionStorage.removeItem(INTENDED_KEY);
    return p || '/home';
  } catch {
    return '/home';
  }
}

function hasRecoveryParamsInUrl() {
  const sp = new URLSearchParams(window.location.search);
  const hp = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  return sp.get('type') === 'recovery' || hp.get('type') === 'recovery';
}

export async function initAuth({ onAuthChanged, navigate }) {
  onAuthChangedCallback = onAuthChanged;
  navigateFn = navigate;

  if (hasRecoveryParamsInUrl()) {
    isRecoverySession = true;
  }

  if (isAuthConfigured()) {
    try {
      const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
      supabase = createClient(getNormalizedSupabaseUrl(), ANIVAULT_CONFIG.SUPABASE_ANON_KEY, {
        auth: {
          flowType: 'pkce',
          detectSessionInUrl: true,
          persistSession: true,
          autoRefreshToken: true,
        },
      });

      const { data } = await supabase.auth.getSession();
      currentUser = data?.session?.user || null;

      if (currentUser && !isRecoverySession) {
        await Promise.all([
          syncLocalLibraryToSupabase(currentUser.id),
          syncProfileFromSupabase(currentUser),
        ]);
      }

      supabase.auth.onAuthStateChange(async (event, session) => {
        currentUser = session?.user || null;

        if (event === 'PASSWORD_RECOVERY') {
          isRecoverySession = true;
          updateHeaderAuthUI();
          navigateFn?.('reset-password');
          return;
        }

        if (currentUser && !isRecoverySession) {
          await Promise.all([
            syncLocalLibraryToSupabase(currentUser.id),
            syncProfileFromSupabase(currentUser),
          ]);
        }

        updateHeaderAuthUI();
        onAuthChangedCallback?.(currentUser);
      });
    } catch (err) {
      console.error('[ANIVAULT Auth] Failed to initialize Supabase client:', err);
      supabase = null;
    }
  }

  updateHeaderAuthUI();
}

export function updateHeaderAuthUI() {
  const iconWrap = document.getElementById('headerProfileIconWrap');
  const profileBtn = document.getElementById('headerProfileBtn');
  if (!iconWrap || !profileBtn) return;

  if (currentUser && !isRecoverySession) {
    const displayName =
      currentUser.user_metadata?.full_name ||
      currentUser.user_metadata?.name ||
      currentUser.email?.split('@')[0] ||
      'Account';
    const pic = currentUser.user_metadata?.avatar_url || currentUser.user_metadata?.picture;
    profileBtn.setAttribute('aria-label', `Account: ${displayName}`);
    profileBtn.setAttribute('title', displayName);
    if (pic) {
      iconWrap.innerHTML = `<img id="headerAvatarImg" src="${escapeHtml(
        pic
      )}" alt="${escapeHtml(displayName)}" style="width:100%;height:100%;border-radius:50%;object-fit:cover;">`;
      const imgEl = document.getElementById('headerAvatarImg');
      imgEl?.addEventListener(
        'error',
        () => {
          iconWrap.innerHTML = `<span style="font-weight:800;font-size:0.84rem;color:var(--accent-green);">${escapeHtml(
            displayName.charAt(0).toUpperCase()
          )}</span>`;
        },
        { once: true }
      );
    } else {
      iconWrap.innerHTML = `<span style="font-weight:800;font-size:0.84rem;color:var(--accent-green);">${escapeHtml(
        displayName.charAt(0).toUpperCase()
      )}</span>`;
    }
  } else {
    profileBtn.setAttribute('aria-label', 'Sign In');
    profileBtn.setAttribute('title', 'Sign In');
    iconWrap.innerHTML = '<i class="fa-regular fa-user"></i>';
  }
}

export function evaluatePasswordStrength(pw) {
  if (!pw) return { score: 0, pct: 0, label: '', color: 'transparent' };
  let score = 0;
  if (pw.length >= 8) score++;
  if (/[A-Z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;

  if (score <= 1) return { score, pct: 25, label: 'Weak', color: '#ef4444' };
  if (score === 2) return { score, pct: 55, label: 'Fair', color: '#f59e0b' };
  if (score === 3) return { score, pct: 80, label: 'Good', color: '#22d3ee' };
  return { score, pct: 100, label: 'Strong', color: '#22c55e' };
}

export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function mountTurnstileIfAvailable(showErrorFn) {
  const container = document.getElementById('turnstileContainer');
  if (!container) return;

  if (!isCaptchaConfigured()) {
    container.innerHTML = `
      <div class="status-banner" style="background:var(--bg-surface);border-color:var(--border-subtle);color:var(--text-muted);font-size:0.75rem;">
        Bot verification (Turnstile) is disabled in local mode until <code>TURNSTILE_SITE_KEY</code> is set.
      </div>
    `;
    return;
  }

  const tryMount = () => {
    if (window.turnstile) {
      container.innerHTML = '';
      const activeTheme = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
      turnstileWidgetId = window.turnstile.render(container, {
        sitekey: ANIVAULT_CONFIG.TURNSTILE_SITE_KEY,
        theme: activeTheme,
        callback: (token) => {
          turnstileToken = token;
        },
        'expired-callback': () => {
          turnstileToken = null;
          showErrorFn?.('CAPTCHA expired. Please verify again.');
        },
        'timeout-callback': () => {
          turnstileToken = null;
          showErrorFn?.('CAPTCHA verification timed out. Please retry.');
        },
        'error-callback': () => {
          turnstileToken = null;
          showErrorFn?.('CAPTCHA widget failed to load. Check your Turnstile Site Key.');
        },
      });
      return true;
    }
    return false;
  };

  if (!tryMount()) {
    const t = setInterval(() => {
      if (tryMount()) clearInterval(t);
    }, 300);
    setTimeout(() => clearInterval(t), 6000);
  }
}

function bindPasswordToggles(root) {
  root.querySelectorAll('[data-toggle-pw]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-toggle-pw');
      const input = document.getElementById(targetId);
      if (!input) return;
      const nextType = input.type === 'password' ? 'text' : 'password';
      input.type = nextType;
      btn.innerHTML =
        nextType === 'text'
          ? '<i class="fa-regular fa-eye-slash"></i>'
          : '<i class="fa-regular fa-eye"></i>';
    });
  });
}

async function renderResetPasswordPage(host) {
  const searchParams = new URLSearchParams(window.location.search);
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const urlError =
    searchParams.get('error_description') ||
    hashParams.get('error_description') ||
    searchParams.get('error') ||
    hashParams.get('error');

  let sessionValid = false;
  let errorMessage = urlError ? decodeURIComponent(urlError).replace(/\+/g, ' ') : '';

  if (!errorMessage && supabase) {
    try {
      const code = searchParams.get('code');
      if (code) {
        await supabase.auth.exchangeCodeForSession(code).catch(() => {});
      }
      const { data, error } = await supabase.auth.getSession();
      if (error) {
        errorMessage = error.message;
      } else if (data?.session?.user) {
        currentUser = data.session.user;
        sessionValid = true;
        isRecoverySession = true;
      }
    } catch (err) {
      errorMessage = err?.message || 'Unable to verify password recovery link.';
    }
  }

  host.innerHTML = `
    <div class="auth-page-shell">
      <div class="auth-full-bg" style="background-image:url('${AUTH_ARTWORK_URL}')" aria-hidden="true"></div>
      <div class="auth-full-overlay"></div>

      <div class="auth-stage">
        <aside class="auth-left-panel">
          <div class="auth-left-top">
            <button type="button" id="authLogoHomeBtn" class="anivault-logo" style="background:none;border:none;padding:0;cursor:pointer;">ANIVAULT</button>
            <button type="button" id="authBackHomeBtn" class="btn btn-glass btn-sm">
              <i class="fa-solid fa-arrow-left"></i> Back to Home
            </button>
          </div>
          <div class="auth-left-bottom">
            <div class="auth-secure-pill">
              <i class="fa-solid fa-key"></i> Account Recovery
            </div>
            <h1 class="auth-headline">
              Secure your account.<br>
              Get back to your anime.
            </h1>
            <p style="margin:0;color:#cbd5e1;font-size:0.98rem;max-width:480px;">
              Choose a strong new password to protect your ANIVAULT watchlist and profile.
            </p>
            <div class="auth-green-underline"></div>
          </div>
        </aside>

        <section class="auth-right-panel">
          <div class="auth-glass-card">
            <div style="margin-bottom:20px;">
              <div style="width:42px;height:42px;border-radius:12px;background:rgba(34,197,94,0.16);border:1px solid rgba(34,197,94,0.38);color:var(--accent-green);display:flex;align-items:center;justify-content:center;margin-bottom:14px;">
                <i class="fa-solid fa-lock"></i>
              </div>
              <h2 style="margin:0 0 6px;font-size:1.5rem;">Create New Password</h2>
              <p style="margin:0;font-size:0.88rem;color:var(--text-secondary);">
                Enter and confirm your new ANIVAULT account password.
              </p>
            </div>

            ${
              !sessionValid
                ? `<div role="alert" class="status-banner error" style="font-size:0.85rem;margin-bottom:18px;">
                     ${escapeHtml(
                       errorMessage ||
                         'This password recovery link is invalid, expired, or has already been used.'
                     )}
                   </div>
                   <button type="button" id="requestNewRecoveryBtn" class="btn btn-primary" style="width:100%;">
                     Request New Recovery Email
                   </button>
                   <div style="margin-top:14px;text-align:center;">
                     <button type="button" id="resetBackSignInBtn" style="background:none;border:none;color:var(--accent-cyan);font-size:0.84rem;cursor:pointer;">
                       Back to Sign In
                     </button>
                   </div>`
                : `<div id="resetErrorBox" role="alert" class="status-banner error" style="display:none;margin-bottom:14px;"></div>
                   <div id="resetSuccessBox" role="status" class="status-banner success" style="display:none;margin-bottom:14px;"></div>

                   <form id="resetPasswordForm" novalidate style="display:flex;flex-direction:column;gap:14px;">
                     <div>
                       <label class="filter-label" for="resetNewPw">New Password</label>
                       <div class="pw-field-wrap">
                         <input id="resetNewPw" class="filter-control" type="password" required minlength="8" autocomplete="new-password" placeholder="Minimum 8 characters" style="padding-right:40px;" />
                         <button type="button" class="pw-toggle-btn" data-toggle-pw="resetNewPw" aria-label="Show or hide new password">
                           <i class="fa-regular fa-eye"></i>
                         </button>
                       </div>
                       <div class="pw-strength-bar"><div class="pw-strength-fill" id="resetPwStrengthFill"></div></div>
                       <div id="resetPwStrengthLabel" style="font-size:0.74rem;color:var(--text-muted);margin-top:4px;"></div>
                     </div>

                     <div>
                       <label class="filter-label" for="resetConfirmPw">Confirm New Password</label>
                       <div class="pw-field-wrap">
                         <input id="resetConfirmPw" class="filter-control" type="password" required minlength="8" autocomplete="new-password" placeholder="Re-enter new password" style="padding-right:40px;" />
                         <button type="button" class="pw-toggle-btn" data-toggle-pw="resetConfirmPw" aria-label="Show or hide confirm password">
                           <i class="fa-regular fa-eye"></i>
                         </button>
                       </div>
                     </div>

                     <button type="submit" id="resetSubmitBtn" class="btn btn-primary" style="width:100%;margin-top:4px;">
                       Update Password
                     </button>
                   </form>`
            }
          </div>
        </section>
      </div>
    </div>
  `;

  document.getElementById('authLogoHomeBtn')?.addEventListener('click', () => navigateFn?.('home'));
  document.getElementById('authBackHomeBtn')?.addEventListener('click', () => navigateFn?.('home'));
  document
    .getElementById('requestNewRecoveryBtn')
    ?.addEventListener('click', () => navigateFn?.('forgot-password'));
  document.getElementById('resetBackSignInBtn')?.addEventListener('click', () => navigateFn?.('login'));

  bindPasswordToggles(host);

  document.getElementById('resetNewPw')?.addEventListener('input', (e) => {
    const res = evaluatePasswordStrength(e.target.value);
    const fill = document.getElementById('resetPwStrengthFill');
    const lbl = document.getElementById('resetPwStrengthLabel');
    if (fill) {
      fill.style.width = `${res.pct}%`;
      fill.style.backgroundColor = res.color;
    }
    if (lbl) lbl.textContent = res.label ? `Password strength: ${res.label}` : '';
  });

  document.getElementById('resetPasswordForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    const newPassword = document.getElementById('resetNewPw')?.value || '';
    const confirmPassword = document.getElementById('resetConfirmPw')?.value || '';
    const errBox = document.getElementById('resetErrorBox');
    const okBox = document.getElementById('resetSuccessBox');
    const submitBtn = document.getElementById('resetSubmitBtn');

    const showResetErr = (m) => {
      if (okBox) okBox.style.display = 'none';
      if (errBox) {
        errBox.textContent = m;
        errBox.style.display = 'block';
      }
    };

    if (newPassword.length < 8) {
      showResetErr('New password must be at least 8 characters long.');
      return;
    }
    if (evaluatePasswordStrength(newPassword).score < 2) {
      showResetErr('Please choose a stronger password (include uppercase letters, numbers, or symbols).');
      return;
    }
    if (newPassword !== confirmPassword) {
      showResetErr('New password and confirmation do not match.');
      return;
    }

    isSubmitting = true;
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Updating Password...';
    }

    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;

      isRecoverySession = false;
      if (errBox) errBox.style.display = 'none';
      if (okBox) {
        okBox.textContent = 'Password updated successfully! Redirecting to Sign In...';
        okBox.style.display = 'block';
      }
      showToast('Password updated! You can now sign in with your new password.');

      // Sign out cleanly so the user can test signing in with the new password
      await supabase.auth.signOut().catch(() => {});
      currentUser = null;
      updateHeaderAuthUI();

      setTimeout(() => {
        navigateFn?.('login');
      }, 1500);
    } catch (err) {
      showResetErr(err?.message || 'Unable to update password. Please request a new recovery link.');
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Update Password';
      }
    } finally {
      isSubmitting = false;
    }
  });
}

export async function renderAuthPage(mode = 'login') {
  const host = document.getElementById('authPageHost');
  if (!host) return;

  if (mode === 'reset-password') {
    await renderResetPasswordPage(host);
    return;
  }

  // Logged-in users (not in password recovery) do not unnecessarily see /login or /signup
  if (currentUser && !isRecoverySession && (mode === 'login' || mode === 'signup')) {
    navigateFn?.('home');
    return;
  }

  turnstileToken = null;
  isSubmitting = false;

  if (mode === 'callback') {
    if (hasRecoveryParamsInUrl() || isRecoverySession) {
      navigateFn?.('reset-password');
      return;
    }

    host.innerHTML = `
      <div class="auth-page-shell">
        <div class="auth-full-bg" style="background-image:url('${AUTH_ARTWORK_URL}')" aria-hidden="true"></div>
        <div class="auth-full-overlay"></div>
        <div class="auth-right-panel" style="position:relative;z-index:2;padding:24px;width:100%;">
          <div class="auth-glass-card" style="text-align:center;">
            <div class="anivault-logo" style="margin-bottom:14px;">ANIVAULT</div>
            <h1 style="margin:0 0 8px;font-size:1.4rem;">Completing Sign-In...</h1>
            <p id="callbackStatus" style="margin:0 0 20px;color:var(--text-secondary);font-size:0.9rem;">
              Verifying your authentication session.
            </p>
            <button type="button" id="callbackHomeBtn" class="btn btn-glass btn-sm">Back to Home</button>
          </div>
        </div>
      </div>
    `;
    document.getElementById('callbackHomeBtn')?.addEventListener('click', () => navigateFn?.('home'));

    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const oauthError =
      searchParams.get('error_description') ||
      hashParams.get('error_description') ||
      searchParams.get('error') ||
      hashParams.get('error');

    if (oauthError) {
      const st = document.getElementById('callbackStatus');
      if (st) st.textContent = `Authentication cancelled or failed: ${oauthError}`;
      return;
    }

    if (!supabase) {
      const st = document.getElementById('callbackStatus');
      if (st) st.textContent = 'Supabase is not configured. Add SUPABASE_URL and SUPABASE_ANON_KEY to .env.';
      return;
    }

    try {
      const code = searchParams.get('code');
      if (code) {
        await supabase.auth.exchangeCodeForSession(code).catch(() => {});
      }

      if (isRecoverySession || hasRecoveryParamsInUrl()) {
        navigateFn?.('reset-password');
        return;
      }

      const { data, error } = await supabase.auth.getSession();
      if (error || !data?.session) {
        const st = document.getElementById('callbackStatus');
        if (st) st.textContent = error?.message || 'Unable to verify OAuth session. Please sign in again.';
        return;
      }

      currentUser = data.session.user;
      await Promise.all([
        syncLocalLibraryToSupabase(currentUser.id),
        syncProfileFromSupabase(currentUser),
      ]);
      updateHeaderAuthUI();
      showToast('Signed in successfully.');
      const targetPath = consumeIntendedPath();
      navigateFn?.('path', targetPath);
    } catch (err) {
      const st = document.getElementById('callbackStatus');
      if (st) st.textContent = err?.message || 'OAuth callback error. Please try signing in again.';
    }
    return;
  }

  const isSignUp = mode === 'signup';
  const isForgot = mode === 'forgot-password';
  const configured = isAuthConfigured();

  host.innerHTML = `
    <div class="auth-page-shell">
      <div class="auth-full-bg" style="background-image:url('${AUTH_ARTWORK_URL}')" aria-hidden="true"></div>
      <div class="auth-full-overlay"></div>

      <div class="auth-stage">
        <aside class="auth-left-panel">
          <div class="auth-left-top">
            <button type="button" id="authLogoHomeBtn" class="anivault-logo" style="background:none;border:none;padding:0;cursor:pointer;">ANIVAULT</button>
            <button type="button" id="authBackHomeBtn" class="btn btn-glass btn-sm">
              <i class="fa-solid fa-arrow-left"></i> Back to Home
            </button>
          </div>

          <div class="auth-left-bottom">
            <div class="auth-secure-pill">
              <i class="fa-solid fa-shield-halved"></i> Secure Sign In
            </div>
            <h1 class="auth-headline">
              Your anime, uninterrupted.<br>
              Your progress, everywhere.
            </h1>
            <p style="margin:0;color:#cbd5e1;font-size:0.98rem;max-width:480px;">
              One account keeps your anime library, watchlist and viewing progress together.
            </p>
            <div class="auth-green-underline"></div>

            <div class="auth-highlights">
              <div class="auth-highlight-item"><i class="fa-solid fa-circle-check"></i> Your anime, always organized.</div>
              <div class="auth-highlight-item"><i class="fa-solid fa-circle-check"></i> One library across devices.</div>
              <div class="auth-highlight-item"><i class="fa-solid fa-circle-check"></i> Your watchlist stays with you.</div>
              <div class="auth-highlight-item"><i class="fa-solid fa-circle-check"></i> Your data, your control.</div>
            </div>
          </div>
        </aside>

        <section class="auth-right-panel">
          <div class="auth-glass-card">
            ${
              !isForgot
                ? `<div class="auth-tabs" role="tablist">
                     <button type="button" role="tab" id="tabSignInBtn" class="auth-tab-btn ${
                       !isSignUp ? 'active' : ''
                     }" aria-selected="${!isSignUp}">Sign In</button>
                     <button type="button" role="tab" id="tabSignUpBtn" class="auth-tab-btn ${
                       isSignUp ? 'active' : ''
                     }" aria-selected="${isSignUp}">Create Account</button>
                   </div>`
                : ''
            }

            <div style="margin-bottom:20px;">
              <div style="width:42px;height:42px;border-radius:12px;background:rgba(34,197,94,0.16);border:1px solid rgba(34,197,94,0.38);color:var(--accent-green);display:flex;align-items:center;justify-content:center;margin-bottom:14px;">
                <i class="fa-solid ${isSignUp ? 'fa-user-plus' : isForgot ? 'fa-key' : 'fa-right-to-bracket'}"></i>
              </div>
              <h2 style="margin:0 0 6px;font-size:1.5rem;">
                ${isSignUp ? 'Create your account' : isForgot ? 'Reset your password' : 'Welcome back'}
              </h2>
              <p style="margin:0;font-size:0.88rem;color:var(--text-secondary);">
                ${
                  isSignUp
                    ? 'Create your ANIVAULT account and keep your anime library with you.'
                    : isForgot
                    ? 'Enter your registered email address to receive a password recovery link.'
                    : 'Sign in to continue your anime journey.'
                }
              </p>
            </div>

            ${
              !configured
                ? `<div class="status-banner warn" style="font-size:0.79rem;margin-bottom:16px;">
                     <strong>Supabase Setup Required:</strong> Configure <code>SUPABASE_URL</code> and <code>SUPABASE_ANON_KEY</code> in <code>.env</code> (or <code>js/config.js</code>) to enable Google OAuth &amp; account sign-in.
                   </div>`
                : ''
            }

            <div id="authErrorBox" role="alert" class="status-banner error" style="display:none;margin-bottom:14px;"></div>
            <div id="authSuccessBox" role="status" class="status-banner success" style="display:none;margin-bottom:14px;"></div>

            <form id="authPageForm" novalidate style="display:flex;flex-direction:column;gap:14px;">
              ${
                isSignUp
                  ? `<div>
                       <label class="filter-label" for="authDisplayName">Display Name</label>
                       <input id="authDisplayName" class="filter-control" type="text" required minlength="2" maxlength="40" autocomplete="name" placeholder="Your display name" />
                     </div>`
                  : ''
              }

              <div>
                <label class="filter-label" for="authEmail">Email Address</label>
                <input id="authEmail" class="filter-control" type="email" required autocomplete="email" placeholder="you@example.com" />
              </div>

              ${
                !isForgot
                  ? `<div>
                       <div style="display:flex;justify-content:space-between;align-items:center;">
                         <label class="filter-label" for="authPassword">Password</label>
                         ${
                           !isSignUp
                             ? `<button type="button" id="forgotPwLink" style="background:none;border:none;color:var(--accent-cyan);font-size:0.78rem;cursor:pointer;padding:0;margin-bottom:6px;">Forgot Password?</button>`
                             : ''
                         }
                       </div>
                       <div class="pw-field-wrap">
                         <input id="authPassword" class="filter-control" type="password" required minlength="8" autocomplete="${
                           isSignUp ? 'new-password' : 'current-password'
                         }" placeholder="Minimum 8 characters" style="padding-right:40px;" />
                         <button type="button" class="pw-toggle-btn" data-toggle-pw="authPassword" aria-label="Toggle password visibility">
                           <i class="fa-regular fa-eye"></i>
                         </button>
                       </div>
                       ${
                         isSignUp
                           ? `<div class="pw-strength-bar"><div class="pw-strength-fill" id="pwStrengthFill"></div></div>
                              <div id="pwStrengthLabel" style="font-size:0.74rem;color:var(--text-muted);margin-top:4px;"></div>`
                           : ''
                       }
                     </div>`
                  : ''
              }

              ${
                isSignUp
                  ? `<div>
                       <label class="filter-label" for="authConfirmPassword">Confirm Password</label>
                       <div class="pw-field-wrap">
                         <input id="authConfirmPassword" class="filter-control" type="password" required minlength="8" autocomplete="new-password" placeholder="Re-enter password" style="padding-right:40px;" />
                         <button type="button" class="pw-toggle-btn" data-toggle-pw="authConfirmPassword" aria-label="Toggle confirm password visibility">
                           <i class="fa-regular fa-eye"></i>
                         </button>
                       </div>
                     </div>
                     <div id="turnstileContainer"></div>`
                  : ''
              }

              <button type="submit" id="authSubmitBtn" class="btn btn-primary" style="width:100%;margin-top:4px;">
                ${isSignUp ? 'Create Account' : isForgot ? 'Send Recovery Email' : 'Sign In'}
              </button>
            </form>

            ${
              !isForgot
                ? `<div class="auth-divider">or continue with</div>
                   <button type="button" id="googleOAuthBtn" class="btn btn-glass" style="width:100%;">
                     <i class="fa-brands fa-google"></i> ${isSignUp ? 'Sign up with Google' : 'Continue with Google'}
                   </button>`
                : ''
            }

            <div style="margin-top:18px;text-align:center;font-size:0.84rem;color:var(--text-secondary);display:flex;flex-direction:column;gap:8px;">
              ${
                isSignUp
                  ? `<span>Already have an account? <button type="button" id="goToSignInLink" style="background:none;border:none;color:var(--accent-green);font-weight:600;cursor:pointer;">Sign In</button></span>
                     <span style="font-size:0.74rem;color:var(--text-muted);">
                       By creating an account, you agree to our
                       <button type="button" id="openTermsBtn" style="background:none;border:none;color:var(--text-secondary);text-decoration:underline;cursor:pointer;padding:0;font-size:inherit;">Terms</button>
                       and
                       <button type="button" id="openPrivacyBtn" style="background:none;border:none;color:var(--text-secondary);text-decoration:underline;cursor:pointer;padding:0;font-size:inherit;">Privacy Policy</button>.
                     </span>`
                  : isForgot
                  ? `<button type="button" id="goToSignInLink" style="background:none;border:none;color:var(--accent-green);font-weight:600;cursor:pointer;">Back to Sign In</button>`
                  : `<span>New to ANIVAULT? <button type="button" id="goToSignUpLink" style="background:none;border:none;color:var(--accent-green);font-weight:600;cursor:pointer;">Create Account</button></span>`
              }
            </div>
          </div>
        </section>
      </div>
    </div>
  `;

  const showError = (msg) => {
    const errBox = document.getElementById('authErrorBox');
    const okBox = document.getElementById('authSuccessBox');
    if (okBox) okBox.style.display = 'none';
    if (errBox) {
      errBox.textContent = msg;
      errBox.style.display = 'block';
    }
  };

  const showSuccess = (msg) => {
    const errBox = document.getElementById('authErrorBox');
    const okBox = document.getElementById('authSuccessBox');
    if (errBox) errBox.style.display = 'none';
    if (okBox) {
      okBox.textContent = msg;
      okBox.style.display = 'block';
    }
  };

  if (isSignUp) {
    mountTurnstileIfAvailable(showError);
  }

  document.getElementById('authLogoHomeBtn')?.addEventListener('click', () => navigateFn?.('home'));
  document.getElementById('authBackHomeBtn')?.addEventListener('click', () => navigateFn?.('home'));
  document.getElementById('tabSignInBtn')?.addEventListener('click', () => navigateFn?.('login'));
  document.getElementById('tabSignUpBtn')?.addEventListener('click', () => navigateFn?.('signup'));
  document.getElementById('goToSignInLink')?.addEventListener('click', () => navigateFn?.('login'));
  document.getElementById('goToSignUpLink')?.addEventListener('click', () => navigateFn?.('signup'));
  document.getElementById('forgotPwLink')?.addEventListener('click', () => navigateFn?.('forgot-password'));

  bindPasswordToggles(host);

  if (isSignUp) {
    document.getElementById('authPassword')?.addEventListener('input', (e) => {
      const res = evaluatePasswordStrength(e.target.value);
      const fill = document.getElementById('pwStrengthFill');
      const lbl = document.getElementById('pwStrengthLabel');
      if (fill) {
        fill.style.width = `${res.pct}%`;
        fill.style.backgroundColor = res.color;
      }
      if (lbl) lbl.textContent = res.label ? `Password strength: ${res.label}` : '';
    });
  }

  document.getElementById('openTermsBtn')?.addEventListener('click', () =>
    showToast('Terms: Use ANIVAULT responsibly for anime discovery and personal library tracking.')
  );
  document.getElementById('openPrivacyBtn')?.addEventListener('click', () =>
    showToast('Privacy: Your account data is private and protected by Row-Level Security.')
  );

  document.getElementById('googleOAuthBtn')?.addEventListener('click', async () => {
    if (isSubmitting) return;
    if (!supabase) {
      showError(
        'Google Sign-In cannot start because SUPABASE_URL and SUPABASE_ANON_KEY are not configured in .env or js/config.js.'
      );
      return;
    }

    isSubmitting = true;
    const gBtn = document.getElementById('googleOAuthBtn');
    if (gBtn) {
      gBtn.disabled = true;
      gBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Connecting to Google...';
    }

    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
          queryParams: { prompt: 'select_account' },
        },
      });
      if (error) throw error;
    } catch (err) {
      showError(err?.message || 'Unable to start Google OAuth. Verify Google provider settings in Supabase.');
      isSubmitting = false;
      if (gBtn) {
        gBtn.disabled = false;
        gBtn.innerHTML = `<i class="fa-brands fa-google"></i> ${
          isSignUp ? 'Sign up with Google' : 'Continue with Google'
        }`;
      }
    }
  });

  document.getElementById('authPageForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    const email = document.getElementById('authEmail')?.value?.trim() || '';
    const password = document.getElementById('authPassword')?.value || '';

    if (!isValidEmail(email)) {
      showError('Please enter a valid email address.');
      return;
    }

    if (!isForgot && password.length < 8) {
      showError('Password must be at least 8 characters long.');
      return;
    }

    if (isSignUp) {
      const displayName = document.getElementById('authDisplayName')?.value?.trim() || '';
      const confirm = document.getElementById('authConfirmPassword')?.value || '';
      if (displayName.length < 2) {
        showError('Display name must be at least 2 characters.');
        return;
      }
      if (password !== confirm) {
        showError('Passwords do not match.');
        return;
      }
      if (isCaptchaConfigured() && !turnstileToken) {
        showError('Please complete the CAPTCHA verification.');
        return;
      }
    }

    if (!supabase) {
      showError(
        'Authentication backend is not configured. Add SUPABASE_URL and SUPABASE_ANON_KEY in .env or js/config.js.'
      );
      return;
    }

    isSubmitting = true;
    const submitBtn = document.getElementById('authSubmitBtn');
    const origLabel = submitBtn?.textContent || '';
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Please wait...';
    }

    try {
      if (isForgot) {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (error) throw error;
        showSuccess(
          'If an account exists for that email, a password recovery link has been sent. Check your inbox.'
        );
        return;
      }

      if (isSignUp) {
        const displayName = document.getElementById('authDisplayName')?.value?.trim() || '';
        if (ANIVAULT_CONFIG.TURNSTILE_SITEVERIFY_ENABLED) {
          const verifyRes = await fetch('/api/auth/verify-turnstile', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: turnstileToken }),
          });
          const verifyJson = await verifyRes.json();
          if (!verifyRes.ok || !verifyJson.success) {
            throw new Error(verifyJson.error || 'CAPTCHA verification failed. Please try again.');
          }
        }

        const signUpPayload = {
          email,
          password,
          options: {
            data: { full_name: displayName },
            emailRedirectTo: `${window.location.origin}/auth/callback`,
          },
        };
        if (turnstileToken) {
          signUpPayload.options.captchaToken = turnstileToken;
        }
        const { error } = await supabase.auth.signUp(signUpPayload);
        if (error) throw error;
        showSuccess('Account created! Please check your email inbox to confirm your address.');
        return;
      }

      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      isRecoverySession = false;
      showToast('Signed in successfully.');
      const targetPath = consumeIntendedPath();
      navigateFn?.('path', targetPath);
    } catch (err) {
      showError(err?.message || 'Authentication failed. Please verify your details.');
      if (window.turnstile && turnstileWidgetId !== null) {
        window.turnstile.reset(turnstileWidgetId);
        turnstileToken = null;
      }
    } finally {
      isSubmitting = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = origLabel;
      }
    }
  });
}

/* ============================================================
   AUTHENTICATED PROFILE & SECURITY OPERATIONS
   ============================================================ */
export async function uploadAvatarToStorage(file) {
  if (!supabase || !currentUser) {
    throw new Error('You must be signed in to upload an avatar.');
  }
  if (!file) {
    throw new Error('Please choose an image file to upload.');
  }

  const fileType = (file.type || '').toLowerCase();
  const normalizedType = fileType === 'image/jpg' ? 'image/jpeg' : fileType;
  const mimeToExt = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
  };
  let ext = mimeToExt[normalizedType];
  if (!ext && typeof file.name === 'string') {
    const m = file.name.toLowerCase().match(/\.(jpg|jpeg|png|webp)$/);
    if (m) ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  }
  if (!ext) {
    throw new Error('Unsupported file format. Please upload a JPG, JPEG, PNG, or WebP image.');
  }
  const maxBytes = 2 * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error('Avatar image is too large. Maximum allowed size is 2 MB.');
  }

  // Remove old user avatar files so storage stays clean under user's folder
  try {
    const { data: existingFiles } = await supabase.storage
      .from('avatars')
      .list(currentUser.id, { limit: 20 });
    if (Array.isArray(existingFiles) && existingFiles.length > 0) {
      const toRemove = existingFiles
        .filter((item) => item?.name)
        .map((item) => `${currentUser.id}/${item.name}`);
      if (toRemove.length > 0) {
        await supabase.storage.from('avatars').remove(toRemove).catch(() => {});
      }
    }
  } catch {
    // Non-fatal pre-cleanup
  }

  const objectPath = `${currentUser.id}/avatar-${Date.now()}.${ext}`;
  const { error: uploadError } = await supabase.storage
    .from('avatars')
    .upload(objectPath, file, {
      cacheControl: '3600',
      upsert: true,
      contentType: normalizedType || `image/${ext === 'jpg' ? 'jpeg' : ext}`,
    });

  if (uploadError) {
    const msg = uploadError.message || 'Unable to upload avatar image.';
    if (/bucket.*not found/i.test(msg) || /not found/i.test(msg)) {
      throw new Error(
        'Supabase Storage bucket "avatars" was not found. Run supabase/schema.sql in Supabase SQL Editor to enable avatar uploads.'
      );
    }
    throw new Error(msg);
  }

  const { data: pubData } = supabase.storage.from('avatars').getPublicUrl(objectPath);
  const publicUrl = pubData?.publicUrl;
  if (!publicUrl) {
    throw new Error('Uploaded file succeeded, but its public URL could not be resolved.');
  }
  return publicUrl;
}

export async function updateUserProfile({ displayName, avatarUrl, themePreference }) {
  if (!supabase || !currentUser) {
    throw new Error('You must be signed in to update your profile.');
  }

  const updates = {};
  if (typeof displayName === 'string' && displayName.trim()) {
    updates.full_name = displayName.trim();
  }
  if (typeof avatarUrl === 'string') {
    updates.avatar_url = avatarUrl.trim();
  }
  if (themePreference === 'dark' || themePreference === 'light' || themePreference === 'system') {
    updates.theme_preference = themePreference;
  }

  const { data, error } = await supabase.auth.updateUser({ data: updates });
  if (error) throw error;
  if (data?.user) {
    currentUser = data.user;
  }

  // Also persist in public.user_profiles when available (RLS protects user row)
  try {
    await supabase.from('user_profiles').upsert(
      {
        id: currentUser.id,
        display_name: updates.full_name ?? currentUser.user_metadata?.full_name ?? '',
        avatar_url: updates.avatar_url ?? currentUser.user_metadata?.avatar_url ?? '',
        theme_preference:
          updates.theme_preference ?? storage.getProfile().theme ?? 'dark',
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
  } catch {
    // Non-fatal if user_profiles table hasn't been created yet
  }

  updateHeaderAuthUI();
  onAuthChangedCallback?.(currentUser);
  return currentUser;
}

export async function updateUserEmail(newEmail) {
  if (!supabase || !currentUser) {
    throw new Error('You must be signed in to change your email.');
  }
  const trimmed = (newEmail || '').trim();
  if (!isValidEmail(trimmed)) {
    throw new Error('Please enter a valid email address.');
  }
  const { error } = await supabase.auth.updateUser(
    { email: trimmed },
    { emailRedirectTo: `${window.location.origin}/auth/callback` }
  );
  if (error) throw error;
}

export async function changeUserPassword({ currentPassword, newPassword }) {
  if (!supabase || !currentUser) {
    throw new Error('You must be signed in to change your password.');
  }
  if (!newPassword || newPassword.length < 8) {
    throw new Error('New password must be at least 8 characters long.');
  }

  const hasEmailProvider =
    currentUser.app_metadata?.provider === 'email' ||
    (Array.isArray(currentUser.identities) &&
      currentUser.identities.some((i) => i.provider === 'email'));

  if (hasEmailProvider) {
    if (!currentPassword) {
      throw new Error('Please enter your current password.');
    }
    const { error: reauthErr } = await supabase.auth.signInWithPassword({
      email: currentUser.email,
      password: currentPassword,
    });
    if (reauthErr) {
      throw new Error('Current password is incorrect.');
    }
  }

  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) throw error;
}

export function hasEmailPasswordIdentity() {
  if (!currentUser) return false;
  return (
    currentUser.app_metadata?.provider === 'email' ||
    (Array.isArray(currentUser.identities) &&
      currentUser.identities.some((i) => i.provider === 'email'))
  );
}

export async function deleteAuthenticatedAccount({ currentPassword = '' } = {}) {
  if (!supabase || !currentUser) {
    throw new Error('You must be signed in to delete your account.');
  }

  if (hasEmailPasswordIdentity()) {
    if (!currentPassword) {
      throw new Error('Please enter your current password to confirm permanent account deletion.');
    }
    const { error: reauthErr } = await supabase.auth.signInWithPassword({
      email: currentUser.email,
      password: currentPassword,
    });
    if (reauthErr) {
      throw new Error('Current password is incorrect.');
    }
  }

  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) {
    throw new Error('Active session token is unavailable. Please sign in again.');
  }

  const res = await fetch('/api/auth/account', {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ confirm: 'DELETE' }),
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok || !payload.deleted) {
    throw new Error(
      payload?.error || 'Account deletion could not be completed on the backend.'
    );
  }

  await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
  storage.clearAllLocalData();
  currentUser = null;
  isRecoverySession = false;
  updateHeaderAuthUI();
  onAuthChangedCallback?.(null);
}

export async function signOutUser() {
  if (supabase) {
    await supabase.auth.signOut();
  }
  currentUser = null;
  isRecoverySession = false;
  updateHeaderAuthUI();
  onAuthChangedCallback?.(null);
  showToast('Signed out.');
}

async function syncProfileFromSupabase(user) {
  if (!supabase || !user) return;
  try {
    let remoteTheme = user.user_metadata?.theme_preference;
    const { data, error } = await supabase
      .from('user_profiles')
      .select('display_name, avatar_url, theme_preference')
      .eq('id', user.id)
      .maybeSingle();

    if (!error && data) {
      if (data.theme_preference) remoteTheme = data.theme_preference;
      if (data.display_name && !user.user_metadata?.full_name) {
        user.user_metadata = { ...user.user_metadata, full_name: data.display_name };
      }
      if (data.avatar_url && !user.user_metadata?.avatar_url) {
        user.user_metadata = { ...user.user_metadata, avatar_url: data.avatar_url };
      }
    } else if (!error && !data) {
      await supabase.from('user_profiles').insert({
        id: user.id,
        display_name: user.user_metadata?.full_name || user.user_metadata?.name || '',
        avatar_url: user.user_metadata?.avatar_url || user.user_metadata?.picture || '',
        theme_preference: storage.getProfile().theme || 'dark',
      });
    }

    if (remoteTheme === 'dark' || remoteTheme === 'light' || remoteTheme === 'system') {
      storage.saveProfile({ theme: remoteTheme });
    }
  } catch {
    // Non-fatal if user_profiles table hasn't been created yet
  }
}

async function syncLocalLibraryToSupabase(userId) {
  if (!supabase || !userId) return;
  try {
    const { data: existingRows, error } = await supabase
      .from('user_library')
      .select('mal_id, status, is_favorite, title, image_url, score, type, episodes, updated_at')
      .eq('user_id', userId);

    if (error) return;

    const cloudMap = new Map((existingRows || []).map((r) => [r.mal_id, r]));
    const localEntries = Object.values(storage.getLibrary());

    const toInsert = localEntries
      .filter((item) => !cloudMap.has(item.mal_id))
      .map((item) => ({
        user_id: userId,
        mal_id: item.mal_id,
        title: item.title,
        image_url: item.image,
        score: item.score,
        type: item.type,
        episodes: item.episodes,
        status: item.status,
        is_favorite: item.isFavorite,
      }));

    if (toInsert.length > 0) {
      await supabase.from('user_library').insert(toInsert);
    }

    for (const row of existingRows || []) {
      storage.saveLibraryEntry(
        {
          mal_id: row.mal_id,
          title: row.title,
          images: { jpg: { large_image_url: row.image_url } },
          score: row.score,
          type: row.type,
          episodes: row.episodes,
        },
        { status: row.status, isFavorite: row.is_favorite }
      );
    }
  } catch {
    // non-fatal
  }
}

export async function syncEntryToSupabase(entry) {
  if (!supabase || !currentUser) return;
  try {
    await supabase.from('user_library').upsert(
      {
        user_id: currentUser.id,
        mal_id: entry.mal_id,
        title: entry.title,
        image_url: entry.image,
        score: entry.score,
        type: entry.type,
        episodes: entry.episodes,
        status: entry.status,
        is_favorite: entry.isFavorite,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,mal_id' }
    );
  } catch {
    // ignore
  }
}

export async function deleteEntryFromSupabase(malId) {
  if (!supabase || !currentUser) return;
  try {
    await supabase.from('user_library').delete().eq('user_id', currentUser.id).eq('mal_id', malId);
  } catch {
    // ignore
  }
}
