/**
 * ANIVAULT Centralized API Service
 * Robust request layer with timeout (AbortController), exponential backoff + jitter,
 * Retry-After support, stale-cache fallback, deduplication, and JSON validation.
 */

const BASE_URL = 'https://api.tenrai.org/v1';
const REQUEST_TIMEOUT_MS = 10000;
const MAX_RETRIES = 3;

const responseCache = new Map();
const inFlight = new Map();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableStatus(status) {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

async function fetchWithTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function request(endpoint, ttlMs = 5 * 60 * 1000) {
  const url = `${BASE_URL}${endpoint}`;
  const cached = ttlMs > 0 ? responseCache.get(url) : null;

  if (cached && Date.now() < cached.expiresAt) {
    return { ...cached.data, _fromCache: false, _staleFallback: false };
  }

  if (inFlight.has(url)) {
    return inFlight.get(url);
  }

  const promise = (async () => {
    let lastError = null;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        const res = await fetchWithTimeout(url, REQUEST_TIMEOUT_MS);

        if (!res.ok) {
          // Never retry client errors like 400 or 404
          if (!isRetryableStatus(res.status) || attempt === MAX_RETRIES) {
            const err = new Error(
              res.status === 404
                ? 'Requested item was not found.'
                : 'Unable to load anime right now. Please try again.'
            );
            err.status = res.status;
            throw err;
          }

          const retryAfter = Number(res.headers.get('retry-after'));
          const delay =
            !Number.isNaN(retryAfter) && retryAfter > 0
              ? retryAfter * 1000
              : 500 * Math.pow(2, attempt) + Math.random() * 250;
          await sleep(delay);
          continue;
        }

        const json = await res.json();
        if (!json || typeof json !== 'object' || !('data' in json)) {
          throw new Error('Received an unexpected response from the anime service.');
        }

        responseCache.set(url, { data: json, expiresAt: Date.now() + ttlMs });
        return { ...json, _fromCache: false, _staleFallback: false };
      } catch (err) {
        lastError = err;
        const isClientErr = err && typeof err.status === 'number' && !isRetryableStatus(err.status);
        if (isClientErr || attempt === MAX_RETRIES) {
          break;
        }
        const delay = 500 * Math.pow(2, attempt) + Math.random() * 250;
        await sleep(delay);
      }
    }

    // Fallback to stale cached data if available
    if (cached) {
      return { ...cached.data, _fromCache: true, _staleFallback: true };
    }

    const msg =
      lastError?.name === 'AbortError'
        ? 'Connection timed out. Please try again.'
        : lastError?.message || 'Connection temporarily unavailable.';
    throw new Error(msg);
  })();

  inFlight.set(url, promise);
  try {
    return await promise;
  } finally {
    inFlight.delete(url);
  }
}

export const api = {
  getTrendingAnime(limit = 12, page = 1) {
    return request(`/top/anime?filter=airing&page=${page}&limit=${limit}`);
  },

  getTopRatedAnime(limit = 12, page = 1) {
    return request(`/top/anime?page=${page}&limit=${limit}`);
  },

  getPopularAnime(limit = 12, page = 1) {
    return request(`/top/anime?filter=bypopularity&page=${page}&limit=${limit}`);
  },

  getMovies(limit = 18, page = 1) {
    return request(`/top/anime?type=movie&page=${page}&limit=${limit}`);
  },

  getSchedule(day = '') {
    const q = day ? `?filter=${encodeURIComponent(day)}&limit=20` : '?limit=20';
    return request(`/schedules${q}`);
  },

  getRandomAnime() {
    return request('/random/anime', 0);
  },

  getAnimeNews(id) {
    return request(`/anime/${encodeURIComponent(id)}/news`, 15 * 60 * 1000);
  },

  getAiringAnime(limit = 12) {
    return request(`/top/anime?filter=airing&limit=${limit}`);
  },

  getSeasonalNow(limit = 12) {
    return request(`/seasons/now?limit=${limit}`);
  },

  getUpcomingAnime(limit = 12) {
    return request(`/seasons/upcoming?limit=${limit}`);
  },

  getGenres() {
    return request('/genres/anime', 60 * 60 * 1000);
  },

  searchAnime(query, options = {}) {
    const params = new URLSearchParams();
    if (query) params.set('q', query);
    params.set('limit', String(options.limit || 18));
    if (options.page) params.set('page', String(options.page));
    if (options.type) params.set('type', options.type);
    if (options.status) params.set('status', options.status);
    if (options.genres) params.set('genres', options.genres);
    if (options.min_score) params.set('min_score', options.min_score);
    if (options.year) {
      params.set('start_date', `${options.year}-01-01`);
      params.set('end_date', `${options.year}-12-31`);
    }
    if (options.order_by) params.set('order_by', options.order_by);
    if (options.sort) params.set('sort', options.sort);
    params.set('sfw', 'true');
    return request(`/anime?${params.toString()}`);
  },

  getAnimeDetails(id) {
    return request(`/anime/${encodeURIComponent(id)}`);
  },

  getAnimeCharacters(id) {
    return request(`/anime/${encodeURIComponent(id)}/characters`);
  },

  getAnimeEpisodes(id, page = 1) {
    return request(`/anime/${encodeURIComponent(id)}/episodes?page=${encodeURIComponent(page)}`);
  },

  getAnimeStreaming(id) {
    return request(`/anime/${encodeURIComponent(id)}/streaming`);
  },

  getAnimeRecommendations(id) {
    return request(`/anime/${encodeURIComponent(id)}/recommendations`);
  },

  getCharacterFull(id) {
    return request(`/characters/${encodeURIComponent(id)}/full`);
  },
};
