import { api } from './api.js';
import { escapeHtml, getEnglishTitle } from './filters.js';

/**
 * Extracts explicit key-value metadata lines from API biography text (e.g., Age, Birthday, Gender)
 * ONLY when actually supplied by the API. Never fabricates missing fields.
 */
function parseCharacterMetadata(aboutText) {
  if (!aboutText || typeof aboutText !== 'string') return { meta: [], bio: '' };

  const allowedKeys = new Set(['age', 'birthday', 'birthdate', 'gender', 'height', 'occupation']);
  const meta = [];
  const bioLines = [];

  for (const line of aboutText.split('\n')) {
    const match = line.match(/^([A-Za-z ]{2,20}):\s*(.+)$/);
    if (match && allowedKeys.has(match[1].trim().toLowerCase())) {
      meta.push({ label: match[1].trim(), value: match[2].trim() });
    } else {
      bioLines.push(line);
    }
  }

  return { meta, bio: bioLines.join('\n').trim() };
}

export function getOriginalCharacterImageUrl(images) {
  return images?.png?.image_url || images?.webp?.image_url || images?.jpg?.image_url || '';
}

let modalListenersBound = false;

export function initCharacterModal() {
  const modal = document.getElementById('charModal');
  const closeBtn = document.getElementById('closeCharModalBtn');

  if (modalListenersBound) return;
  modalListenersBound = true;

  closeBtn?.addEventListener('click', closeCharacterModal);
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) closeCharacterModal();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal?.classList.contains('open')) {
      closeCharacterModal();
    }
  });
}

export function closeCharacterModal() {
  const modal = document.getElementById('charModal');
  modal?.classList.remove('open');
  modal?.setAttribute('aria-hidden', 'true');
}

export async function openCharacterModal(id) {
  const modal = document.getElementById('charModal');
  const imgEl = document.getElementById('charModalImg');
  const nameEl = document.getElementById('charModalName');
  const metaGridEl = document.getElementById('charModalMetaGrid');
  const aboutEl = document.getElementById('charModalAbout');
  const animeEl = document.getElementById('charModalAnime');
  const vaEl = document.getElementById('charModalVa');

  if (!modal) return;

  modal.classList.add('open');
  modal.setAttribute('aria-hidden', 'false');
  if (nameEl) nameEl.textContent = 'Loading Character...';
  if (metaGridEl) metaGridEl.innerHTML = '';
  if (aboutEl) aboutEl.textContent = 'Retrieving character profile...';
  if (animeEl) animeEl.innerHTML = '';
  if (vaEl) vaEl.innerHTML = '';
  if (imgEl) {
    imgEl.onerror = null;
    imgEl.removeAttribute('src');
    imgEl.alt = 'Character';
  }

  try {
    const res = await api.getCharacterFull(id);
    const data = res?.data;
    if (!data) throw new Error('Character data unavailable');

    if (nameEl) nameEl.textContent = data.name || 'Unknown Character';
    if (imgEl) {
      const charImgUrl = getOriginalCharacterImageUrl(data.images);
      imgEl.onerror = () => {
        imgEl.removeAttribute('src');
      };
      if (charImgUrl) {
        imgEl.src = charImgUrl;
      }
      imgEl.alt = data.name || 'Character';
    }

    const { meta, bio } = parseCharacterMetadata(data.about);

    // Build metadata chips ONLY for fields actually returned by API
    const chips = [];
    if (data.name_kanji) {
      chips.push({ label: 'Japanese Name', value: data.name_kanji });
    }
    if (typeof data.favorites === 'number') {
      chips.push({ label: 'Favorites', value: data.favorites.toLocaleString('en-US') });
    }
    if (Array.isArray(data.nicknames) && data.nicknames.length > 0) {
      chips.push({ label: 'Aliases', value: data.nicknames.slice(0, 3).join(', ') });
    }
    for (const m of meta) {
      chips.push(m);
    }

    if (metaGridEl) {
      metaGridEl.innerHTML = chips
        .map(
          (c) => `
          <div class="char-meta-chip">
            <div style="font-size:0.68rem;text-transform:uppercase;letter-spacing:0.06em;color:var(--text-muted);">${escapeHtml(
              c.label
            )}</div>
            <div style="font-size:0.84rem;font-weight:600;margin-top:2px;">${escapeHtml(c.value)}</div>
          </div>`
        )
        .join('');
    }

    if (aboutEl) {
      aboutEl.textContent = bio || 'Biography unavailable.';
    }

    // Anime associations
    if (animeEl) {
      const appearances = Array.isArray(data.anime) ? data.anime.slice(0, 6) : [];
      animeEl.innerHTML =
        appearances.length > 0
          ? appearances
              .map(
                (a) => `
                <span class="stat-chip" style="font-size:0.76rem;">
                  ${escapeHtml(getEnglishTitle(a.anime))} (${escapeHtml(a.role || 'Cast')})
                </span>`
              )
              .join('')
          : '<span style="font-size:0.84rem;color:var(--text-muted);">No anime associations listed.</span>';
    }

    // Japanese voice actors (preserved safely as metadata only)
    const voices = Array.isArray(data.voices) ? data.voices : [];
    const jva = voices.filter((v) => v && v.language === 'Japanese' && v.person);

    if (vaEl) {
      if (jva.length === 0) {
        vaEl.innerHTML =
          '<p style="color:var(--text-muted);font-size:0.86rem;margin:0;">No Japanese voice actor listed.</p>';
      } else {
        vaEl.innerHTML = `<div class="char-va-list">${jva
          .slice(0, 4)
          .map(
            (v) => `
            <div class="char-va-item">
              <img class="char-va-thumb" src="${escapeHtml(v.person.images?.jpg?.image_url || '')}" alt="${escapeHtml(
              v.person.name
            )}" loading="lazy" onerror="this.style.visibility='hidden'">
              <div style="min-width:0;flex:1;">
                <div style="font-weight:600;font-size:0.9rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(
                  v.person.name
                )}</div>
                <div style="font-size:0.75rem;color:var(--accent-cyan);">Japanese Voice Actor</div>
              </div>
            </div>`
          )
          .join('')}</div>`;
      }
    }
  } catch {
    if (nameEl) nameEl.textContent = 'Unable to load character.';
    if (aboutEl) aboutEl.textContent = 'Character details are temporarily unavailable. Please try again.';
  }
}
