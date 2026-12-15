import { api } from './api.js';
import { storage } from './storage.js';
import { escapeHtml, renderSkeletonGrid } from './filters.js';
import { renderAnimeGrid } from './anime.js';

let debounceTimer = null;
let genresLoaded = false;

export function initSearchAndDiscover({ onSelectAnime, onBrowseQuery }) {
  const overlay = document.getElementById('searchOverlay');
  const openBtn = document.getElementById('openSearchBtn');
  const closeBtn = document.getElementById('closeSearchBtn');
  const clearBtn = document.getElementById('clearSearchBtn');
  const viewAllBtn = document.getElementById('searchViewAllBtn');
  const input = document.getElementById('searchOverlayInput');
  const resultsGrid = document.getElementById('searchResultsGrid');
  const statusEl = document.getElementById('searchStatus');

  const searchBarWrap = document.getElementById('searchBarWrap');
  const dropdown = document.getElementById('recentSearchDropdown');
  const recentListEl = document.getElementById('recentSearchList');
  const clearAllBtn = document.getElementById('clearAllSearchHistoryBtn');

  let focusedHistoryIdx = -1;

  function renderRecentDropdown() {
    if (!recentListEl || !clearAllBtn) return;
    const items = storage.getSearchHistory();
    clearAllBtn.style.display = items.length > 0 ? 'inline-block' : 'none';

    if (items.length === 0) {
      recentListEl.innerHTML = `
        <div class="recent-search-empty">
          No recent searches yet. Search for any anime title to save it here.
        </div>
      `;
      return;
    }

    recentListEl.innerHTML = items
      .map(
        (query, idx) => `
        <div class="recent-search-item ${idx === focusedHistoryIdx ? 'focused' : ''}" data-idx="${idx}">
          <button type="button" class="recent-search-query-btn" data-query="${escapeHtml(query)}">
            <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
            <span class="recent-search-query-text">${escapeHtml(query)}</span>
          </button>
          <button type="button" class="recent-search-remove-btn" data-remove="${escapeHtml(
            query
          )}" aria-label="Remove ${escapeHtml(query)} from recent searches" title="Remove">
            <i class="fa-solid fa-xmark" aria-hidden="true"></i>
          </button>
        </div>`
      )
      .join('');

    recentListEl.querySelectorAll('.recent-search-query-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = btn.getAttribute('data-query') || '';
        if (input) input.value = q;
        closeDropdown();
        void runSearch(q, false, true);
      });
    });

    recentListEl.querySelectorAll('.recent-search-remove-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const q = btn.getAttribute('data-remove') || '';
        storage.removeSearchHistoryItem(q);
        focusedHistoryIdx = -1;
        renderRecentDropdown();
        input?.focus();
      });
    });
  }

  function openDropdown() {
    focusedHistoryIdx = -1;
    renderRecentDropdown();
    dropdown?.classList.add('open');
    dropdown?.setAttribute('aria-hidden', 'false');
  }

  function closeDropdown() {
    focusedHistoryIdx = -1;
    dropdown?.classList.remove('open');
    dropdown?.setAttribute('aria-hidden', 'true');
  }

  function openSearch() {
    renderRecentDropdown();
    overlay?.classList.add('open');
    overlay?.setAttribute('aria-hidden', 'false');
    openDropdown();
    requestAnimationFrame(() => {
      input?.focus();
    });
  }

  function closeSearch() {
    closeDropdown();
    overlay?.classList.remove('open');
    overlay?.setAttribute('aria-hidden', 'true');
  }

  openBtn?.addEventListener('click', openSearch);
  closeBtn?.addEventListener('click', closeSearch);
  overlay?.addEventListener('click', (e) => {
    if (e.target === overlay) {
      closeSearch();
      return;
    }
    if (searchBarWrap && !searchBarWrap.contains(e.target)) {
      closeDropdown();
    }
  });

  clearAllBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    storage.clearSearchHistory();
    renderRecentDropdown();
    input?.focus();
  });

  input?.addEventListener('focus', () => {
    openDropdown();
  });

  input?.addEventListener('click', () => {
    openDropdown();
  });

  // Close search overlay whenever a user clicks a result card (excluding quick-save bookmark button)
  resultsGrid?.addEventListener('click', (e) => {
    const card = e.target.closest('.anime-card');
    const quickSave = e.target.closest('.card-quick-save');
    if (card && !quickSave) {
      const currentQ = input?.value?.trim();
      if (currentQ) storage.addSearchHistory(currentQ);
      closeSearch();
    }
  });

  viewAllBtn?.addEventListener('click', () => {
    const q = input?.value?.trim() || '';
    if (q) storage.addSearchHistory(q);
    closeSearch();
    onBrowseQuery?.(q);
  });

  clearBtn?.addEventListener('click', () => {
    if (input) input.value = '';
    if (resultsGrid) resultsGrid.innerHTML = '';
    if (statusEl) statusEl.textContent = 'Type an anime title and press Enter...';
    if (viewAllBtn) viewAllBtn.style.display = 'none';
    openDropdown();
    input?.focus();
  });

  async function runSearch(query, quickOpenFirst = false, saveHistory = false) {
    const trimmed = query.trim();
    if (!trimmed) {
      if (resultsGrid) resultsGrid.innerHTML = '';
      if (statusEl) statusEl.textContent = 'Type an anime title and press Enter...';
      if (viewAllBtn) viewAllBtn.style.display = 'none';
      return;
    }

    if (saveHistory) {
      storage.addSearchHistory(trimmed);
      renderRecentDropdown();
    }

    if (statusEl) statusEl.textContent = 'Searching ANIVAULT...';
    if (resultsGrid) renderSkeletonGrid(resultsGrid, 4);

    try {
      const limit = quickOpenFirst ? 1 : 12;
      const res = await api.searchAnime(trimmed, { limit });
      const list = res?.data || [];

      if (quickOpenFirst && list[0]) {
        closeSearch();
        onSelectAnime?.(list[0].mal_id);
        return;
      }

      if (statusEl) {
        statusEl.textContent =
          list.length > 0
            ? `Found ${list.length} result(s) for "${trimmed}"`
            : `No anime found matching "${trimmed}".`;
      }
      if (viewAllBtn) {
        viewAllBtn.style.display = list.length > 0 ? 'inline-flex' : 'none';
      }
      if (resultsGrid) {
        renderAnimeGrid(resultsGrid, list, 'Try a different title.');
      }
    } catch {
      if (statusEl) statusEl.textContent = 'Search failed due to an API error. Please retry.';
      if (resultsGrid) resultsGrid.innerHTML = '';
    }
  }

  input?.addEventListener('input', (e) => {
    clearTimeout(debounceTimer);
    const val = e.target.value;
    if (!val.trim()) {
      openDropdown();
    } else {
      closeDropdown();
    }
    debounceTimer = setTimeout(() => {
      if (val.trim().length >= 2) {
        void runSearch(val, false, false);
      }
    }, 380);
  });

  input?.addEventListener('keydown', (e) => {
    const historyItems = storage.getSearchHistory();
    const isDropdownOpen = dropdown?.classList.contains('open');

    if (e.key === 'ArrowDown' && isDropdownOpen && historyItems.length > 0) {
      e.preventDefault();
      focusedHistoryIdx = (focusedHistoryIdx + 1) % historyItems.length;
      renderRecentDropdown();
      return;
    }

    if (e.key === 'ArrowUp' && isDropdownOpen && historyItems.length > 0) {
      e.preventDefault();
      focusedHistoryIdx =
        focusedHistoryIdx <= 0 ? historyItems.length - 1 : focusedHistoryIdx - 1;
      renderRecentDropdown();
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      clearTimeout(debounceTimer);
      if (isDropdownOpen && focusedHistoryIdx >= 0 && historyItems[focusedHistoryIdx]) {
        const chosen = historyItems[focusedHistoryIdx];
        input.value = chosen;
        closeDropdown();
        void runSearch(chosen, false, true);
        return;
      }
      closeDropdown();
      void runSearch(input.value, false, true);
    }
  });

  // Discover Page Filters
  const filterForm = document.getElementById('discoverFilterForm');
  const clearFiltersBtn = document.getElementById('clearFiltersBtn');
  const mobileFilterBtn = document.getElementById('mobileFilterToggle');
  const filterPanel = document.getElementById('discoverFilterPanel');

  mobileFilterBtn?.addEventListener('click', () => {
    filterPanel?.classList.toggle('open');
  });

  filterForm?.addEventListener('change', () => {
    void loadDiscoverResults(1);
  });

  filterForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const kw = document.getElementById('filterQuery')?.value?.trim();
    if (kw) storage.addSearchHistory(kw);
    void loadDiscoverResults(1);
  });

  clearFiltersBtn?.addEventListener('click', () => {
    filterForm?.reset();
    void loadDiscoverResults(1);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && overlay?.classList.contains('open')) {
      if (dropdown?.classList.contains('open')) {
        closeDropdown();
      } else {
        closeSearch();
      }
    }
  });
}

export async function ensureGenresLoaded() {
  if (genresLoaded) return;
  const select = document.getElementById('filterGenre');
  if (!select) return;

  try {
    const res = await api.getGenres();
    const list = res?.data || [];
    const options = list
      .slice(0, 45)
      .map((g) => `<option value="${escapeHtml(g.mal_id)}">${escapeHtml(g.name)}</option>`)
      .join('');
    select.innerHTML = `<option value="">All Genres</option>${options}`;
    genresLoaded = true;
  } catch {
    // keep default option
  }
}

export async function loadDiscoverResults(page = 1) {
  await ensureGenresLoaded();

  const grid = document.getElementById('discoverGrid');
  if (!grid) return;

  const q = document.getElementById('filterQuery')?.value?.trim() || '';
  const genres = document.getElementById('filterGenre')?.value || '';
  const type = document.getElementById('filterType')?.value || '';
  const status = document.getElementById('filterStatus')?.value || '';
  const year = document.getElementById('filterYear')?.value?.trim() || '';
  const min_score = document.getElementById('filterScore')?.value || '';
  const order_by = document.getElementById('filterSort')?.value || 'popularity';
  const sort = order_by === 'popularity' || order_by === 'title' ? 'asc' : 'desc';

  renderSkeletonGrid(grid, 12);

  try {
    const res = await api.searchAnime(q, {
      page,
      limit: 18,
      genres,
      type,
      status,
      year,
      min_score,
      order_by,
      sort,
    });
    renderAnimeGrid(grid, res?.data || [], 'No anime match your selected filters.');
    renderDiscoverPager(page, Boolean(res?.pagination?.has_next_page));
  } catch {
    grid.innerHTML = `
      <div class="state-box glass" style="grid-column:1/-1;">
        <p style="margin:0 0 12px;">Unable to load Discover results.</p>
        <button type="button" class="btn btn-primary btn-sm" id="retryDiscoverBtn">Retry</button>
      </div>
    `;
    document.getElementById('retryDiscoverBtn')?.addEventListener('click', () => {
      void loadDiscoverResults(page);
    });
  }
}

function renderDiscoverPager(page, hasNext) {
  const pager = document.getElementById('discoverPager');
  if (!pager) return;
  if (page <= 1 && !hasNext) {
    pager.innerHTML = '';
    return;
  }
  pager.innerHTML = `
    <button type="button" class="btn btn-glass btn-sm" id="discPrevBtn" ${page <= 1 ? 'disabled' : ''}>
      <i class="fa-solid fa-chevron-left"></i> Previous
    </button>
    <span style="font-size:0.84rem;font-weight:600;color:var(--text-secondary);">Page ${page}</span>
    <button type="button" class="btn btn-glass btn-sm" id="discNextBtn" ${!hasNext ? 'disabled' : ''}>
      Next <i class="fa-solid fa-chevron-right"></i>
    </button>
  `;
  document.getElementById('discPrevBtn')?.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    void loadDiscoverResults(Math.max(1, page - 1));
  });
  document.getElementById('discNextBtn')?.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    void loadDiscoverResults(page + 1);
  });
}
