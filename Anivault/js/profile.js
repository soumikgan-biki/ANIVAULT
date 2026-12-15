import { storage } from './storage.js';
import { escapeHtml, showToast } from './filters.js';
import {
  changeUserPassword,
  deleteAuthenticatedAccount,
  evaluatePasswordStrength,
  getCurrentUser,
  hasEmailPasswordIdentity,
  isInRecoveryMode,
  setIntendedPath,
  signOutUser,
  updateUserEmail,
  updateUserProfile,
  uploadAvatarToStorage,
} from './auth.js';
import { ANIVAULT_CONFIG } from './config.js';

let navigateToLibraryTab = null;
let navigateToDetail = null;
let navigateFn = null;
let onDataCleared = null;
let systemThemeBound = false;

export function resolveEffectiveTheme(pref) {
  if (pref === 'light') return 'light';
  if (pref === 'system') {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches
      ? 'light'
      : 'dark';
  }
  return 'dark';
}

export function applyStoredPreferences() {
  const pref = storage.getProfile().theme || 'dark';
  const effective = resolveEffectiveTheme(pref);
  document.documentElement.setAttribute('data-theme', effective);

  if (!systemThemeBound && window.matchMedia) {
    systemThemeBound = true;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    mq.addEventListener?.('change', () => {
      if (storage.getProfile().theme === 'system') {
        document.documentElement.setAttribute('data-theme', resolveEffectiveTheme('system'));
      }
    });
  }
}

async function setThemePreference(nextTheme) {
  storage.saveProfile({ theme: nextTheme });
  applyStoredPreferences();
  showToast(
    `Theme set to ${nextTheme === 'system' ? 'System Default' : nextTheme === 'light' ? 'Light' : 'Dark'}`
  );
  if (getCurrentUser()) {
    try {
      await updateUserProfile({ themePreference: nextTheme });
    } catch {
      // Local theme already applied; ignore non-fatal remote sync failure
    }
  }
}

const ALLOWED_AVATAR_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const MAX_AVATAR_FILE_BYTES = 2 * 1024 * 1024;

export function validateAvatarFileMeta(file) {
  if (!file) {
    return { ok: false, reason: 'Please select an image file from your device.' };
  }
  const mime = (file.type || '').toLowerCase();
  const hasValidMime = ALLOWED_AVATAR_MIME_TYPES.has(mime);
  const hasValidExt = typeof file.name === 'string' && /\.(jpe?g|png|webp)$/i.test(file.name);
  if (mime) {
    if (!hasValidMime) {
      return {
        ok: false,
        reason: 'Unsupported file type. Please choose a JPG, JPEG, PNG, or WebP image.',
      };
    }
  } else if (!hasValidExt) {
    return {
      ok: false,
      reason: 'Unsupported file type. Please choose a JPG, JPEG, PNG, or WebP image.',
    };
  }
  if (typeof file.size !== 'number' || file.size <= 0) {
    return { ok: false, reason: 'The selected image file appears to be empty.' };
  }
  if (file.size > MAX_AVATAR_FILE_BYTES) {
    return {
      ok: false,
      reason: 'Avatar file exceeds the 2 MB size limit. Please choose a smaller image.',
    };
  }
  return { ok: true };
}

function validateAndReadLocalAvatarFile(file) {
  return new Promise((resolve, reject) => {
    const check = validateAvatarFileMeta(file);
    if (!check.ok) {
      reject(new Error(check.reason));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Unable to read selected image file.'));
    reader.onload = () => {
      const previewUrl = String(reader.result || '');
      const probe = new Image();
      probe.onerror = () => reject(new Error('Selected file does not contain a valid image.'));
      probe.onload = () => resolve(previewUrl);
      probe.src = previewUrl;
    };
    reader.readAsDataURL(file);
  });
}

function renderAvatarVisual(containerEl, imgUrl, displayName, imgId = '') {
  if (!containerEl) return;
  const fallbackInitial = escapeHtml((displayName || 'M').trim().charAt(0).toUpperCase() || 'M');
  if (!imgUrl) {
    containerEl.innerHTML = fallbackInitial;
    return;
  }
  const idAttr = imgId ? `id="${escapeHtml(imgId)}" ` : '';
  containerEl.innerHTML = `<img ${idAttr}src="${escapeHtml(imgUrl)}" alt="${escapeHtml(
    displayName || 'Avatar'
  )}" referrerpolicy="no-referrer" style="width:100%;height:100%;object-fit:cover;">`;
  const img = containerEl.querySelector('img');
  img?.addEventListener(
    'error',
    () => {
      containerEl.innerHTML = fallbackInitial;
    },
    { once: true }
  );
}

export function initProfileDrawer({ openLibraryTab, openDetail, navigate, afterClearData }) {
  navigateToLibraryTab = openLibraryTab;
  navigateToDetail = openDetail;
  navigateFn = navigate;
  onDataCleared = afterClearData;

  const backdrop = document.getElementById('profileDrawerBackdrop');
  const openBtn = document.getElementById('headerProfileBtn');
  const closeBtn = document.getElementById('closeProfileBtn');

  const confirmBackdrop = document.getElementById('confirmBackdrop');
  const confirmCancel = document.getElementById('confirmCancelBtn');
  const confirmOk = document.getElementById('confirmOkBtn');

  const deleteModal = document.getElementById('deleteAccountModal');
  const closeDeleteModalBtn = document.getElementById('closeDeleteAccountModalBtn');
  const cancelDeleteBtn = document.getElementById('cancelDeleteAccountBtn');

  function openDrawer() {
    const user = getCurrentUser();
    if (!user || isInRecoveryMode()) {
      setIntendedPath(window.location.pathname);
      navigateFn?.('login');
      return;
    }
    renderProfileContent();
    backdrop?.classList.add('open');
    backdrop?.setAttribute('aria-hidden', 'false');
  }

  function closeDrawer() {
    backdrop?.classList.remove('open');
    backdrop?.setAttribute('aria-hidden', 'true');
  }

  openBtn?.addEventListener('click', openDrawer);
  closeBtn?.addEventListener('click', closeDrawer);
  backdrop?.addEventListener('click', (e) => {
    if (e.target === backdrop) closeDrawer();
  });

  confirmCancel?.addEventListener('click', () => {
    confirmBackdrop?.classList.remove('open');
    confirmBackdrop?.setAttribute('aria-hidden', 'true');
  });

  confirmOk?.addEventListener('click', () => {
    storage.clearAllLocalData();
    confirmBackdrop?.classList.remove('open');
    confirmBackdrop?.setAttribute('aria-hidden', 'true');
    applyStoredPreferences();
    renderProfileContent();
    onDataCleared?.();
    showToast('Local cache cleared');
  });

  const closeDeleteModal = () => {
    deleteModal?.classList.remove('open');
    deleteModal?.setAttribute('aria-hidden', 'true');
  };
  closeDeleteModalBtn?.addEventListener('click', closeDeleteModal);
  cancelDeleteBtn?.addEventListener('click', closeDeleteModal);
  deleteModal?.addEventListener('click', (e) => {
    if (e.target === deleteModal) closeDeleteModal();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (deleteModal?.classList.contains('open')) {
        closeDeleteModal();
      } else if (confirmBackdrop?.classList.contains('open')) {
        confirmBackdrop.classList.remove('open');
      } else if (backdrop?.classList.contains('open')) {
        closeDrawer();
      }
    }
  });

  applyStoredPreferences();
}

export function renderProfileContent() {
  const container = document.getElementById('profileDrawerBody');
  if (!container) return;

  const user = getCurrentUser();
  if (!user || isInRecoveryMode()) {
    container.innerHTML = '';
    return;
  }

  const profile = storage.getProfile();
  const library = Object.values(storage.getLibrary());
  const history = storage.getHistory();

  const displayName =
    user.user_metadata?.full_name ||
    user.user_metadata?.name ||
    user.email?.split('@')[0] ||
    'Member';
  const avatarUrl = user.user_metadata?.avatar_url || user.user_metadata?.picture || '';
  const verified = Boolean(user.email_confirmed_at);
  const createdStr = user.created_at
    ? new Date(user.created_at).toLocaleDateString('en-US', { dateStyle: 'medium' })
    : 'Unavailable';

  const watchingCount = library.filter((i) => i.status === 'watching').length;
  const planCount = library.filter((i) => i.status === 'plan_to_watch').length;
  const completedCount = library.filter((i) => i.status === 'completed').length;
  const favCount = library.filter((i) => i.isFavorite).length;

  container.innerHTML = `
    <div class="glass" style="padding:16px;border-radius:var(--radius-md);display:flex;align-items:center;gap:14px;">
      <div id="drawerAvatarPreview" class="avatar-circle" style="width:52px;height:52px;font-size:1.15rem;overflow:hidden;flex-shrink:0;">
        ${
          avatarUrl
            ? `<img id="drawerAvatarImg" src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(displayName)}" referrerpolicy="no-referrer" style="width:100%;height:100%;object-fit:cover;">`
            : escapeHtml(displayName.charAt(0).toUpperCase())
        }
      </div>
      <div style="min-width:0;flex:1;">
        <div style="font-weight:700;font-size:1rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(
          displayName
        )}</div>
        <div style="font-size:0.78rem;color:var(--text-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(
          user.email || ''
        )}</div>
        <div style="font-size:0.72rem;color:var(--accent-green);margin-top:2px;">
          ${verified ? 'Verified Account' : 'Verification Pending'} • Joined ${escapeHtml(createdStr)}
        </div>
      </div>
    </div>

    <button type="button" id="drawerOpenSettingsBtn" class="btn btn-primary btn-sm" style="width:100%;">
      <i class="fa-solid fa-user-gear"></i> Edit Profile &amp; Security Settings
    </button>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
      <button type="button" class="btn btn-glass btn-sm profile-lib-link" data-tab="all">My Library (${library.length})</button>
      <button type="button" class="btn btn-glass btn-sm profile-lib-link" data-tab="favorites">Favorites (${favCount})</button>
      <button type="button" class="btn btn-glass btn-sm profile-lib-link" data-tab="watching">Watching (${watchingCount})</button>
      <button type="button" class="btn btn-glass btn-sm profile-lib-link" data-tab="plan_to_watch">Plan to Watch (${planCount})</button>
      <button type="button" class="btn btn-glass btn-sm profile-lib-link" data-tab="completed" style="grid-column:1/-1;">Completed (${completedCount})</button>
    </div>

    <div>
      <label class="filter-label" for="drawerThemeSelect">Theme Preference</label>
      <select id="drawerThemeSelect" class="filter-control">
        <option value="dark" ${profile.theme === 'dark' ? 'selected' : ''}>Dark Theme</option>
        <option value="light" ${profile.theme === 'light' ? 'selected' : ''}>Light Theme</option>
        <option value="system" ${profile.theme === 'system' ? 'selected' : ''}>System Default</option>
      </select>
    </div>

    <div>
      <div class="filter-label">Viewing History (${history.length})</div>
      <div style="display:flex;flex-direction:column;gap:8px;max-height:150px;overflow-y:auto;">
        ${
          history.length === 0
            ? '<span style="font-size:0.82rem;color:var(--text-muted);">No recently viewed anime yet.</span>'
            : history
                .slice(0, 8)
                .map(
                  (h) => `
                  <button type="button" class="btn btn-glass btn-sm profile-history-item" data-id="${h.mal_id}" style="justify-content:flex-start;text-align:left;">
                    <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(h.title)}</span>
                  </button>`
                )
                .join('')
        }
      </div>
    </div>

    <div style="margin-top:auto;display:flex;flex-direction:column;gap:8px;">
      <button type="button" id="requestClearDataBtn" class="btn btn-glass btn-sm">
        <i class="fa-solid fa-trash"></i> Clear Local Cache
      </button>
      <button type="button" id="drawerSignOutBtn" class="btn btn-glass btn-sm danger-btn">
        <i class="fa-solid fa-right-from-bracket"></i> Sign Out
      </button>
    </div>
  `;

  renderAvatarVisual(document.getElementById('drawerAvatarPreview'), avatarUrl, displayName, 'drawerAvatarImg');

  document.getElementById('drawerOpenSettingsBtn')?.addEventListener('click', () => {
    document.getElementById('profileDrawerBackdrop')?.classList.remove('open');
    navigateFn?.('account');
  });

  document.getElementById('drawerThemeSelect')?.addEventListener('change', (e) => {
    void setThemePreference(e.target.value);
  });

  container.querySelectorAll('.profile-lib-link').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.getAttribute('data-tab') || 'all';
      document.getElementById('profileDrawerBackdrop')?.classList.remove('open');
      navigateToLibraryTab?.(tab);
    });
  });

  container.querySelectorAll('.profile-history-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.getAttribute('data-id'));
      document.getElementById('profileDrawerBackdrop')?.classList.remove('open');
      navigateToDetail?.(id);
    });
  });

  document.getElementById('requestClearDataBtn')?.addEventListener('click', () => {
    const confirmBackdrop = document.getElementById('confirmBackdrop');
    confirmBackdrop?.classList.add('open');
    confirmBackdrop?.setAttribute('aria-hidden', 'false');
  });

  document.getElementById('drawerSignOutBtn')?.addEventListener('click', async () => {
    document.getElementById('profileDrawerBackdrop')?.classList.remove('open');
    await signOutUser();
    navigateFn?.('home');
  });
}

/* ============================================================
   DEDICATED ACCOUNT & SECURITY SETTINGS PAGE (/account)
   ============================================================ */
export function renderAccountSettingsPage(options = {}) {
  const host = document.getElementById('accountSettingsHost');
  if (!host) return;

  const user = getCurrentUser();
  if (!user || isInRecoveryMode()) {
    setIntendedPath('/account');
    navigateFn?.('login');
    return;
  }

  const profile = storage.getProfile();
  const displayName =
    user.user_metadata?.full_name ||
    user.user_metadata?.name ||
    user.email?.split('@')[0] ||
    'Member';
  const avatarUrl = user.user_metadata?.avatar_url || user.user_metadata?.picture || '';
  const verified = Boolean(user.email_confirmed_at);
  const createdStr = user.created_at
    ? new Date(user.created_at).toLocaleDateString('en-US', { dateStyle: 'long' })
    : 'Unavailable';

  const hasEmailProvider =
    user.app_metadata?.provider === 'email' ||
    (Array.isArray(user.identities) && user.identities.some((i) => i.provider === 'email'));

  host.innerHTML = `
    <div style="margin-top:28px;margin-bottom:24px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px;">
      <div>
        <h1 class="section-heading" style="font-size:1.85rem;">
          <span class="section-accent-bar"></span> Profile &amp; Account Settings
        </h1>
        <p style="margin:6px 0 0;font-size:0.88rem;color:var(--text-secondary);">
          Manage your profile, security credentials, appearance theme, and account controls.
        </p>
      </div>
      <button type="button" id="accountBackHomeBtn" class="btn btn-glass btn-sm">
        <i class="fa-solid fa-arrow-left"></i> Back to Home
      </button>
    </div>

    <!-- Profile Overview Card -->
    <section class="glass" style="padding:24px;border-radius:var(--radius-lg);display:flex;flex-wrap:wrap;align-items:center;gap:20px;margin-bottom:24px;">
      <div id="accountAvatarPreview" class="avatar-circle" style="width:76px;height:76px;font-size:1.7rem;overflow:hidden;flex-shrink:0;">
        ${
          avatarUrl
            ? `<img src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(displayName)}" style="width:100%;height:100%;object-fit:cover;">`
            : escapeHtml(displayName.charAt(0).toUpperCase())
        }
      </div>
      <div style="flex:1;min-width:220px;">
        <h2 style="margin:0 0 4px;font-size:1.35rem;">${escapeHtml(displayName)}</h2>
        <div style="font-size:0.9rem;color:var(--text-secondary);">${escapeHtml(user.email || '')}</div>
        <div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:10px;">
          <span class="stat-chip" style="color:var(--accent-green);font-size:0.76rem;">
            <i class="fa-solid fa-circle-check"></i> ${verified ? 'Verified Account' : 'Email Verification Pending'}
          </span>
          <span class="stat-chip" style="font-size:0.76rem;">
            Member since ${escapeHtml(createdStr)}
          </span>
        </div>
      </div>
    </section>

    <div class="account-grid">
      <!-- 1. Account Information -->
      <section class="glass account-card">
        <h3 style="margin:0 0 6px;font-size:1.15rem;"><i class="fa-regular fa-id-card" style="color:var(--accent-cyan);"></i> Account Information</h3>
        <p style="margin:0 0 18px;font-size:0.84rem;color:var(--text-secondary);">
          Update your display name and profile avatar.
        </p>

        <div id="profileMsgBox" style="display:none;margin-bottom:12px;"></div>

        <form id="accountProfileForm" style="display:flex;flex-direction:column;gap:14px;">
          <div>
            <label class="filter-label" for="accDisplayName">Display Name</label>
            <input id="accDisplayName" class="filter-control" type="text" required minlength="2" maxlength="40" value="${escapeHtml(
              displayName
            )}" />
          </div>

          <div>
            <span class="filter-label">Profile Avatar</span>
            <input id="accAvatarFile" class="sr-only" type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" />
            <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
              <button type="button" id="accUploadAvatarBtn" class="btn btn-glass btn-sm">
                <i class="fa-solid fa-cloud-arrow-up"></i> Upload Avatar
              </button>
              <button type="button" id="accCancelAvatarBtn" class="btn btn-glass btn-sm" style="display:none;">
                <i class="fa-solid fa-xmark"></i> Cancel
              </button>
              ${
                avatarUrl
                  ? `<button type="button" id="accRemoveAvatarBtn" class="btn btn-glass btn-sm danger-btn">
                       <i class="fa-regular fa-trash-can"></i> Remove Avatar
                     </button>`
                  : ''
              }
            </div>
            <div style="margin-top:6px;font-size:0.75rem;color:var(--text-muted);">
              Choose an image from your device (JPG, JPEG, PNG, or WebP • Max 2 MB).
            </div>
            <div id="accAvatarStatus" style="display:none;margin-top:8px;font-size:0.78rem;color:var(--text-secondary);"></div>
          </div>

          <button type="submit" id="saveProfileBtn" class="btn btn-primary btn-sm" style="align-self:flex-start;">
            Save Profile
          </button>
        </form>

        <hr style="border:none;border-top:1px solid var(--border-subtle);margin:22px 0;">

        <h4 style="margin:0 0 6px;font-size:0.98rem;">Registered Email</h4>
        <p style="margin:0 0 12px;font-size:0.8rem;color:var(--text-secondary);">
          Current email: <strong>${escapeHtml(user.email || '')}</strong>. Updating your email sends a verification link to the new address; your email will not change until verified.
        </p>
        <div id="emailMsgBox" style="display:none;margin-bottom:12px;"></div>
        <form id="accountEmailForm" style="display:flex;gap:8px;flex-wrap:wrap;">
          <input id="accNewEmail" class="filter-control" type="email" required placeholder="new-email@example.com" style="flex:1;min-width:190px;" />
          <button type="submit" id="saveEmailBtn" class="btn btn-glass btn-sm">Update Email</button>
        </form>
      </section>

      <!-- 2. Security & Change Password -->
      <section class="glass account-card">
        <h3 style="margin:0 0 6px;font-size:1.15rem;"><i class="fa-solid fa-shield-halved" style="color:var(--accent-green);"></i> Security</h3>
        <p style="margin:0 0 18px;font-size:0.84rem;color:var(--text-secondary);">
          Change your password securely. Passwords are never stored locally or exposed.
        </p>

        <div id="securityMsgBox" style="display:none;margin-bottom:12px;"></div>

        <form id="accountSecurityForm" novalidate style="display:flex;flex-direction:column;gap:14px;">
          ${
            hasEmailProvider
              ? `<div>
                   <label class="filter-label" for="secCurrentPw">Current Password</label>
                   <div class="pw-field-wrap">
                     <input id="secCurrentPw" class="filter-control" type="password" required autocomplete="current-password" placeholder="Enter current password" style="padding-right:40px;" />
                     <button type="button" class="pw-toggle-btn" data-acc-toggle="secCurrentPw" aria-label="Show or hide current password">
                       <i class="fa-regular fa-eye"></i>
                     </button>
                   </div>
                 </div>`
              : `<div style="padding:10px 12px;border-radius:var(--radius-sm);background:rgba(34,211,238,0.1);border:1px solid rgba(34,211,238,0.28);font-size:0.8rem;color:var(--text-secondary);">
                   Signed in via Google OAuth. You can add a backup password for email sign-in below.
                 </div>`
          }

          <div>
            <label class="filter-label" for="secNewPw">New Password</label>
            <div class="pw-field-wrap">
              <input id="secNewPw" class="filter-control" type="password" required minlength="8" autocomplete="new-password" placeholder="Minimum 8 characters" style="padding-right:40px;" />
              <button type="button" class="pw-toggle-btn" data-acc-toggle="secNewPw" aria-label="Show or hide new password">
                <i class="fa-regular fa-eye"></i>
              </button>
            </div>
            <div class="pw-strength-bar"><div class="pw-strength-fill" id="secPwStrengthFill"></div></div>
            <div id="secPwStrengthLabel" style="font-size:0.74rem;color:var(--text-muted);margin-top:4px;"></div>
          </div>

          <div>
            <label class="filter-label" for="secConfirmPw">Confirm New Password</label>
            <div class="pw-field-wrap">
              <input id="secConfirmPw" class="filter-control" type="password" required minlength="8" autocomplete="new-password" placeholder="Re-enter new password" style="padding-right:40px;" />
              <button type="button" class="pw-toggle-btn" data-acc-toggle="secConfirmPw" aria-label="Show or hide confirm password">
                <i class="fa-regular fa-eye"></i>
              </button>
            </div>
          </div>

          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;">
            <button type="submit" id="saveSecurityBtn" class="btn btn-primary btn-sm">
              Save Password
            </button>
            <button type="button" id="secForgotPwBtn" style="background:none;border:none;color:var(--accent-cyan);font-size:0.82rem;cursor:pointer;">
              Forgot Password?
            </button>
          </div>
        </form>
      </section>

      <!-- 3. Theme Settings -->
      <section class="glass account-card">
        <h3 style="margin:0 0 6px;font-size:1.15rem;"><i class="fa-solid fa-palette" style="color:var(--accent-cyan);"></i> Theme Settings</h3>
        <p style="margin:0 0 18px;font-size:0.84rem;color:var(--text-secondary);">
          Choose how ANIVAULT appears across all pages. Your preference is saved persistently.
        </p>

        <div class="theme-option-grid" id="accountThemeGrid">
          ${[
            { id: 'dark', label: 'Dark Theme', icon: 'fa-moon' },
            { id: 'light', label: 'Light Theme', icon: 'fa-sun' },
            { id: 'system', label: 'System Default', icon: 'fa-desktop' },
          ]
            .map(
              (t) => `
              <button type="button" class="theme-choice-btn ${
                profile.theme === t.id ? 'active' : ''
              }" data-theme-choice="${t.id}">
                <i class="fa-solid ${t.icon}"></i>
                <span>${t.label}</span>
              </button>`
            )
            .join('')}
        </div>
      </section>

      <!-- 4. Account Controls -->
      <section class="glass account-card">
        <h3 style="margin:0 0 6px;font-size:1.15rem;"><i class="fa-solid fa-sliders" style="color:var(--accent-amber);"></i> Account Controls</h3>
        <p style="margin:0 0 18px;font-size:0.84rem;color:var(--text-secondary);">
          Sign out of this device or permanently remove your ANIVAULT account.
        </p>

        <div style="display:flex;flex-direction:column;gap:12px;">
          <button type="button" id="accSignOutBtn" class="btn btn-glass btn-sm" style="justify-content:flex-start;">
            <i class="fa-solid fa-right-from-bracket"></i> Sign Out
          </button>

          <button type="button" id="accOpenDeleteBtn" class="btn btn-glass btn-sm danger-btn" style="justify-content:flex-start;">
            <i class="fa-solid fa-user-xmark"></i> Delete Account Permanently
          </button>

          ${
            !ANIVAULT_CONFIG.ACCOUNT_DELETE_ENABLED
              ? `<p style="margin:0;font-size:0.76rem;color:var(--text-muted);">
                   Permanent account deletion requires <code>SUPABASE_SERVICE_ROLE_KEY</code> on the backend server.
                 </p>`
              : ''
          }
        </div>
      </section>
    </div>
  `;

  const showBanner = (boxId, text, variant = 'success') => {
    const box = document.getElementById(boxId);
    if (!box) return;
    const type = variant === true ? 'error' : variant === false ? 'success' : variant || 'success';
    box.className = `status-banner ${type}`;
    box.style.display = 'block';
    box.textContent = text;
  };

  renderAvatarVisual(document.getElementById('accountAvatarPreview'), avatarUrl, displayName, 'accAvatarPreviewImg');
  if (options?.successMessage) {
    showBanner('profileMsgBox', options.successMessage, 'success');
  }

  let pendingAvatarFile = null;
  let removedAvatar = false;
  let isUploadingAvatar = false;

  const setAvatarStatus = (text, tone = 'info') => {
    const statusEl = document.getElementById('accAvatarStatus');
    if (!statusEl) return;
    if (!text) {
      statusEl.style.display = 'none';
      statusEl.textContent = '';
      return;
    }
    statusEl.removeAttribute('style');
    statusEl.className = tone === 'error' || tone === 'success' ? `status-banner ${tone}` : '';
    statusEl.style.marginTop = '8px';
    if (tone === 'loading') {
      statusEl.style.display = 'flex';
      statusEl.style.alignItems = 'center';
      statusEl.style.gap = '6px';
      statusEl.style.padding = '8px 10px';
      statusEl.style.borderRadius = 'var(--radius-sm)';
      statusEl.style.background = 'var(--bg-surface)';
      statusEl.style.border = '1px solid var(--border-subtle)';
      statusEl.style.color = 'var(--text-secondary)';
      statusEl.innerHTML = `<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> <span>${escapeHtml(text)}</span>`;
    } else {
      statusEl.style.display = 'block';
      statusEl.textContent = text;
    }
  };

  const syncAvatarButtons = () => {
    const uploadBtn = document.getElementById('accUploadAvatarBtn');
    const cancelBtn = document.getElementById('accCancelAvatarBtn');
    if (uploadBtn) {
      uploadBtn.innerHTML = pendingAvatarFile
        ? '<i class="fa-solid fa-arrows-rotate"></i> Replace Selection'
        : '<i class="fa-solid fa-cloud-arrow-up"></i> Upload Avatar';
      uploadBtn.disabled = isUploadingAvatar;
    }
    if (cancelBtn) {
      cancelBtn.style.display = pendingAvatarFile || removedAvatar ? 'inline-flex' : 'none';
      cancelBtn.disabled = isUploadingAvatar;
    }
  };

  document.getElementById('accountBackHomeBtn')?.addEventListener('click', () => navigateFn?.('home'));

  document.getElementById('accUploadAvatarBtn')?.addEventListener('click', () => {
    if (isUploadingAvatar) return;
    const fileInput = document.getElementById('accAvatarFile');
    if (fileInput) {
      fileInput.value = '';
      fileInput.click();
    }
  });

  document.getElementById('accCancelAvatarBtn')?.addEventListener('click', () => {
    if (isUploadingAvatar) return;
    pendingAvatarFile = null;
    removedAvatar = false;
    const fileEl = document.getElementById('accAvatarFile');
    if (fileEl) fileEl.value = '';
    renderAvatarVisual(document.getElementById('accountAvatarPreview'), avatarUrl, displayName, 'accAvatarPreviewImg');
    setAvatarStatus('');
    syncAvatarButtons();
  });

  document.getElementById('accRemoveAvatarBtn')?.addEventListener('click', () => {
    if (isUploadingAvatar) return;
    pendingAvatarFile = null;
    removedAvatar = true;
    const fileEl = document.getElementById('accAvatarFile');
    if (fileEl) fileEl.value = '';
    renderAvatarVisual(document.getElementById('accountAvatarPreview'), '', displayName);
    setAvatarStatus('Avatar will revert to the default avatar when you click Save Profile.', 'success');
    syncAvatarButtons();
  });

  document.getElementById('accAvatarFile')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setAvatarStatus('Validating selected image...', 'loading');
      const localPreviewUrl = await validateAndReadLocalAvatarFile(file);
      pendingAvatarFile = file;
      removedAvatar = false;
      renderAvatarVisual(
        document.getElementById('accountAvatarPreview'),
        localPreviewUrl,
        displayName,
        'accAvatarPreviewImg'
      );
      setAvatarStatus(
        `Preview ready (${file.name}). Click Save Profile to upload or Cancel to keep your previous avatar.`,
        'success'
      );
      syncAvatarButtons();
    } catch (err) {
      pendingAvatarFile = null;
      e.target.value = '';
      renderAvatarVisual(
        document.getElementById('accountAvatarPreview'),
        removedAvatar ? '' : avatarUrl,
        displayName,
        'accAvatarPreviewImg'
      );
      setAvatarStatus(err?.message || 'Unable to process image.', 'error');
      showBanner('profileMsgBox', err?.message || 'Unable to process image.', 'error');
      syncAvatarButtons();
    }
  });

  document.getElementById('accountProfileForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (isUploadingAvatar) return;

    const nameInput = document.getElementById('accDisplayName')?.value?.trim() || '';
    const btn = document.getElementById('saveProfileBtn');

    if (nameInput.length < 2) {
      showBanner('profileMsgBox', 'Display name must be at least 2 characters.', 'error');
      return;
    }

    isUploadingAvatar = true;
    syncAvatarButtons();
    if (btn) {
      btn.disabled = true;
      btn.textContent = pendingAvatarFile ? 'Uploading Avatar...' : 'Saving...';
    }
    if (pendingAvatarFile) {
      setAvatarStatus('Uploading avatar to secure storage...', 'loading');
    }

    try {
      let finalAvatar = avatarUrl;
      if (removedAvatar && !pendingAvatarFile) {
        finalAvatar = '';
      } else if (pendingAvatarFile) {
        finalAvatar = await uploadAvatarToStorage(pendingAvatarFile);
      }

      await updateUserProfile({ displayName: nameInput, avatarUrl: finalAvatar });
      const msg = pendingAvatarFile
        ? 'Avatar uploaded and profile saved!'
        : removedAvatar
        ? 'Avatar removed and profile saved!'
        : 'Profile updated!';
      pendingAvatarFile = null;
      removedAvatar = false;
      isUploadingAvatar = false;
      showToast(msg);
      renderAccountSettingsPage({ successMessage: msg });
    } catch (err) {
      isUploadingAvatar = false;
      // Preserve previous avatar preview if upload failed
      renderAvatarVisual(document.getElementById('accountAvatarPreview'), avatarUrl, displayName, 'accAvatarPreviewImg');
      setAvatarStatus(err?.message || 'Avatar upload failed. Previous avatar preserved.', 'error');
      showBanner('profileMsgBox', err?.message || 'Unable to update profile.', 'error');
      syncAvatarButtons();
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Save Profile';
      }
    }
  });

  document.getElementById('accountEmailForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const newEmail = document.getElementById('accNewEmail')?.value?.trim() || '';
    const btn = document.getElementById('saveEmailBtn');
    if (btn) btn.disabled = true;
    try {
      await updateUserEmail(newEmail);
      showBanner(
        'emailMsgBox',
        'Verification email sent! Please confirm the link in your new inbox before your email changes.'
      );
      document.getElementById('accNewEmail').value = '';
    } catch (err) {
      showBanner('emailMsgBox', err?.message || 'Unable to initiate email update.', true);
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  // Security password toggles & strength meter
  host.querySelectorAll('[data-acc-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.getAttribute('data-acc-toggle'));
      if (!target) return;
      const next = target.type === 'password' ? 'text' : 'password';
      target.type = next;
      btn.innerHTML =
        next === 'text' ? '<i class="fa-regular fa-eye-slash"></i>' : '<i class="fa-regular fa-eye"></i>';
    });
  });

  document.getElementById('secNewPw')?.addEventListener('input', (e) => {
    const res = evaluatePasswordStrength(e.target.value);
    const fill = document.getElementById('secPwStrengthFill');
    const lbl = document.getElementById('secPwStrengthLabel');
    if (fill) {
      fill.style.width = `${res.pct}%`;
      fill.style.backgroundColor = res.color;
    }
    if (lbl) lbl.textContent = res.label ? `Password strength: ${res.label}` : '';
  });

  document.getElementById('secForgotPwBtn')?.addEventListener('click', () => {
    navigateFn?.('forgot-password');
  });

  document.getElementById('accountSecurityForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const currentPassword = document.getElementById('secCurrentPw')?.value || '';
    const newPassword = document.getElementById('secNewPw')?.value || '';
    const confirmPassword = document.getElementById('secConfirmPw')?.value || '';
    const btn = document.getElementById('saveSecurityBtn');

    if (newPassword.length < 8) {
      showBanner('securityMsgBox', 'New password must be at least 8 characters long.', true);
      return;
    }
    if (evaluatePasswordStrength(newPassword).score < 2) {
      showBanner(
        'securityMsgBox',
        'Please choose a stronger password (include uppercase letters, numbers, or symbols).',
        true
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      showBanner('securityMsgBox', 'New password and confirmation do not match.', true);
      return;
    }

    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Updating...';
    }
    try {
      await changeUserPassword({ currentPassword, newPassword });
      showBanner('securityMsgBox', 'Password updated successfully.');
      document.getElementById('accountSecurityForm')?.reset();
      const fill = document.getElementById('secPwStrengthFill');
      const lbl = document.getElementById('secPwStrengthLabel');
      if (fill) fill.style.width = '0%';
      if (lbl) lbl.textContent = '';
    } catch (err) {
      showBanner('securityMsgBox', err?.message || 'Unable to update password.', true);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Save Password';
      }
    }
  });

  // Theme buttons
  host.querySelectorAll('[data-theme-choice]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const chosen = btn.getAttribute('data-theme-choice');
      host.querySelectorAll('[data-theme-choice]').forEach((b) =>
        b.classList.toggle('active', b.getAttribute('data-theme-choice') === chosen)
      );
      await setThemePreference(chosen);
    });
  });

  // Sign Out
  document.getElementById('accSignOutBtn')?.addEventListener('click', async () => {
    await signOutUser();
    navigateFn?.('home');
  });

  // Delete Account Modal
  document.getElementById('accOpenDeleteBtn')?.addEventListener('click', () => {
    const modal = document.getElementById('deleteAccountModal');
    const confirmInput = document.getElementById('deleteConfirmInput');
    const pwGroup = document.getElementById('deletePasswordGroup');
    const pwInput = document.getElementById('deleteCurrentPassword');
    const errEl = document.getElementById('deleteAccountError');
    if (confirmInput) confirmInput.value = '';
    if (pwInput) pwInput.value = '';
    if (pwGroup) pwGroup.style.display = hasEmailPasswordIdentity() ? 'block' : 'none';
    if (errEl) errEl.style.display = 'none';
    modal?.classList.add('open');
    modal?.setAttribute('aria-hidden', 'false');
  });

  const confirmDeleteBtn = document.getElementById('confirmDeleteAccountBtn');
  if (confirmDeleteBtn) {
    confirmDeleteBtn.onclick = async () => {
      const typed = document.getElementById('deleteConfirmInput')?.value?.trim() || '';
      const currentPassword = document.getElementById('deleteCurrentPassword')?.value || '';
      const errEl = document.getElementById('deleteAccountError');
      if (typed !== 'DELETE') {
        if (errEl) {
          errEl.textContent = 'Please type DELETE in all caps to confirm permanent deletion.';
          errEl.style.display = 'block';
        }
        return;
      }

      confirmDeleteBtn.disabled = true;
      confirmDeleteBtn.textContent = 'Deleting...';
      try {
        await deleteAuthenticatedAccount({ currentPassword });
        document.getElementById('deleteAccountModal')?.classList.remove('open');
        showToast('Your ANIVAULT account has been permanently deleted.');
        navigateFn?.('home');
      } catch (err) {
        if (errEl) {
          errEl.textContent = err?.message || 'Account deletion failed.';
          errEl.style.display = 'block';
        }
      } finally {
        confirmDeleteBtn.disabled = false;
        confirmDeleteBtn.textContent = 'Delete Forever';
      }
    };
  }
}
