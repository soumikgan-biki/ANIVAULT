import { api } from './api.js';
import { storage } from './storage.js';
import {
  escapeHtml,
  formatEpisodeDuration,
  getEnglishSynopsis,
  getEnglishTitle,
  getPosterImage,
  renderSkeletonGrid,
  sanitizeExternalUrl,
  showToast,
} from './filters.js';
import { getOriginalCharacterImageUrl, openCharacterModal } from './character.js';

let onNavigateDetail = null;
let onLibraryChanged = null;

// Hero Carousel configuration & state
const AUTOPLAY_INTERVAL = 4000;
const HERO_TRANSITION_MS = 1500;
let heroSlides = [];
let heroIndex = 0;
let heroTimer = null;
let heroLockTimer = null;
let heroRafId = null;
let heroHovering = false;
let heroTransitionLocked = false;
let heroAbortController = null;

export function initAnimeModule({ navigateToDetail, refreshLibraryBadge }) {
  onNavigateDetail = navigateToDetail;
  onLibraryChanged = refreshLibraryBadge;
  initEpisodeModal();
  initHorizontalCarouselButtons();
}

function initHorizontalCarouselButtons() {
  document.querySelectorAll('[data-carousel-prev]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const track = document.getElementById(btn.getAttribute('data-carousel-prev'));
      track?.scrollBy({ left: -620, behavior: 'smooth' });
    });
  });
  document.querySelectorAll('[data-carousel-next]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const track = document.getElementById(btn.getAttribute('data-carousel-next'));
      track?.scrollBy({ left: 620, behavior: 'smooth' });
    });
  });
}

function initEpisodeModal() {
  const modal = document.getElementById('episodeModal');
  const closeBtn = document.getElementById('closeEpisodeModalBtn');
  closeBtn?.addEventListener('click', closeEpisodeModal);
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) closeEpisodeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal?.classList.contains('open')) {
      closeEpisodeModal();
    }
  });
}

function closeEpisodeModal() {
  const modal = document.getElementById('episodeModal');
  modal?.classList.remove('open');
  modal?.setAttribute('aria-hidden', 'true');
}

function openEpisodeModal(ep, validStreamingLinks) {
  const modal = document.getElementById('episodeModal');
  const body = document.getElementById('episodeModalBody');
  if (!modal || !body) return;

  const epTitle = escapeHtml(ep.title || ep.title_romanji || 'Episode title unavailable');
  const thumb = sanitizeExternalUrl(ep.images?.jpg?.image_url);
  const duration = formatEpisodeDuration(ep.duration);
  const aired = ep.aired
    ? new Date(ep.aired).toLocaleDateString('en-US', { dateStyle: 'medium' })
    : 'Release date unavailable';
  const statusLabel = ep.filler ? 'Filler' : ep.recap ? 'Recap' : ep.aired ? 'Aired' : 'Upcoming';
  const synopsis = getEnglishSynopsis(ep.synopsis);

  body.innerHTML = `
    ${thumb
      ? `<img src="${escapeHtml(thumb)}" alt="Episode ${escapeHtml(
        ep.mal_id
      )}" style="width:100%;max-height:240px;object-fit:cover;border-radius:var(--radius-md);margin-bottom:16px;">`
      : ''
    }
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:6px;">
      <span style="color:var(--accent-cyan);font-weight:700;font-size:0.86rem;">Episode ${escapeHtml(
      ep.mal_id
    )}</span>
      <span class="stat-chip" style="padding:3px 10px;font-size:0.74rem;">${escapeHtml(statusLabel)}</span>
    </div>
    <h2 style="margin:0 0 8px;font-size:1.35rem;">${epTitle}</h2>
    <div style="display:flex;flex-wrap:wrap;gap:12px;font-size:0.82rem;color:var(--text-secondary);margin-bottom:14px;">
      <span>Aired: ${escapeHtml(aired)}</span>
      ${duration ? `<span>• Duration: ${escapeHtml(duration)}</span>` : ''}
      ${ep.score ? `<span>• Rating: ★ ${Number(ep.score).toFixed(2)}</span>` : ''}
    </div>
    <p style="font-size:0.9rem;color:var(--text-secondary);line-height:1.65;max-height:210px;overflow-y:auto;margin:0 0 18px;">
      ${escapeHtml(synopsis)}
    </p>
    <div style="border-top:1px solid var(--border-subtle);padding-top:14px;">
      <div style="font-size:0.78rem;text-transform:uppercase;letter-spacing:0.06em;color:var(--text-muted);margin-bottom:10px;">
        Official Streaming Availability
      </div>
      ${validStreamingLinks.length > 0
      ? `<div style="display:flex;flex-wrap:wrap;gap:8px;">
              ${validStreamingLinks
        .map(
          (s) => `
                  <a href="${escapeHtml(s.url)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm">
                    <i class="fa-solid fa-arrow-up-right-from-square"></i> Watch on ${escapeHtml(s.name)}
                  </a>`
        )
        .join('')}
            </div>`
      : `<p style="margin:0;font-size:0.86rem;color:var(--text-secondary);">No official streaming link is currently available.</p>`
    }
    </div>
  `;

  modal.classList.add('open');
  modal.setAttribute('aria-hidden', 'false');
}

export function createAnimeCardElement(anime) {
  const card = document.createElement('article');
  card.className = 'anime-card';
  card.tabIndex = 0;
  const engTitle = getEnglishTitle(anime);
  card.setAttribute('role', 'button');
  card.setAttribute('aria-label', engTitle);

  const savedEntry = storage.getLibraryEntry(anime.mal_id);
  const title = escapeHtml(engTitle);
  const scoreText = anime.score ? `★ ${Number(anime.score).toFixed(1)}` : '★ N/A';
  const formatText = escapeHtml(anime.type || 'TV');
  const yearText = anime.year || (anime.aired?.from ? new Date(anime.aired.from).getFullYear() : 'TBA');
  const epText = anime.episodes ? `${anime.episodes} eps` : 'Ongoing';
  const poster = getPosterImage(anime);

  card.innerHTML = `
    <div class="card-poster-wrap">
      <img class="card-poster" src="${escapeHtml(poster)}" alt="${title}" loading="lazy">
      <div class="card-gradient"></div>
      <span class="card-format">${formatText}</span>
      <span class="card-score">${scoreText}</span>
      <button type="button" class="card-quick-save ${savedEntry ? 'saved' : ''}" title="${savedEntry ? 'Saved in Library' : 'Add to Watchlist'
    }" aria-label="Save ${title} to watchlist">
        <i class="fa-solid ${savedEntry ? 'fa-bookmark' : 'fa-plus'}"></i>
      </button>
    </div>
    <div class="card-body">
      <h3 class="card-title">${title}</h3>
      <div class="card-sub">
        <span>${escapeHtml(yearText)}</span>
        <span>${escapeHtml(epText)}</span>
      </div>
    </div>
  `;

  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!prefersReduced) {
    card.addEventListener('mousemove', (e) => {
      const rect = card.getBoundingClientRect();
      const x = (e.clientX - rect.left) / rect.width - 0.5;
      const y = (e.clientY - rect.top) / rect.height - 0.5;
      card.style.transform = `perspective(800px) rotateX(${(-y * 5).toFixed(2)}deg) rotateY(${(
        x * 5
      ).toFixed(2)}deg) translateY(-6px)`;
    });
    card.addEventListener('mouseleave', () => {
      card.style.transform = '';
    });
  }

  const quickBtn = card.querySelector('.card-quick-save');
  quickBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const exists = storage.getLibraryEntry(anime.mal_id);
    if (exists) {
      storage.removeLibraryEntry(anime.mal_id);
      quickBtn.classList.remove('saved');
      quickBtn.innerHTML = '<i class="fa-solid fa-plus"></i>';
      showToast(`Removed "${engTitle}" from Library`);
    } else {
      storage.saveLibraryEntry(anime, { status: 'plan_to_watch', title: engTitle });
      quickBtn.classList.add('saved');
      quickBtn.innerHTML = '<i class="fa-solid fa-bookmark"></i>';
      showToast(`Added "${engTitle}" to Plan to Watch`);
    }
    onLibraryChanged?.();
  });

  const openDetail = () => onNavigateDetail?.(anime.mal_id);
  card.addEventListener('click', openDetail);
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openDetail();
    }
  });

  return card;
}

export function renderAnimeGrid(container, list, emptyMsg = 'No anime found.') {
  container.innerHTML = '';
  if (!Array.isArray(list) || list.length === 0) {
    container.innerHTML = `<div class="state-box glass" style="grid-column:1/-1;">${escapeHtml(emptyMsg)}</div>`;
    return;
  }
  const frag = document.createDocumentFragment();
  list.forEach((anime) => frag.appendChild(createAnimeCardElement(anime)));
  container.appendChild(frag);
}

/* ============================================================
   CINEMATIC HERO CAROUSEL (Auto-Sliding, Infinite Circular, Hover/Tab Pause, Swipe)
   ============================================================ */
const preloadedHeroImages = new Map();

function preloadHeroImage(index) {
  const slide = heroSlides[index];
  if (!slide?.poster || preloadedHeroImages.has(slide.poster)) return;
  const img = new Image();
  img.src = slide.poster;
  preloadedHeroImages.set(slide.poster, img);
}

function cancelPendingHeroRaf() {
  if (heroRafId !== null) {
    cancelAnimationFrame(heroRafId);
    heroRafId = null;
  }
}

function setHeroSlide(nextIndex, direction = 'next') {
  if (heroSlides.length === 0) return;
  const targetIndex = ((nextIndex % heroSlides.length) + heroSlides.length) % heroSlides.length;
  if (targetIndex === heroIndex && document.querySelector('#heroSlidesLayer .hero-slide.active')) {
    return;
  }

  cancelPendingHeroRaf();

  const prevIndex = heroIndex;
  heroIndex = targetIndex;

  const slideEls = document.querySelectorAll('#heroSlidesLayer .hero-slide');
  const dotEls = document.querySelectorAll('#heroDots .hero-dot');
  const enterClass = direction === 'prev' ? 'enter-from-left' : 'enter-from-right';
  const exitClass = direction === 'prev' ? 'exit-right' : 'exit-left';

  let incomingEl = null;

  slideEls.forEach((el, idx) => {
    el.classList.remove('active', 'exit-left', 'exit-right', 'enter-from-left', 'enter-from-right');
    if (idx === heroIndex) {
      el.classList.add(enterClass);
      el.setAttribute('aria-hidden', 'false');
      incomingEl = el;
    } else if (idx === prevIndex) {
      el.classList.add(exitClass);
      el.setAttribute('aria-hidden', 'true');
    } else {
      el.setAttribute('aria-hidden', 'true');
    }
  });

  if (incomingEl) {
    const activate = () => {
      heroRafId = requestAnimationFrame(() => {
        heroRafId = null;
        incomingEl.classList.remove('enter-from-left', 'enter-from-right');
        incomingEl.classList.add('active');
      });
    };
    if (typeof requestAnimationFrame === 'function') {
      heroRafId = requestAnimationFrame(activate);
    } else {
      incomingEl.classList.remove('enter-from-left', 'enter-from-right');
      incomingEl.classList.add('active');
    }
  }

  dotEls.forEach((dot, idx) => {
    dot.classList.toggle('active', idx === heroIndex);
    dot.setAttribute('aria-selected', idx === heroIndex ? 'true' : 'false');
  });

  const activeSlide = heroSlides[heroIndex];
  const ambient = document.getElementById('ambientArtwork');
  if (ambient && activeSlide?.poster) {
    ambient.style.backgroundImage = `url("${activeSlide.poster}")`;
  }

  preloadHeroImage((heroIndex + 1) % heroSlides.length);
  preloadHeroImage((heroIndex - 1 + heroSlides.length) % heroSlides.length);
}

function triggerHeroSlide(nextIndex, direction = 'next') {
  if (heroTransitionLocked || heroSlides.length <= 1) return false;
  heroTransitionLocked = true;
  if (heroLockTimer !== null) {
    clearTimeout(heroLockTimer);
  }
  setHeroSlide(nextIndex, direction);
  heroLockTimer = setTimeout(() => {
    heroTransitionLocked = false;
    heroLockTimer = null;
  }, HERO_TRANSITION_MS - 50);
  return true;
}

function startHeroAutoSlide() {
  stopHeroAutoSlide();
  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (prefersReduced || heroSlides.length <= 1 || heroHovering || document.hidden) {
    return;
  }
  heroTimer = setInterval(() => {
    const homeView = document.getElementById('homeView');
    if (homeView && !homeView.classList.contains('active')) return;
    if (!heroTransitionLocked) {
      setHeroSlide(heroIndex + 1, 'next');
    }
  }, AUTOPLAY_INTERVAL);
}

function stopHeroAutoSlide() {
  if (heroTimer !== null) {
    clearInterval(heroTimer);
    heroTimer = null;
  }
}

function renderHeroCarousel(animeList) {
  const carousel = document.getElementById('heroCarousel');
  const slidesLayer = document.getElementById('heroSlidesLayer');
  const dotsContainer = document.getElementById('heroDots');
  if (!carousel || !slidesLayer || !dotsContainer || !Array.isArray(animeList) || animeList.length === 0) {
    return;
  }

  // Clean up any prior timers, rAF frames, and event listeners
  stopHeroAutoSlide();
  cancelPendingHeroRaf();
  if (heroLockTimer !== null) {
    clearTimeout(heroLockTimer);
    heroLockTimer = null;
  }
  if (heroAbortController) {
    heroAbortController.abort();
  }
  heroAbortController = new AbortController();
  const { signal } = heroAbortController;

  heroIndex = 0;
  heroTransitionLocked = false;
  heroSlides = animeList.slice(0, 6).map((anime) => ({
    mal_id: anime.mal_id,
    title: getEnglishTitle(anime),
    synopsis: getEnglishSynopsis(anime.synopsis),
    poster: getPosterImage(anime),
    score: anime.score ? Number(anime.score).toFixed(1) : null,
    episodes: anime.episodes || null,
    year: anime.year || (anime.aired?.from ? new Date(anime.aired.from).getFullYear() : null),
    type: anime.type || null,
    genres: (anime.genres || []).slice(0, 3).map((g) => g.name),
  }));

  slidesLayer.innerHTML = heroSlides
    .map((s, idx) => {
      const genreHtml = s.genres
        .map((g) => `<span class="genre-pill">${escapeHtml(g)}</span>`)
        .join('');
      return `
        <article class="hero-slide ${idx === 0 ? 'active' : ''}" aria-hidden="${idx === 0 ? 'false' : 'true'}">
          <img class="hero-bg-img" src="${escapeHtml(s.poster)}" alt="${escapeHtml(s.title)}" loading="eager" decoding="async" onerror="this.style.opacity='0.25'">
          <div class="hero-overlay"></div>
          <div class="hero-content">
            <div class="hero-eyebrow"><i class="fa-solid fa-bolt"></i> Featured Spotlight</div>
            <h1 class="hero-title">${escapeHtml(s.title)}</h1>
            <div class="hero-meta">
              ${s.score ? `<span class="hero-score">★ ${escapeHtml(s.score)}</span>` : ''}
              ${s.type ? `<span>• ${escapeHtml(s.type)}</span>` : ''}
              ${s.episodes ? `<span>• ${escapeHtml(s.episodes)} Episodes</span>` : ''}
              ${s.year ? `<span>• ${escapeHtml(s.year)}</span>` : ''}
            </div>
            <div class="hero-genres">${genreHtml}</div>
            <p class="hero-synopsis">${escapeHtml(s.synopsis)}</p>
            <div class="hero-actions">
              <button type="button" class="btn btn-primary hero-watch-btn" data-id="${s.mal_id}">
                <i class="fa-solid fa-play"></i> Watch Now
              </button>
              <button type="button" class="btn btn-glass hero-details-btn" data-id="${s.mal_id}">
                <i class="fa-solid fa-circle-info"></i> Details
              </button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  dotsContainer.innerHTML = heroSlides
    .map(
      (_, idx) => `
      <button type="button" class="hero-dot ${idx === 0 ? 'active' : ''}" data-slide="${idx}" aria-label="Go to slide ${idx + 1
        }" aria-selected="${idx === 0 ? 'true' : 'false'}"></button>`
    )
    .join('');

  slidesLayer.querySelectorAll('.hero-watch-btn').forEach((btn) => {
    btn.addEventListener(
      'click',
      () => {
        const id = Number(btn.getAttribute('data-id'));
        onNavigateDetail?.(id, 'watch');
      },
      { signal }
    );
  });

  slidesLayer.querySelectorAll('.hero-details-btn').forEach((btn) => {
    btn.addEventListener(
      'click',
      () => {
        const id = Number(btn.getAttribute('data-id'));
        onNavigateDetail?.(id);
      },
      { signal }
    );
  });

  dotsContainer.querySelectorAll('.hero-dot').forEach((dot) => {
    dot.addEventListener(
      'click',
      () => {
        const idx = Number(dot.getAttribute('data-slide'));
        const dir = idx < heroIndex ? 'prev' : 'next';
        triggerHeroSlide(idx, dir);
        startHeroAutoSlide();
      },
      { signal }
    );
  });

  document.getElementById('heroPrevBtn')?.addEventListener(
    'click',
    () => {
      triggerHeroSlide(heroIndex - 1, 'prev');
      startHeroAutoSlide();
    },
    { signal }
  );

  document.getElementById('heroNextBtn')?.addEventListener(
    'click',
    () => {
      triggerHeroSlide(heroIndex + 1, 'next');
      startHeroAutoSlide();
    },
    { signal }
  );

  carousel.addEventListener(
    'pointerenter',
    (e) => {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      heroHovering = true;
      stopHeroAutoSlide();
    },
    { signal }
  );

  carousel.addEventListener(
    'pointerleave',
    (e) => {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      heroHovering = false;
      startHeroAutoSlide();
    },
    { signal }
  );

  // Mobile touch swipe gestures
  let touchStartX = 0;
  carousel.addEventListener(
    'touchstart',
    (e) => {
      touchStartX = e.changedTouches[0]?.clientX || 0;
    },
    { passive: true, signal }
  );
  carousel.addEventListener(
    'touchend',
    (e) => {
      const diff = (e.changedTouches[0]?.clientX || 0) - touchStartX;
      if (Math.abs(diff) > 45) {
        if (diff < 0) {
          triggerHeroSlide(heroIndex + 1, 'next');
        } else {
          triggerHeroSlide(heroIndex - 1, 'prev');
        }
        startHeroAutoSlide();
      }
    },
    { passive: true, signal }
  );

  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) {
        stopHeroAutoSlide();
      } else {
        startHeroAutoSlide();
      }
    },
    { signal }
  );

  const firstSlide = heroSlides[0];
  const ambient = document.getElementById('ambientArtwork');
  if (ambient && firstSlide?.poster) {
    ambient.style.backgroundImage = `url("${firstSlide.poster}")`;
  }
  heroSlides.forEach((_, idx) => preloadHeroImage(idx));
  startHeroAutoSlide();
}

async function loadCarouselSection(trackId, fetcher) {
  const track = document.getElementById(trackId);
  if (!track) return null;
  renderSkeletonGrid(track, 6);
  try {
    const res = await fetcher();
    const list = res?.data || [];
    if (res?._staleFallback) {
      showToast('Showing previously loaded results.');
    }
    renderAnimeGrid(track, list);
    return list;
  } catch (err) {
    track.innerHTML = `
      <div class="state-box glass" style="width:100%;">
        <p style="margin:0 0 12px;">${escapeHtml(err.message || 'Unable to load anime right now. Please try again.')}</p>
        <button type="button" class="btn btn-glass btn-sm retry-section-btn">
          <i class="fa-solid fa-rotate-right"></i> Retry
        </button>
      </div>
    `;
    track.querySelector('.retry-section-btn')?.addEventListener('click', () => {
      void loadCarouselSection(trackId, fetcher);
    });
    return null;
  }
}

export async function loadHomeSections() {
  const [trending, topRated] = await Promise.all([
    loadCarouselSection('trendingTrack', () => api.getTrendingAnime(12)),
    loadCarouselSection('topRatedTrack', () => api.getTopRatedAnime(12)),
  ]);

  // Combine unique featured slides with valid artwork
  const combined = [...(trending || []), ...(topRated || [])];
  const seen = new Set();
  const heroPool = combined.filter((item) => {
    if (!item || seen.has(item.mal_id)) return false;
    seen.add(item.mal_id);
    return Boolean(item.images?.jpg?.large_image_url || item.images?.jpg?.image_url);
  });

  if (heroPool.length > 0) {
    renderHeroCarousel(heroPool);
  }

  void loadCarouselSection('popularTrack', () => api.getPopularAnime(12));
  void loadCarouselSection('seasonalTrack', () => api.getSeasonalNow(12));
}

/* ============================================================
   SCHEDULE, TOP ANIME, MOVIES, AND ARTICLES VIEWS
   ============================================================ */
export async function loadScheduleView(day = '') {
  const grid = document.getElementById('scheduleGrid');
  if (!grid) return;

  document.querySelectorAll('#scheduleDayTabs [data-day]').forEach((btn) => {
    const match = (btn.getAttribute('data-day') || '') === day;
    btn.classList.toggle('btn-primary', match);
    btn.classList.toggle('btn-glass', !match);
  });

  renderSkeletonGrid(grid, 10);
  try {
    const res = await api.getSchedule(day);
    renderAnimeGrid(grid, res?.data || [], 'No scheduled broadcasts found for this day.');
  } catch (err) {
    grid.innerHTML = `<div class="state-box glass" style="grid-column:1/-1;">${escapeHtml(
      err.message || 'Unable to load schedule.'
    )}</div>`;
  }
}

export async function loadTopAnimeView(page = 1) {
  const grid = document.getElementById('topAnimeGrid');
  const pager = document.getElementById('topAnimePager');
  if (!grid) return;
  renderSkeletonGrid(grid, 12);
  try {
    const res = await api.getTopRatedAnime(18, page);
    renderAnimeGrid(grid, res?.data || []);
    if (pager) {
      const hasNext = Boolean(res?.pagination?.has_next_page);
      pager.innerHTML = `
        <button type="button" class="btn btn-glass btn-sm" id="topPrevBtn" ${page <= 1 ? 'disabled' : ''}>
          <i class="fa-solid fa-chevron-left"></i> Previous
        </button>
        <span style="font-size:0.84rem;font-weight:600;color:var(--text-secondary);">Page ${page}</span>
        <button type="button" class="btn btn-glass btn-sm" id="topNextBtn" ${!hasNext ? 'disabled' : ''}>
          Next <i class="fa-solid fa-chevron-right"></i>
        </button>
      `;
      document.getElementById('topPrevBtn')?.addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        void loadTopAnimeView(Math.max(1, page - 1));
      });
      document.getElementById('topNextBtn')?.addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        void loadTopAnimeView(page + 1);
      });
    }
  } catch (err) {
    grid.innerHTML = `<div class="state-box glass" style="grid-column:1/-1;">${escapeHtml(
      err.message || 'Unable to load Top Anime.'
    )}</div>`;
  }
}

export async function loadMoviesView(page = 1) {
  const grid = document.getElementById('moviesGrid');
  const pager = document.getElementById('moviesPager');
  if (!grid) return;
  renderSkeletonGrid(grid, 12);
  try {
    const res = await api.getMovies(18, page);
    renderAnimeGrid(grid, res?.data || []);
    if (pager) {
      const hasNext = Boolean(res?.pagination?.has_next_page);
      pager.innerHTML = `
        <button type="button" class="btn btn-glass btn-sm" id="movPrevBtn" ${page <= 1 ? 'disabled' : ''}>
          <i class="fa-solid fa-chevron-left"></i> Previous
        </button>
        <span style="font-size:0.84rem;font-weight:600;color:var(--text-secondary);">Page ${page}</span>
        <button type="button" class="btn btn-glass btn-sm" id="movNextBtn" ${!hasNext ? 'disabled' : ''}>
          Next <i class="fa-solid fa-chevron-right"></i>
        </button>
      `;
      document.getElementById('movPrevBtn')?.addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        void loadMoviesView(Math.max(1, page - 1));
      });
      document.getElementById('movNextBtn')?.addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        void loadMoviesView(page + 1);
      });
    }
  } catch (err) {
    grid.innerHTML = `<div class="state-box glass" style="grid-column:1/-1;">${escapeHtml(
      err.message || 'Unable to load Anime Movies.'
    )}</div>`;
  }
}

export async function loadArticlesView() {
  const grid = document.getElementById('articlesGrid');
  if (!grid) return;
  grid.innerHTML = Array.from({ length: 6 })
    .map(() => '<div class="skeleton" style="height:290px;border-radius:var(--radius-md);"></div>')
    .join('');

  try {
    const topRes = await api.getTrendingAnime(4);
    const seedIds = (topRes?.data || []).slice(0, 3).map((a) => a.mal_id);
    const newsBatches = await Promise.all(
      seedIds.map((id) => api.getAnimeNews(id).catch(() => ({ data: [] })))
    );

    const seen = new Set();
    const articles = newsBatches
      .flatMap((b) => b?.data || [])
      .filter((item) => {
        if (!item || !item.mal_id || seen.has(item.mal_id)) return false;
        seen.add(item.mal_id);
        return Boolean(item.title && sanitizeExternalUrl(item.url));
      })
      .slice(0, 12);

    if (articles.length === 0) {
      grid.innerHTML = `<div class="state-box glass" style="grid-column:1/-1;">No recent anime news articles are currently available.</div>`;
      return;
    }

    grid.innerHTML = articles
      .map((art) => {
        const safeUrl = sanitizeExternalUrl(art.url);
        const img = sanitizeExternalUrl(art.images?.jpg?.image_url);
        const dateStr = art.date
          ? new Date(art.date).toLocaleDateString('en-US', { dateStyle: 'medium' })
          : 'Recent';
        return `
          <article class="article-card glass">
            ${img
            ? `<img class="article-thumb" src="${escapeHtml(img)}" alt="${escapeHtml(art.title)}" loading="lazy">`
            : `<div class="article-thumb" style="display:flex;align-items:center;justify-content:center;color:var(--text-muted);">ANIVAULT News</div>`
          }
            <div style="padding:16px;display:flex;flex-direction:column;gap:8px;flex:1;">
              <div style="font-size:0.74rem;color:var(--accent-cyan);font-weight:600;">
                ${escapeHtml(dateStr)}${art.author_username ? ` • By ${escapeHtml(art.author_username)}` : ''}
              </div>
              <h3 style="margin:0;font-size:1rem;line-height:1.35;">${escapeHtml(art.title)}</h3>
              <p style="margin:0;font-size:0.84rem;color:var(--text-secondary);line-height:1.5;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;">
                ${escapeHtml(art.excerpt || 'Read full coverage on the official source.')}
              </p>
              <div style="margin-top:auto;padding-top:8px;">
                <a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-glass btn-sm">
                  Read Article <i class="fa-solid fa-arrow-up-right-from-square"></i>
                </a>
              </div>
            </div>
          </article>
        `;
      })
      .join('');
  } catch (err) {
    grid.innerHTML = `<div class="state-box glass" style="grid-column:1/-1;">${escapeHtml(
      err.message || 'Unable to load articles.'
    )}</div>`;
  }
}

/* ============================================================
   EPISODES & ANIME DETAILS PAGE
   ============================================================ */
async function loadEpisodesIntoSection(animeId, page, validStreamingLinks) {
  const host = document.getElementById('detailEpisodesHost');
  if (!host) return;

  host.innerHTML = `
    <div class="episode-grid">
      ${Array.from({ length: 6 })
      .map(() => '<div class="skeleton" style="height:220px;border-radius:var(--radius-md);"></div>')
      .join('')}
    </div>
  `;

  try {
    const epRes = await api.getAnimeEpisodes(animeId, page);
    const episodes = Array.isArray(epRes?.data) ? epRes.data : [];
    const pagination = epRes?.pagination || { last_visible_page: 1, has_next_page: false };

    if (episodes.length === 0) {
      host.innerHTML = `<div class="state-box glass">Episode data is currently unavailable for this title.</div>`;
      return;
    }

    const grid = document.createElement('div');
    grid.className = 'episode-grid';

    episodes.forEach((ep) => {
      const card = document.createElement('article');
      card.className = 'episode-card glass';
      card.tabIndex = 0;
      card.setAttribute('role', 'button');

      const thumb = sanitizeExternalUrl(ep.images?.jpg?.image_url);
      const duration = formatEpisodeDuration(ep.duration);
      const epTitle = escapeHtml(ep.title || ep.title_romanji || 'Episode title unavailable');
      const aired = ep.aired
        ? new Date(ep.aired).toLocaleDateString('en-US', { dateStyle: 'medium' })
        : 'Release date unavailable';
      const statusText = ep.filler ? 'Filler' : ep.recap ? 'Recap' : ep.aired ? 'Aired' : 'Upcoming';

      card.innerHTML = `
        <div class="episode-thumb-wrap">
          ${thumb
          ? `<img class="episode-thumb" src="${escapeHtml(thumb)}" alt="Episode ${escapeHtml(ep.mal_id)}" loading="lazy">`
          : `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;color:var(--text-muted);font-weight:700;">EPISODE ${escapeHtml(
            ep.mal_id
          )}</div>`
        }
          <span class="episode-badge">EP ${escapeHtml(ep.mal_id)} • ${escapeHtml(statusText)}</span>
          ${duration ? `<span class="episode-duration">${escapeHtml(duration)}</span>` : ''}
        </div>
        <div class="episode-body">
          <div style="font-weight:600;font-size:0.94rem;line-height:1.35;">${epTitle}</div>
          <div style="font-size:0.76rem;color:var(--text-muted);margin-top:auto;">${escapeHtml(aired)}</div>
        </div>
      `;

      const openEp = () => openEpisodeModal(ep, validStreamingLinks);
      card.addEventListener('click', openEp);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openEp();
        }
      });

      grid.appendChild(card);
    });

    host.innerHTML = '';
    host.appendChild(grid);

    if (page > 1 || pagination.has_next_page) {
      const pager = document.createElement('div');
      pager.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:12px;margin-top:20px;';
      pager.innerHTML = `
        <button type="button" class="btn btn-glass btn-sm" id="epPrevBtn" ${page <= 1 ? 'disabled' : ''}>
          <i class="fa-solid fa-chevron-left"></i> Previous
        </button>
        <span style="font-size:0.84rem;font-weight:600;color:var(--text-secondary);">
          Page ${page}${pagination.last_visible_page ? ` of ${pagination.last_visible_page}` : ''}
        </span>
        <button type="button" class="btn btn-glass btn-sm" id="epNextBtn" ${!pagination.has_next_page ? 'disabled' : ''
        }>
          Next <i class="fa-solid fa-chevron-right"></i>
        </button>
      `;
      host.appendChild(pager);

      pager.querySelector('#epPrevBtn')?.addEventListener('click', () => {
        void loadEpisodesIntoSection(animeId, Math.max(1, page - 1), validStreamingLinks);
      });
      pager.querySelector('#epNextBtn')?.addEventListener('click', () => {
        void loadEpisodesIntoSection(animeId, page + 1, validStreamingLinks);
      });
    }
  } catch (err) {
    host.innerHTML = `
      <div class="state-box glass">
        <p style="margin:0 0 12px;">${escapeHtml(err.message || 'Unable to load episodes right now.')}</p>
        <button type="button" class="btn btn-primary btn-sm" id="retryEpisodesBtn">
          <i class="fa-solid fa-rotate-right"></i> Retry Episodes
        </button>
      </div>
    `;
    document.getElementById('retryEpisodesBtn')?.addEventListener('click', () => {
      void loadEpisodesIntoSection(animeId, page, validStreamingLinks);
    });
  }
}

export async function showAnimeDetailsView(id, focusSection = null) {
  const container = document.getElementById('detailContainer');
  if (!container) return;

  container.innerHTML = `
    <div class="detail-hero glass" style="padding:34px;">
      <div class="skeleton" style="height:320px;"></div>
    </div>
  `;

  try {
    const [detailRes, charRes, streamRes, recRes] = await Promise.all([
      api.getAnimeDetails(id),
      api.getAnimeCharacters(id).catch(() => ({ data: [] })),
      api.getAnimeStreaming(id).catch(() => ({ data: [] })),
      api.getAnimeRecommendations(id).catch(() => ({ data: [] })),
    ]);

    const anime = detailRes?.data;
    if (!anime) {
      throw new Error('Anime details not found.');
    }

    const engTitle = getEnglishTitle(anime);
    storage.addHistory({ ...anime, title: engTitle });

    const poster = getPosterImage(anime);
    const ambient = document.getElementById('ambientArtwork');
    if (ambient) ambient.style.backgroundImage = `url("${poster}")`;

    const libEntry = storage.getLibraryEntry(anime.mal_id);
    const currentStatus = libEntry?.status || '';
    const isFav = Boolean(libEntry?.isFavorite);

    const title = escapeHtml(engTitle);
    const synopsis = escapeHtml(getEnglishSynopsis(anime.synopsis));
    const genres = (anime.genres || [])
      .map((g) => `<span class="genre-pill">${escapeHtml(g.name)}</span>`)
      .join('');

    const studios = anime.studios?.length
      ? anime.studios.map((s) => escapeHtml(s.name)).join(', ')
      : 'Unavailable';
    const producers = anime.producers?.length
      ? anime.producers.map((p) => escapeHtml(p.name)).join(', ')
      : 'Unavailable';

    const rawStreams = Array.isArray(streamRes?.data) ? streamRes.data : [];
    const validStreamingLinks = rawStreams
      .map((s) => ({ name: s?.name || 'Official Platform', url: sanitizeExternalUrl(s?.url) }))
      .filter((s) => Boolean(s.url));

    const characters = Array.isArray(charRes?.data) ? charRes.data : [];
    const recommendations = Array.isArray(recRes?.data) ? recRes.data.slice(0, 12) : [];

    container.innerHTML = `
      <div style="margin-top:24px;">
        <button type="button" class="btn btn-glass btn-sm" id="detailBackBtn">
          <i class="fa-solid fa-arrow-left"></i> Back
        </button>
      </div>

      <section class="detail-hero glass">
        <img class="detail-backdrop" src="${escapeHtml(poster)}" alt="">
        <div class="detail-hero-inner">
          <img class="detail-poster" src="${escapeHtml(poster)}" alt="${title}">
          <div>
            <h1 class="detail-title">${title}</h1>

            <div class="detail-stats">
              <span class="stat-chip" style="color:var(--accent-amber);">★ ${anime.score ? Number(anime.score).toFixed(2) : 'N/A'
      }</span>
              <span class="stat-chip">${escapeHtml(anime.type || 'Unknown')}</span>
              <span class="stat-chip">${anime.episodes ? `${anime.episodes} Episodes` : 'Episodes N/A'}</span>
              <span class="stat-chip">${escapeHtml(anime.status || 'Status N/A')}</span>
              ${anime.rank ? `<span class="stat-chip">Rank #${anime.rank}</span>` : ''}
            </div>

            <div class="hero-genres">${genres}</div>
            <p style="color:var(--text-secondary);line-height:1.7;margin:0;">${synopsis}</p>

            <div class="detail-actions">
              <select id="detailStatusSelect" class="filter-control" style="width:auto;min-width:170px;" aria-label="Watchlist Status">
                <option value="">+ Add to Watchlist</option>
                <option value="watching" ${currentStatus === 'watching' ? 'selected' : ''}>Watching</option>
                <option value="plan_to_watch" ${currentStatus === 'plan_to_watch' ? 'selected' : ''}>Plan to Watch</option>
                <option value="completed" ${currentStatus === 'completed' ? 'selected' : ''}>Completed</option>
                <option value="on_hold" ${currentStatus === 'on_hold' ? 'selected' : ''}>On Hold</option>
                <option value="dropped" ${currentStatus === 'dropped' ? 'selected' : ''}>Dropped</option>
              </select>

              <button type="button" class="btn ${isFav ? 'btn-primary' : 'btn-glass'}" id="detailFavBtn">
                <i class="fa-solid fa-heart"></i> ${isFav ? 'Favorited' : 'Favorite'}
              </button>

              <button type="button" class="btn btn-glass" id="detailShareBtn">
                <i class="fa-solid fa-share-nodes"></i> Share
              </button>

              <a href="#detailEpisodesSection" class="btn btn-glass">
                <i class="fa-solid fa-list-ol"></i> Episodes
              </a>
            </div>
          </div>
        </div>
      </section>

      <section class="info-grid glass">
        <div>
          <div class="info-item-label">Aired</div>
          <div class="info-item-val">${escapeHtml(anime.aired?.string || 'Unavailable')}</div>
        </div>
        <div>
          <div class="info-item-label">Duration</div>
          <div class="info-item-val">${escapeHtml(anime.duration || 'Unavailable')}</div>
        </div>
        <div>
          <div class="info-item-label">Age Rating</div>
          <div class="info-item-val">${escapeHtml(anime.rating || 'Unavailable')}</div>
        </div>
        <div>
          <div class="info-item-label">Source</div>
          <div class="info-item-val">${escapeHtml(anime.source || 'Unavailable')}</div>
        </div>
        <div>
          <div class="info-item-label">Studios</div>
          <div class="info-item-val">${studios}</div>
        </div>
        <div>
          <div class="info-item-label">Producers</div>
          <div class="info-item-val">${producers}</div>
        </div>
        <div>
          <div class="info-item-label">Languages &amp; Tracks</div>
          <div class="info-item-val">English metadata; check streaming provider for audio/subtitles</div>
        </div>
      </section>

      <!-- Official Platforms -->
      <section class="section-block" id="detailPlatformsSection">
        <div class="section-header">
          <h2 class="section-heading"><span class="section-accent-bar"></span> Official Platforms</h2>
        </div>
        <div class="glass" style="padding:20px;border-radius:var(--radius-md);">
          ${validStreamingLinks.length > 0
        ? `<p style="margin:0 0 12px;color:var(--text-secondary);font-size:0.88rem;">
                   Verified official streaming platforms:
                 </p>
                 <div style="display:flex;flex-wrap:wrap;gap:10px;">
                   ${validStreamingLinks
          .map(
            (s) => `
                       <a href="${escapeHtml(s.url)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm">
                         <i class="fa-solid fa-arrow-up-right-from-square"></i> Watch on ${escapeHtml(s.name)}
                       </a>`
          )
          .join('')}
                 </div>`
        : `<p style="margin:0;color:var(--text-secondary);font-size:0.9rem;">
                   No official streaming link is currently available.
                 </p>`
      }
        </div>
      </section>

      <!-- Episodes -->
      <section class="section-block" id="detailEpisodesSection">
        <div class="section-header">
          <h2 class="section-heading"><span class="section-accent-bar"></span> Episodes</h2>
        </div>
        <div id="detailEpisodesHost"></div>
      </section>

      <!-- Characters -->
      <section class="section-block">
        <div class="section-header">
          <h2 class="section-heading"><span class="section-accent-bar"></span> Characters (${characters.length})</h2>
        </div>
        <div class="char-grid" id="detailCharGrid"></div>
      </section>

      ${recommendations.length > 0
        ? `<section class="section-block">
              <div class="section-header">
                <h2 class="section-heading"><span class="section-accent-bar"></span> Related Recommendations</h2>
              </div>
              <div class="anime-grid" id="detailRecGrid"></div>
            </section>`
        : ''
      }
    `;

    void loadEpisodesIntoSection(anime.mal_id, 1, validStreamingLinks);

    if (focusSection === 'watch') {
      setTimeout(() => {
        document.getElementById('detailPlatformsSection')?.scrollIntoView({ behavior: 'smooth' });
      }, 150);
    }

    document.getElementById('detailBackBtn')?.addEventListener('click', () => {
      window.history.back();
    });

    document.getElementById('detailStatusSelect')?.addEventListener('change', (e) => {
      const val = e.target.value;
      if (!val) {
        storage.removeLibraryEntry(anime.mal_id);
        showToast('Removed from Watchlist');
      } else {
        storage.saveLibraryEntry(anime, { status: val, title: engTitle });
        showToast(`Saved as "${val.replace(/_/g, ' ')}"`);
      }
      onLibraryChanged?.();
    });

    document.getElementById('detailFavBtn')?.addEventListener('click', () => {
      const btn = document.getElementById('detailFavBtn');
      const existing = storage.getLibraryEntry(anime.mal_id);
      const nextFav = !existing?.isFavorite;
      storage.saveLibraryEntry(anime, {
        status: existing?.status || 'plan_to_watch',
        isFavorite: nextFav,
        title: engTitle,
      });
      if (btn) {
        btn.className = `btn ${nextFav ? 'btn-primary' : 'btn-glass'}`;
        btn.innerHTML = `<i class="fa-solid fa-heart"></i> ${nextFav ? 'Favorited' : 'Favorite'}`;
      }
      showToast(nextFav ? 'Marked as Favorite' : 'Removed from Favorites');
      onLibraryChanged?.();
    });

    document.getElementById('detailShareBtn')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(window.location.href);
        showToast('Link copied to clipboard');
      } catch {
        showToast('Copy the URL from your browser address bar to share');
      }
    });

    const charGrid = document.getElementById('detailCharGrid');
    if (charGrid) {
      if (characters.length === 0) {
        charGrid.innerHTML = '<div class="state-box glass" style="grid-column:1/-1;">No character data available.</div>';
      } else {
        const frag = document.createDocumentFragment();
        characters.slice(0, 36).forEach((item) => {
          const c = item.character;
          const imgUrl = getOriginalCharacterImageUrl(c.images);
          const card = document.createElement('div');
          card.className = 'char-card';
          card.tabIndex = 0;
          card.setAttribute('role', 'button');
          card.innerHTML = `
            <img class="char-thumb" src="${escapeHtml(imgUrl)}" alt="${escapeHtml(
            c.name
          )}" loading="lazy" onerror="this.style.visibility='hidden'">
            <div style="min-width:0;">
              <div style="font-weight:600;font-size:0.9rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(
            c.name
          )}</div>
              <div style="font-size:0.78rem;color:var(--accent-cyan);font-weight:600;">${escapeHtml(
            item.role || 'Character'
          )}</div>
            </div>
          `;
          const open = () => openCharacterModal(c.mal_id);
          card.addEventListener('click', open);
          card.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              open();
            }
          });
          frag.appendChild(card);
        });
        charGrid.appendChild(frag);
      }
    }

    const recGrid = document.getElementById('detailRecGrid');
    if (recGrid && recommendations.length > 0) {
      renderAnimeGrid(
        recGrid,
        recommendations.map((r) => r.entry)
      );
    }
  } catch (err) {
    container.innerHTML = `
      <div class="state-box glass" style="margin-top:32px;">
        <h2 style="margin-top:0;">Unable to Load Anime Details</h2>
        <p>${escapeHtml(err.message || 'Unable to load anime right now. Please try again.')}</p>
        <button type="button" class="btn btn-primary" id="retryDetailBtn">Retry</button>
      </div>
    `;
    document.getElementById('retryDetailBtn')?.addEventListener('click', () => {
      void showAnimeDetailsView(id, focusSection);
    });
  }
}
