import { storage } from './storage.js';
import { escapeHtml, showToast } from './filters.js';

let activeTab = 'all';
let onOpenAnime = null;
let onBadgeUpdate = null;

export function initLibraryModule({ openAnime, updateBadge }) {
  onOpenAnime = openAnime;
  onBadgeUpdate = updateBadge;

  document.querySelectorAll('#libraryTabs [data-lib-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.getAttribute('data-lib-tab') || 'all';
      renderLibraryView();
    });
  });
}

export function setLibraryFilterTab(tab) {
  activeTab = tab;
}

export function refreshLibraryBadge() {
  const count = Object.keys(storage.getLibrary()).length;
  const badge = document.getElementById('libraryBadgeCount');
  if (badge) {
    badge.textContent = String(count);
    badge.style.display = count > 0 ? 'inline-flex' : 'none';
  }
}

export function renderLibraryView() {
  refreshLibraryBadge();

  document.querySelectorAll('#libraryTabs [data-lib-tab]').forEach((btn) => {
    const isMatch = btn.getAttribute('data-lib-tab') === activeTab;
    btn.classList.toggle('btn-primary', isMatch);
    btn.classList.toggle('btn-glass', !isMatch);
  });

  const grid = document.getElementById('libraryGrid');
  if (!grid) return;

  const entries = Object.values(storage.getLibrary()).sort((a, b) => b.updatedAt - a.updatedAt);
  const filtered = entries.filter((item) => {
    if (activeTab === 'all') return true;
    if (activeTab === 'favorites') return item.isFavorite;
    return item.status === activeTab;
  });

  if (filtered.length === 0) {
    grid.innerHTML = `
      <div class="state-box glass" style="grid-column:1/-1;">
        <p style="margin:0 0 8px;font-weight:600;">No anime in this library category yet.</p>
        <p style="margin:0;font-size:0.86rem;">Bookmark anime from Home, Discover, or any Details page. Saved locally in your browser.</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = '';
  const frag = document.createDocumentFragment();

  filtered.forEach((item) => {
    const card = document.createElement('article');
    card.className = 'anime-card';
    const title = escapeHtml(item.title);
    card.innerHTML = `
      <div class="card-poster-wrap">
        <img class="card-poster" src="${escapeHtml(item.image)}" alt="${title}" loading="lazy">
        <div class="card-gradient"></div>
        <span class="card-format">${escapeHtml(item.type || 'TV')}</span>
        <span class="card-score">${item.score ? `★ ${Number(item.score).toFixed(1)}` : '★ N/A'}</span>
      </div>
      <div class="card-body">
        <h3 class="card-title">${title}</h3>
        <div style="display:flex;gap:6px;margin-top:8px;align-items:center;">
          <select class="filter-control lib-status-select" style="padding:5px 8px;font-size:0.75rem;">
            <option value="watching" ${item.status === 'watching' ? 'selected' : ''}>Watching</option>
            <option value="plan_to_watch" ${item.status === 'plan_to_watch' ? 'selected' : ''}>Plan to Watch</option>
            <option value="completed" ${item.status === 'completed' ? 'selected' : ''}>Completed</option>
            <option value="on_hold" ${item.status === 'on_hold' ? 'selected' : ''}>On Hold</option>
            <option value="dropped" ${item.status === 'dropped' ? 'selected' : ''}>Dropped</option>
          </select>
          <button type="button" class="icon-btn lib-fav-btn" title="Toggle Favorite" style="width:30px;height:30px;flex-shrink:0;color:${
            item.isFavorite ? 'var(--accent-cyan)' : 'var(--text-secondary)'
          };">
            <i class="fa-solid fa-heart"></i>
          </button>
          <button type="button" class="icon-btn lib-del-btn" title="Remove" style="width:30px;height:30px;flex-shrink:0;">
            <i class="fa-solid fa-trash"></i>
          </button>
        </div>
      </div>
    `;

    card.querySelector('.card-poster-wrap')?.addEventListener('click', () => onOpenAnime?.(item.mal_id));
    card.querySelector('.card-title')?.addEventListener('click', () => onOpenAnime?.(item.mal_id));

    card.querySelector('.lib-status-select')?.addEventListener('change', (e) => {
      storage.saveLibraryEntry({ mal_id: item.mal_id }, { status: e.target.value });
      showToast(`Updated "${item.title}"`);
      renderLibraryView();
    });

    card.querySelector('.lib-fav-btn')?.addEventListener('click', () => {
      storage.saveLibraryEntry({ mal_id: item.mal_id }, { isFavorite: !item.isFavorite });
      renderLibraryView();
    });

    card.querySelector('.lib-del-btn')?.addEventListener('click', () => {
      storage.removeLibraryEntry(item.mal_id);
      showToast(`Removed "${item.title}"`);
      onBadgeUpdate?.();
      renderLibraryView();
    });

    frag.appendChild(card);
  });

  grid.appendChild(frag);
}
