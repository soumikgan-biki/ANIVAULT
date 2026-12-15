/**
 * ANIVAULT Local Storage Persistence Layer
 * Stores personal library cache, viewing history, search history (max 10), and theme preferences.
 * Never stores passwords or sensitive authentication tokens.
 */

const KEYS = {
  LIBRARY: 'anivault_library_v1',
  HISTORY: 'anivault_history_v1',
  PROFILE: 'anivault_profile_v1',
  SEARCH_HISTORY: 'anivault_search_history_v1',
};

const DEFAULT_PROFILE = {
  theme: 'dark', // 'dark' | 'light' | 'system'
  reducedMotion: false,
};

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

let cloudHooks = { onSave: null, onRemove: null };

export const storage = {
  setCloudHooks(hooks) {
    cloudHooks = { ...cloudHooks, ...hooks };
  },

  // --- Library ---
  getLibrary() {
    return readJson(KEYS.LIBRARY, {});
  },

  getLibraryEntry(malId) {
    const lib = this.getLibrary();
    return lib[String(malId)] || null;
  },

  saveLibraryEntry(anime, updates = {}) {
    const lib = this.getLibrary();
    const id = String(anime.mal_id);
    const existing = lib[id] || {
      mal_id: anime.mal_id,
      title: anime.title_english || anime.title,
      image: anime.images?.jpg?.large_image_url || anime.images?.jpg?.image_url || '',
      score: anime.score ?? null,
      type: anime.type || 'TV',
      episodes: anime.episodes ?? null,
      year: anime.year ?? null,
      genres: (anime.genres || []).map((g) => g.name),
      status: 'plan_to_watch',
      isFavorite: false,
      progress: 0,
      updatedAt: Date.now(),
    };

    lib[id] = {
      ...existing,
      ...updates,
      updatedAt: Date.now(),
    };

    writeJson(KEYS.LIBRARY, lib);
    cloudHooks.onSave?.(lib[id]);
    return lib[id];
  },

  removeLibraryEntry(malId) {
    const lib = this.getLibrary();
    delete lib[String(malId)];
    writeJson(KEYS.LIBRARY, lib);
    cloudHooks.onRemove?.(malId);
  },

  // --- Viewing History ---
  getHistory() {
    return readJson(KEYS.HISTORY, []);
  },

  addHistory(anime) {
    const list = this.getHistory().filter((item) => item.mal_id !== anime.mal_id);
    list.unshift({
      mal_id: anime.mal_id,
      title: anime.title_english || anime.title,
      image: anime.images?.jpg?.large_image_url || anime.images?.jpg?.image_url || '',
      score: anime.score ?? null,
      type: anime.type || 'TV',
      viewedAt: Date.now(),
    });
    writeJson(KEYS.HISTORY, list.slice(0, 24));
  },

  // --- Recent Search History (Max 10, no consecutive duplicates) ---
  getSearchHistory() {
    const raw = readJson(KEYS.SEARCH_HISTORY, []);
    return Array.isArray(raw) ? raw.filter((q) => typeof q === 'string' && q.trim()) : [];
  },

  addSearchHistory(query) {
    const cleaned = typeof query === 'string' ? query.trim() : '';
    if (!cleaned) return this.getSearchHistory();
    const current = this.getSearchHistory();
    // Avoid consecutive duplicates and move re-searched items to top
    if (current[0] && current[0].toLowerCase() === cleaned.toLowerCase()) {
      return current;
    }
    const filtered = current.filter((item) => item.toLowerCase() !== cleaned.toLowerCase());
    filtered.unshift(cleaned);
    const trimmed = filtered.slice(0, 10);
    writeJson(KEYS.SEARCH_HISTORY, trimmed);
    return trimmed;
  },

  removeSearchHistoryItem(query) {
    const next = this.getSearchHistory().filter((item) => item !== query);
    writeJson(KEYS.SEARCH_HISTORY, next);
    return next;
  },

  clearSearchHistory() {
    writeJson(KEYS.SEARCH_HISTORY, []);
    return [];
  },

  // --- Local Preferences (Theme) ---
  getProfile() {
    return { ...DEFAULT_PROFILE, ...readJson(KEYS.PROFILE, {}) };
  },

  saveProfile(partial) {
    const next = { ...this.getProfile(), ...partial };
    writeJson(KEYS.PROFILE, next);
    return next;
  },

  clearAllLocalData() {
    localStorage.removeItem(KEYS.LIBRARY);
    localStorage.removeItem(KEYS.HISTORY);
    localStorage.removeItem(KEYS.PROFILE);
    localStorage.removeItem(KEYS.SEARCH_HISTORY);
  },
};
