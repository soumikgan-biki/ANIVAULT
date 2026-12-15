/**
 * Safe text escaping, English-only metadata helpers, URL validation & UI utilities
 */

const CJK_REGEX = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function hasNonLatinScript(str) {
  return typeof str === 'string' && CJK_REGEX.test(str);
}

/**
 * Returns verified English title, or Latin-script alternative, or safe English fallback.
 * Never returns raw Japanese/Chinese titles.
 */
export function getEnglishTitle(anime) {
  if (!anime) return 'English title unavailable';
  if (anime.title_english && !hasNonLatinScript(anime.title_english)) {
    return anime.title_english;
  }
  if (anime.title && !hasNonLatinScript(anime.title)) {
    return anime.title;
  }
  if (Array.isArray(anime.titles)) {
    const latin = anime.titles.find((t) => t?.title && !hasNonLatinScript(t.title));
    if (latin) return latin.title;
  }
  return 'English title unavailable';
}

export function getEnglishSynopsis(text) {
  if (!text || typeof text !== 'string' || !text.trim()) {
    return 'English description unavailable.';
  }
  if (hasNonLatinScript(text) && text.replace(CJK_REGEX, '').trim().length < 20) {
    return 'English description unavailable.';
  }
  return text.trim();
}

/**
 * Validates external URLs: allows only http: and https:, rejects javascript:/data:/etc.
 * Also safely unwraps JustWatch redirect links (`?r=https%3A%2F%2F...`) when present.
 */
export function sanitizeExternalUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (parsed.hostname.includes('justwatch.com')) {
      const inner = parsed.searchParams.get('r');
      if (inner) {
        const innerParsed = new URL(inner);
        if (innerParsed.protocol === 'http:' || innerParsed.protocol === 'https:') {
          return innerParsed.href;
        }
      }
    }
    return parsed.href;
  } catch {
    return null;
  }
}

export function formatEpisodeDuration(seconds) {
  if (!seconds || typeof seconds !== 'number' || seconds <= 0) return null;
  const mins = Math.round(seconds / 60);
  return `${mins} min`;
}

export function getPosterImage(anime) {
  return (
    anime?.images?.jpg?.large_image_url ||
    anime?.images?.webp?.large_image_url ||
    anime?.images?.jpg?.image_url ||
    'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="100%" height="100%" fill="%230c1326"/><text x="50%" y="50%" fill="%2364748b" font-family="sans-serif" font-size="14" text-anchor="middle">No Image</text></svg>'
  );
}

export function showToast(message) {
  const stack = document.getElementById('toastStack');
  if (!stack) return;
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  stack.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 0.25s ease';
    setTimeout(() => toast.remove(), 260);
  }, 3000);
}

export function renderSkeletonGrid(container, count = 12) {
  container.innerHTML = Array.from({ length: count })
    .map(
      () => `
      <div class="anime-card" aria-hidden="true">
        <div class="card-poster-wrap skeleton"></div>
        <div class="card-body">
          <div class="skeleton" style="height:14px;width:82%;border-radius:6px;"></div>
          <div class="skeleton" style="height:11px;width:50%;border-radius:6px;margin-top:6px;"></div>
        </div>
      </div>`
    )
    .join('');
}
