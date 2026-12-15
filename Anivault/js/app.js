import {
  initAnimeModule,
  loadArticlesView,
  loadHomeSections,
  loadMoviesView,
  loadScheduleView,
  loadTopAnimeView,
  showAnimeDetailsView,
} from './anime.js';
import { api } from './api.js';
import { ANIVAULT_CONFIG } from './config.js';
import { initSearchAndDiscover, loadDiscoverResults } from './search.js';
import { initCharacterModal } from './character.js';
import { initLibraryModule, refreshLibraryBadge, renderLibraryView, setLibraryFilterTab } from './library.js';
import {
  applyStoredPreferences,
  initProfileDrawer,
  renderAccountSettingsPage,
  renderProfileContent,
} from './profile.js';
import { initAuth, renderAuthPage, syncEntryToSupabase, deleteEntryFromSupabase } from './auth.js';
import { storage } from './storage.js';
import { sanitizeExternalUrl, showToast } from './filters.js';

const VIEWS = [
  'homeView',
  'discoverView',
  'scheduleView',
  'topAnimeView',
  'moviesView',
  'articlesView',
  'detailView',
  'libraryView',
  'accountView',
  'authPageView',
  'notFoundView',
];

function setActiveView(viewId) {
  const isAuth = viewId === 'authPageView';
  document.body.classList.toggle('auth-mode', isAuth);

  VIEWS.forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('active', id === viewId);
  });
}

function setActiveNav(navKey) {
  document.querySelectorAll('[data-nav]').forEach((el) => {
    el.classList.toggle('active', el.getAttribute('data-nav') === navKey);
  });
}

function closeMobileNav() {
  document.getElementById('mainNavLinks')?.classList.remove('open');
}

function routeToPath(route, param = null) {
  switch (route) {
    case 'home':
      return '/home';
    case 'browse':
      return '/browse';
    case 'library':
      return '/library';
    case 'schedule':
      return '/schedule';
    case 'top-anime':
      return '/top-anime';
    case 'movies':
      return '/movies';
    case 'articles':
      return '/articles';
    case 'login':
      return '/login';
    case 'signup':
      return '/signup';
    case 'forgot-password':
      return '/forgot-password';
    case 'reset-password':
      return '/reset-password';
    case 'account':
      return '/account';
    case 'callback':
      return '/auth/callback';
    case 'detail':
      return param ? `/anime/${param}` : '/home';
    default:
      return '/home';
  }
}

function parsePath(pathname) {
  const clean = (pathname || '/').replace(/\/+$/, '') || '/';
  if (clean === '/' || clean === '/home') return { route: 'home', param: null };
  if (clean === '/browse') return { route: 'browse', param: null };
  if (clean === '/library') return { route: 'library', param: null };
  if (clean === '/schedule') return { route: 'schedule', param: null };
  if (clean === '/top-anime') return { route: 'top-anime', param: null };
  if (clean === '/movies') return { route: 'movies', param: null };
  if (clean === '/articles') return { route: 'articles', param: null };
  if (clean === '/login') return { route: 'login', param: null };
  if (clean === '/signup') return { route: 'signup', param: null };
  if (clean === '/forgot-password') return { route: 'forgot-password', param: null };
  if (clean === '/reset-password') return { route: 'reset-password', param: null };
  if (clean === '/account') return { route: 'account', param: null };
  if (clean === '/auth/callback') return { route: 'callback', param: null };

  const animeMatch = clean.match(/^\/anime\/(\d+)$/);
  if (animeMatch) return { route: 'detail', param: Number(animeMatch[1]) };

  return { route: 'not-found', param: clean };
}

export function navigateTo(route, param = null, push = true) {
  closeMobileNav();

  if (route === 'path' && typeof param === 'string') {
    const parsed = parsePath(param);
    navigateTo(parsed.route, parsed.param, true);
    return;
  }

  if (push && route !== 'not-found') {
    const nextPath = routeToPath(route, param);
    if (window.location.pathname !== nextPath) {
      history.pushState({ route, param }, '', nextPath);
    }
  }

  if (route === 'not-found') {
    setActiveView('notFoundView');
    setActiveNav('');
    const pathEl = document.getElementById('notFoundPathText');
    if (pathEl) pathEl.textContent = param || window.location.pathname;
    window.scrollTo({ top: 0 });
    return;
  }

  if (
    route === 'login' ||
    route === 'signup' ||
    route === 'forgot-password' ||
    route === 'reset-password' ||
    route === 'callback'
  ) {
    setActiveView('authPageView');
    setActiveNav('');
    window.scrollTo({ top: 0 });
    void renderAuthPage(route);
    return;
  }

  if (route === 'account') {
    setActiveView('accountView');
    setActiveNav('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    renderAccountSettingsPage();
    return;
  }

  if (route === 'detail' && param) {
    setActiveView('detailView');
    setActiveNav('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    void showAnimeDetailsView(param, typeof param === 'object' ? param.focus : null);
    return;
  }

  if (route === 'browse') {
    setActiveView('discoverView');
    setActiveNav('browse');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    void loadDiscoverResults(1);
    return;
  }

  if (route === 'schedule') {
    setActiveView('scheduleView');
    setActiveNav('schedule');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    void loadScheduleView('');
    return;
  }

  if (route === 'top-anime') {
    setActiveView('topAnimeView');
    setActiveNav('top-anime');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    void loadTopAnimeView(1);
    return;
  }

  if (route === 'movies') {
    setActiveView('moviesView');
    setActiveNav('movies');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    void loadMoviesView(1);
    return;
  }

  if (route === 'articles') {
    setActiveView('articlesView');
    setActiveNav('articles');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    void loadArticlesView();
    return;
  }

  if (route === 'library') {
    setActiveView('libraryView');
    setActiveNav('library');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    renderLibraryView();
    return;
  }

  setActiveView('homeView');
  setActiveNav('home');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

document.addEventListener('DOMContentLoaded', async () => {
  // Optional Discord icon only when a real https:// destination is configured
  const discordUrl = sanitizeExternalUrl(ANIVAULT_CONFIG.DISCORD_INVITE_URL);
  const discordLink = document.getElementById('headerDiscordLink');
  if (discordLink && discordUrl) {
    discordLink.href = discordUrl;
    discordLink.style.display = 'inline-flex';
  }

  initAnimeModule({
    navigateToDetail: (id, focusSection = null) => {
      if (focusSection) {
        setActiveView('detailView');
        setActiveNav('');
        history.pushState({ route: 'detail', param: id }, '', `/anime/${id}`);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        void showAnimeDetailsView(id, focusSection);
      } else {
        navigateTo('detail', id);
      }
    },
    refreshLibraryBadge,
  });

  initSearchAndDiscover({
    onSelectAnime: (id) => navigateTo('detail', id),
    onBrowseQuery: (queryText) => {
      const fq = document.getElementById('filterQuery');
      if (fq) fq.value = queryText || '';
      navigateTo('browse');
    },
  });

  initCharacterModal();

  initLibraryModule({
    openAnime: (id) => navigateTo('detail', id),
    updateBadge: refreshLibraryBadge,
  });

  initProfileDrawer({
    openLibraryTab: (tab) => {
      setLibraryFilterTab(tab);
      navigateTo('library');
    },
    openDetail: (id) => navigateTo('detail', id),
    navigate: (route, param) => navigateTo(route, param),
    afterClearData: () => {
      refreshLibraryBadge();
      renderLibraryView();
    },
  });

  document.getElementById('brandLogoBtn')?.addEventListener('click', () => navigateTo('home'));
  document.getElementById('openLibraryBtn')?.addEventListener('click', () => navigateTo('library'));
  document.getElementById('notFoundHomeBtn')?.addEventListener('click', () => navigateTo('home'));

  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-nav') || 'home';
      navigateTo(target);
    });
  });

  document.getElementById('shuffleAnimeBtn')?.addEventListener('click', async () => {
    const btn = document.getElementById('shuffleAnimeBtn');
    if (btn) btn.disabled = true;
    showToast('Finding a random anime...');
    try {
      const res = await api.getRandomAnime();
      const malId = res?.data?.mal_id;
      if (malId) {
        navigateTo('detail', malId);
      } else {
        throw new Error('No anime returned');
      }
    } catch {
      showToast('Unable to pick a random anime right now. Please try again.');
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  document.querySelectorAll('#scheduleDayTabs [data-day]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const day = btn.getAttribute('data-day') || '';
      void loadScheduleView(day);
    });
  });

  document.getElementById('mobileMenuBtn')?.addEventListener('click', () => {
    document.getElementById('mainNavLinks')?.classList.toggle('open');
  });

  window.addEventListener('popstate', () => {
    const parsed = parsePath(window.location.pathname);
    navigateTo(parsed.route, parsed.param, false);
  });

  storage.setCloudHooks({
    onSave: syncEntryToSupabase,
    onRemove: deleteEntryFromSupabase,
  });

  await initAuth({
    navigate: (route, param) => navigateTo(route, param),
    onAuthChanged: () => {
      applyStoredPreferences();
      refreshLibraryBadge();
      renderProfileContent();
      if (document.getElementById('libraryView')?.classList.contains('active')) {
        renderLibraryView();
      }
      if (document.getElementById('accountView')?.classList.contains('active')) {
        renderAccountSettingsPage();
      }
    },
  });

  refreshLibraryBadge();
  void loadHomeSections();

  const initial = parsePath(window.location.pathname);
  if (initial.route !== 'home') {
    navigateTo(initial.route, initial.param, false);
  }
});
