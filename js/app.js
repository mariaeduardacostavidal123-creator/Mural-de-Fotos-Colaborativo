import {
  consumeMagicHashFromUrl,
  getSavedToken,
  saveToken,
  clearToken,
  getSavedGuestName,
  saveGuestName,
  getSavedGuestCategory,
  saveGuestCategory,
  encryptTokenWithPin,
  decryptTokenWithPin,
  encryptTokenForDirectPost,
  tryDecryptAutoToken,
  encodeMagicFragment,
  getLocalOverrides,
  saveLocalRepoOverride,
  saveLocalEventOverride
} from './crypto-auth.js';

import { processImageFile, formatBytes } from './image-processor.js';

import {
  testRepositoryConnection,
  fetchGalleryPhotos,
  uploadPhotoToGitHub,
  deletePhotoFromGitHub,
  saveConfigToGitHub,
  serializeConfigJs
} from './github-api.js';

import { renderQrToCanvas, createPrintableTableCard } from './qrcode-gen.js';

// ============================================================================
// Estado Global da Aplicação
// ============================================================================
const baseConfig = structuredClone(window.MURAL_CONFIG || {});
const localOverrides = getLocalOverrides();

const state = {
  config: {
    github: { ...baseConfig.github, ...(localOverrides.repo || {}) },
    event: { ...baseConfig.event, ...(localOverrides.event || {}) },
    auth: { ...(baseConfig.auth || {}) },
    slideshow: { intervalSeconds: 7, pollIntervalSeconds: 20, showQrOverlay: true, ...(baseConfig.slideshow || {}) },
    upload: { maxDimension: 1600, jpegQuality: 0.84, maxCaptionLength: 220, ...(baseConfig.upload || {}) }
  },
  token: getSavedToken(),
  photos: [],
  filteredPhotos: [],
  activeCategory: 'Todas',
  searchQuery: '',
  sortOrder: 'newest', // 'newest' | 'oldest'
  layoutMode: 'masonry', // 'masonry' | 'polaroid'
  moderatorMode: false,
  selectedProcessedImage: null,
  lightboxIndex: -1,
  // Estado do Modo Telão
  slideshow: {
    open: false,
    playing: true,
    index: 0,
    timerId: null,
    pollTimerId: null,
    priorityQueue: [],
    showQr: true
  },
  autoRefreshTimerId: null
};

// ============================================================================
// Utilitários de DOM e Formatação
// ============================================================================
const $ = (id) => document.getElementById(id);

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message, isError = false, duration = 3600) {
  const container = $('toast-container');
  const el = document.createElement('div');
  el.className = `toast${isError ? ' error' : ''}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    el.style.transition = 'opacity 220ms ease, transform 220ms ease';
    setTimeout(() => el.remove(), 240);
  }, duration);
}

function formatRelativeTime(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime()) || date.getFullYear() < 2000) return 'No evento';

  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 45) return 'agora mesmo';
  if (diffSec < 3600) return `há ${Math.floor(diffSec / 60)} min`;
  if (diffSec < 86400) return `há ${Math.floor(diffSec / 3600)} h`;

  return date.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function formatFullDate(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime()) || date.getFullYear() < 2000) return 'Compartilhada no evento';
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function getDefaultPublicUrl() {
  const loc = window.location;
  if (loc.protocol === 'https:' && !loc.hostname.includes('localhost') && !loc.hostname.includes('127.0.0.1')) {
    return `${loc.origin}${loc.pathname}`;
  }
  const { owner, repo } = state.config.github;
  return `https://${owner}.github.io/${repo}/`;
}

// ============================================================================
// Aplicação de Tema e Identidade do Evento
// ============================================================================
function applyEventBranding() {
  const ev = state.config.event;
  document.body.setAttribute('data-theme', ev.theme || 'champagne');
  document.title = `${ev.title || 'Mural de Fotos'} — ${ev.subtitle || 'Galeria Colaborativa'}`;

  $('topbar-title').textContent = ev.title || 'Mural de Fotos';
  $('hero-subtitle').textContent = ev.subtitle || 'Mural de Memórias';
  $('hero-title').textContent = ev.title || 'Nosso Grande Dia';
  $('hero-date').textContent = ev.date || '';
  $('hero-location').textContent = ev.location || '';
  $('hero-welcome').textContent = ev.welcomeMessage || '';
  $('footer-title').textContent = ev.title || 'Mural de Fotos';
  $('slideshow-event-name').textContent = ev.title || 'Mural de Fotos';

  const metaDot = document.querySelector('.meta-dot');
  if (metaDot) {
    metaDot.style.display = ev.date && ev.location ? 'inline' : 'none';
  }

  renderCategoryPills();
  renderUploadCategories();
  updateAuthBadge();
}

function renderCategoryPills() {
  const wrap = $('category-pills');
  const categories = ['Todas', ...(state.config.event.categories || [])];
  wrap.innerHTML = '';

  for (const cat of categories) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `cat-pill${state.activeCategory === cat ? ' active' : ''}`;
    btn.textContent = cat;
    btn.addEventListener('click', () => {
      state.activeCategory = cat;
      renderCategoryPills();
      renderGallery();
    });
    wrap.appendChild(btn);
  }
}

function renderUploadCategories() {
  const select = $('input-category');
  const categories = state.config.event.categories || ['Momentos'];
  select.innerHTML = '';
  for (const cat of categories) {
    const opt = document.createElement('option');
    opt.value = cat;
    opt.textContent = cat;
    select.appendChild(opt);
  }
}

function updateAuthBadge() {
  const dot = $('auth-status-dot');
  const text = $('auth-status-text');
  const savedName = getSavedGuestName();

  dot.classList.add('connected');
  if (savedName) {
    text.textContent = `Olá, ${savedName}`;
  } else if (state.token) {
    text.textContent = 'Pronto para publicar';
  } else if (state.config.auth && state.config.auth.requirePin && state.config.auth.encryptedToken) {
    dot.classList.remove('connected');
    text.textContent = 'Acesso via PIN ou QR Code';
  } else {
    text.textContent = 'Álbum ao vivo';
  }
}

// ============================================================================
// Carregamento e Renderização da Galeria
// ============================================================================
async function loadGallery({ silent = false } = {}) {
  const refreshBtn = $('btn-refresh');
  const skeleton = $('gallery-skeleton');
  const notice = $('gallery-notice');

  if (!silent) {
    refreshBtn.classList.add('spinning');
    if (state.photos.length === 0) {
      skeleton.classList.remove('hidden');
      $('gallery-grid').classList.add('hidden');
      $('empty-state').classList.add('hidden');
    }
  }

  try {
    const { photos } = await fetchGalleryPhotos(state.config.github, state.token);

    // Mantém fotos recém-enviadas localmente caso o raw/API demore alguns segundos para refletir
    const remoteIds = new Set(photos.map((p) => p.id));
    const pendingFresh = state.photos.filter(
      (p) => p.isFreshUpload && !remoteIds.has(p.id) && Date.now() - new Date(p.createdAt).getTime() < 90000
    );

    const prevIds = new Set(state.photos.map((p) => p.id));
    const newlyArrived = photos.filter((p) => !prevIds.has(p.id));

    state.photos = [...pendingFresh, ...photos];
    notice.classList.add('hidden');

    // Se o Modo Telão estiver aberto e chegaram fotos novas, coloca na fila prioritária!
    if (state.slideshow.open && newlyArrived.length > 0 && prevIds.size > 0) {
      for (const np of newlyArrived) {
        if (!state.slideshow.priorityQueue.includes(np.id)) {
          state.slideshow.priorityQueue.push(np.id);
        }
      }
      showToast(`✨ ${newlyArrived.length} nova(s) foto(s) chegou no telão!`);
    }

    updateStats();
    renderGallery();
    if ($('modal-organizer') && !$('modal-organizer').classList.contains('hidden')) {
      renderModerationList();
    }
    $('footer-sync').textContent = `Última sincronização às ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
  } catch (err) {
    if (err.message === 'RATE_LIMIT') {
      notice.innerHTML =
        '<span>⚠️ Limite temporário de leitura anônima do GitHub atingido nesta rede. Escaneie o QR Code do evento ou conecte seu acesso para liberar 5.000 requisições/hora.</span>';
      notice.classList.remove('hidden');
    } else if (!silent) {
      notice.innerHTML = `<span>⚠️ ${escapeHtml(err.message)}</span>`;
      notice.classList.remove('hidden');
    }
    renderGallery();
  } finally {
    skeleton.classList.add('hidden');
    refreshBtn.classList.remove('spinning');
  }
}

function updateStats() {
  $('stat-photos').textContent = state.photos.length;
  const uniqueGuests = new Set(
    state.photos.map((p) => (p.guestName || '').trim().toLowerCase()).filter(Boolean)
  );
  $('stat-guests').textContent = uniqueGuests.size;
}

function getFilteredPhotos() {
  const query = state.searchQuery.trim().toLowerCase();
  let list = state.photos.filter((p) => {
    if (state.activeCategory !== 'Todas' && p.category !== state.activeCategory) {
      return false;
    }
    if (query) {
      const hay = `${p.guestName} ${p.message} ${p.category}`.toLowerCase();
      return hay.includes(query);
    }
    return true;
  });

  if (state.sortOrder === 'oldest') {
    list = [...list].reverse();
  }

  return list;
}

function renderGallery() {
  const grid = $('gallery-grid');
  const empty = $('empty-state');
  state.filteredPhotos = getFilteredPhotos();

  grid.setAttribute('data-layout', state.layoutMode);

  if (state.filteredPhotos.length === 0) {
    grid.classList.add('hidden');
    empty.classList.remove('hidden');

    if (state.photos.length > 0) {
      $('empty-title').textContent = 'Nenhuma foto encontrada com esse filtro';
      $('empty-desc').textContent = 'Tente limpar a busca ou selecionar "Todas" nas categorias.';
    } else {
      $('empty-title').textContent = 'O álbum está pronto para as primeiras memórias';
      $('empty-desc').textContent = 'Seja o primeiro convidado a eternizar um sorriso neste evento especial.';
    }
    return;
  }

  empty.classList.add('hidden');
  grid.classList.remove('hidden');
  grid.innerHTML = '';

  const fragment = document.createDocumentFragment();

  state.filteredPhotos.forEach((photo, idx) => {
    const card = document.createElement('article');
    card.className = 'photo-card';
    card.style.animationDelay = `${Math.min(idx * 35, 320)}ms`;

    const msgHtml = photo.message
      ? `<p class="photo-message">“${escapeHtml(photo.message)}”</p>`
      : '';

    const newBadge = photo.isFreshUpload ? '<span class="photo-new-badge">Nova ✨</span>' : '';
    const catBadge = photo.category
      ? `<span class="photo-category-badge">${escapeHtml(photo.category)}</span>`
      : '';
    const deleteBtn = state.moderatorMode
      ? `<button type="button" class="photo-delete-btn" data-delete-id="${escapeHtml(photo.id)}">Remover</button>`
      : '';

    card.innerHTML = `
      <div class="photo-media-wrap" data-open-index="${idx}">
        <img src="${escapeHtml(photo.imageUrl)}" alt="Foto enviada por ${escapeHtml(photo.guestName)}" loading="lazy" decoding="async">
        ${catBadge}
        ${newBadge}
        ${deleteBtn}
      </div>
      <div class="photo-body">
        ${msgHtml}
        <div class="photo-footer">
          <span class="photo-guest">${escapeHtml(photo.guestName)}</span>
          <span class="photo-time">${escapeHtml(formatRelativeTime(photo.createdAt))}</span>
        </div>
      </div>
    `;

    const mediaWrap = card.querySelector('.photo-media-wrap');
    mediaWrap.addEventListener('click', (e) => {
      if (e.target.closest('.photo-delete-btn')) return;
      openLightbox(idx);
    });

    const delEl = card.querySelector('.photo-delete-btn');
    if (delEl) {
      delEl.addEventListener('click', (e) => {
        e.stopPropagation();
        handleDeletePhoto(photo);
      });
    }

    fragment.appendChild(card);
  });

  grid.appendChild(fragment);
}

// ============================================================================
// Modal de Envio de Foto (Convidado — pronto para postar + memória do nome)
// ============================================================================
function syncGuestIdentityUI(forceShowInput = false) {
  const savedName = getSavedGuestName();
  const savedCategory = getSavedGuestCategory();
  const nameInput = $('input-guest-name');
  const nameWrap = $('guest-name-field-wrap');
  const identityRow = $('upload-identity-row');
  const savedBar = $('saved-guest-bar');
  const savedDisplay = $('saved-guest-display');
  const categorySelect = $('input-category');

  if (savedCategory && Array.from(categorySelect.options).some((o) => o.value === savedCategory)) {
    categorySelect.value = savedCategory;
  }

  if (savedName && !forceShowInput) {
    nameInput.value = savedName;
    savedDisplay.textContent = savedName;
    savedBar.classList.remove('hidden');
    nameWrap.classList.add('hidden');
    identityRow.classList.add('single-col');
  } else {
    if (savedName && !nameInput.value) {
      nameInput.value = savedName;
    }
    savedBar.classList.add('hidden');
    nameWrap.classList.remove('hidden');
    identityRow.classList.remove('single-col');
  }
}

function openUploadModal() {
  const modal = $('modal-upload');
  modal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';

  $('upload-pin-gate').classList.add('hidden');
  $('form-upload').classList.add('hidden');
  $('upload-error').classList.add('hidden');
  $('pin-error').classList.add('hidden');

  const needsPin =
    !state.token &&
    state.config.auth &&
    state.config.auth.requirePin === true &&
    Boolean(state.config.auth.encryptedToken);

  if (needsPin) {
    $('upload-pin-gate').classList.remove('hidden');
    if (state.config.auth.pinHint) {
      $('pin-gate-desc').textContent = `Digite o PIN do evento (${state.config.auth.pinHint}) ou escaneie o QR Code na sua mesa.`;
    }
    setTimeout(() => $('input-event-pin').focus(), 80);
  } else {
    $('form-upload').classList.remove('hidden');
    syncGuestIdentityUI(false);
  }
}

function closeModal(id) {
  $(id).classList.add('hidden');
  document.body.style.overflow = '';
}

function resetUploadForm() {
  state.selectedProcessedImage = null;
  $('input-photo-file').value = '';
  $('dropzone-preview').classList.add('hidden');
  $('dropzone-placeholder').classList.remove('hidden');
  $('input-message').value = '';
  $('char-count').textContent = `0 / ${state.config.upload.maxCaptionLength}`;
  $('upload-progress').classList.add('hidden');
  $('upload-progress-bar').style.width = '0%';
  $('upload-error').classList.add('hidden');
  $('btn-submit-photo').disabled = true;
}

async function handleFileSelection(file) {
  if (!file) return;
  $('upload-error').classList.add('hidden');

  try {
    $('preview-info').textContent = 'Otimizando imagem...';
    const processed = await processImageFile(file, {
      maxDimension: state.config.upload.maxDimension,
      quality: state.config.upload.jpegQuality
    });

    state.selectedProcessedImage = processed;
    $('preview-image').src = processed.dataUrl;
    $('preview-info').textContent = `${processed.width}×${processed.height} • ${formatBytes(processed.sizeBytes)} (otimizada)`;
    $('dropzone-placeholder').classList.add('hidden');
    $('dropzone-preview').classList.remove('hidden');
    $('btn-submit-photo').disabled = false;
  } catch (err) {
    $('upload-error').textContent = err.message;
    $('upload-error').classList.remove('hidden');
  }
}

async function handlePinUnlock(e) {
  e.preventDefault();
  const pin = $('input-event-pin').value.trim();
  const errEl = $('pin-error');
  const btn = $('btn-unlock-pin');
  errEl.classList.add('hidden');

  if (!pin) return;
  btn.disabled = true;
  btn.textContent = 'Verificando...';

  try {
    const token = await decryptTokenWithPin(state.config.auth.encryptedToken, pin);
    state.token = token;
    saveToken(token);
    updateAuthBadge();
    $('input-event-pin').value = '';
    showToast('✨ Acesso liberado! Agora você pode publicar suas fotos.');
    openUploadModal();
    loadGallery({ silent: true });
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Desbloquear envio';
  }
}

async function handleUploadSubmit(e) {
  e.preventDefault();
  if (!state.selectedProcessedImage) return;

  const guestName = ($('input-guest-name').value || getSavedGuestName() || '').trim();
  const message = $('input-message').value.trim();
  const category = $('input-category').value;

  if (!guestName) {
    syncGuestIdentityUI(true);
    $('upload-error').textContent = 'Por favor, informe o seu nome.';
    $('upload-error').classList.remove('hidden');
    $('input-guest-name').focus();
    return;
  }

  saveGuestName(guestName);
  saveGuestCategory(category);
  updateAuthBadge();

  if (!state.token) {
    state.token = await tryDecryptAutoToken(state.config.auth);
  }
  if (!state.token) {
    $('upload-error').textContent =
      'O envio ainda não foi conectado ao repositório. Peça ao organizador para ativar o envio direto.';
    $('upload-error').classList.remove('hidden');
    return;
  }

  const submitBtn = $('btn-submit-photo');
  const progressBox = $('upload-progress');
  const progressBar = $('upload-progress-bar');
  const progressLabel = $('upload-progress-label');

  submitBtn.disabled = true;
  $('upload-error').classList.add('hidden');
  progressBox.classList.remove('hidden');
  progressBar.style.width = '18%';
  progressLabel.textContent = 'Conectando ao mural...';

  try {
    const newPhoto = await uploadPhotoToGitHub(state.config.github, state.token, {
      base64: state.selectedProcessedImage.base64,
      dataUrl: state.selectedProcessedImage.dataUrl,
      width: state.selectedProcessedImage.width,
      height: state.selectedProcessedImage.height,
      guestName,
      message,
      category,
      onProgress: (pct, label) => {
        progressBar.style.width = `${pct}%`;
        progressLabel.textContent = label;
      }
    });

    // Adiciona imediatamente ao topo da galeria
    state.photos.unshift(newPhoto);
    state.activeCategory = 'Todas';
    renderCategoryPills();
    updateStats();
    renderGallery();

    showToast('📸 Sua foto foi publicada no mural com sucesso!');
    setTimeout(() => {
      resetUploadForm();
      closeModal('modal-upload');
    }, 450);
  } catch (err) {
    $('upload-error').textContent = err.message;
    $('upload-error').classList.remove('hidden');
    progressBox.classList.add('hidden');
    submitBtn.disabled = false;
  }
}

// ============================================================================
// Lightbox em Tela Cheia
// ============================================================================
function openLightbox(index) {
  if (index < 0 || index >= state.filteredPhotos.length) return;
  state.lightboxIndex = index;
  renderLightboxCurrent();
  $('lightbox').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeLightbox() {
  $('lightbox').classList.add('hidden');
  document.body.style.overflow = '';
  state.lightboxIndex = -1;
}

function renderLightboxCurrent() {
  const photo = state.filteredPhotos[state.lightboxIndex];
  if (!photo) return;

  $('lightbox-img').src = photo.imageUrl;
  $('lightbox-img').alt = `Foto de ${photo.guestName}`;
  $('lightbox-category').textContent = photo.category || 'Momentos';
  $('lightbox-guest').textContent = photo.guestName;
  $('lightbox-date').textContent = formatFullDate(photo.createdAt);

  const msgEl = $('lightbox-message');
  if (photo.message) {
    msgEl.textContent = `“${photo.message}”`;
    msgEl.classList.remove('hidden');
  } else {
    msgEl.classList.add('hidden');
  }

  const delBtn = $('lightbox-delete');
  if (state.moderatorMode) {
    delBtn.classList.remove('hidden');
  } else {
    delBtn.classList.add('hidden');
  }
}

function navigateLightbox(delta) {
  if (state.filteredPhotos.length <= 1) return;
  state.lightboxIndex = (state.lightboxIndex + delta + state.filteredPhotos.length) % state.filteredPhotos.length;
  renderLightboxCurrent();
}

async function downloadCurrentLightboxPhoto() {
  const photo = state.filteredPhotos[state.lightboxIndex];
  if (!photo) return;
  try {
    const res = await fetch(photo.imageUrl);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mural-${photo.id}.jpg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch {
    window.open(photo.imageUrl, '_blank', 'noopener');
  }
}

// ============================================================================
// Modo Telão / Slideshow ao Vivo
// ============================================================================
function openSlideshow() {
  if (state.photos.length === 0) {
    showToast('Envie ao menos uma foto antes de abrir o Modo Telão.', true);
    return;
  }

  state.slideshow.open = true;
  state.slideshow.playing = true;
  state.slideshow.index = 0;
  state.slideshow.showQr = state.config.slideshow.showQrOverlay !== false;

  $('slideshow').classList.remove('hidden');
  document.body.style.overflow = 'hidden';

  updateSlideshowQr();
  renderSlideshowSlide();
  scheduleSlideshowNext();

  // Polling dedicado no telão para capturar fotos novas dos convidados em tempo real
  const pollMs = Math.max(10, state.config.slideshow.pollIntervalSeconds || 20) * 1000;
  clearInterval(state.slideshow.pollTimerId);
  state.slideshow.pollTimerId = setInterval(() => {
    loadGallery({ silent: true });
  }, pollMs);
}

function closeSlideshow() {
  state.slideshow.open = false;
  clearTimeout(state.slideshow.timerId);
  clearInterval(state.slideshow.pollTimerId);
  $('slideshow').classList.add('hidden');
  document.body.style.overflow = '';
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  }
}

function renderSlideshowSlide() {
  if (!state.photos.length) return;
  const photo = state.photos[state.slideshow.index % state.photos.length];

  const img = $('slideshow-img');
  // Reinicia animação suave de entrada
  img.style.animation = 'none';
  img.offsetHeight; // reflow
  img.style.animation = '';
  img.src = photo.imageUrl;

  $('slideshow-ambient').style.backgroundImage = `url("${photo.imageUrl}")`;
  $('slideshow-category').textContent = photo.category || 'Momentos do Evento';
  $('slideshow-quote').textContent = photo.message
    ? `“${photo.message}”`
    : '“Um instante especial eternizado no nosso mural.”';
  $('slideshow-author-name').textContent = photo.guestName;
  $('slideshow-counter').textContent = `${(state.slideshow.index % state.photos.length) + 1} / ${state.photos.length}`;

  $('ss-playpause').textContent = state.slideshow.playing ? '❚❚' : '▶';
}

function scheduleSlideshowNext() {
  clearTimeout(state.slideshow.timerId);
  const fill = $('slideshow-progress-fill');
  const durationSec = Math.max(3, state.config.slideshow.intervalSeconds || 7);

  fill.style.transition = 'none';
  fill.style.width = '0%';

  if (!state.slideshow.playing) return;

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      fill.style.transition = `width ${durationSec}s linear`;
      fill.style.width = '100%';
    });
  });

  state.slideshow.timerId = setTimeout(() => {
    advanceSlideshow(1);
  }, durationSec * 1000);
}

function advanceSlideshow(delta) {
  if (!state.photos.length) return;

  // Se chegou uma foto nova de um convidado, exibe ela imediatamente como próximo slide!
  if (delta > 0 && state.slideshow.priorityQueue.length > 0) {
    const nextId = state.slideshow.priorityQueue.shift();
    const foundIdx = state.photos.findIndex((p) => p.id === nextId);
    if (foundIdx !== -1) {
      state.slideshow.index = foundIdx;
      renderSlideshowSlide();
      scheduleSlideshowNext();
      return;
    }
  }

  state.slideshow.index = (state.slideshow.index + delta + state.photos.length) % state.photos.length;
  renderSlideshowSlide();
  scheduleSlideshowNext();
}

function updateSlideshowQr() {
  const card = $('slideshow-qr-card');
  const url = buildGuestShareUrl();
  if (state.slideshow.showQr && url) {
    card.classList.remove('hidden');
    try {
      renderQrToCanvas($('slideshow-qr-canvas'), url, { size: 164, quietZone: 2 });
    } catch {
      card.classList.add('hidden');
    }
  } else {
    card.classList.add('hidden');
  }
}

// ============================================================================
// Painel do Organizador (GitHub, QR Code/PIN, Personalização, Moderação)
// ============================================================================
function openOrganizerModal(initialTab = 'tab-github') {
  populateOrganizerFields();
  switchOrganizerTab(initialTab);
  $('modal-organizer').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function switchOrganizerTab(tabId) {
  document.querySelectorAll('.org-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabId);
  });
  document.querySelectorAll('.org-panel').forEach((panel) => {
    panel.classList.toggle('hidden', panel.id !== tabId);
  });

  if (tabId === 'tab-qr') {
    refreshQrPreview();
  } else if (tabId === 'tab-moderation') {
    renderModerationList();
  }
}

function populateOrganizerFields() {
  const gh = state.config.github;
  const ev = state.config.event;

  $('org-owner').value = gh.owner || '';
  $('org-repo').value = gh.repo || '';
  $('org-branch').value = gh.branch || 'main';
  $('org-uploads-path').value = gh.uploadsPath || 'uploads';
  $('org-token').value = state.token || '';

  if (!$('org-public-url').value) {
    $('org-public-url').value = getDefaultPublicUrl();
  }

  $('cfg-subtitle').value = ev.subtitle || '';
  $('cfg-title').value = ev.title || '';
  $('cfg-date').value = ev.date || '';
  $('cfg-location').value = ev.location || '';
  $('cfg-welcome').value = ev.welcomeMessage || '';
  $('cfg-categories').value = (ev.categories || []).join(', ');
  $('cfg-interval').value = state.config.slideshow.intervalSeconds || 7;

  document.querySelectorAll('.swatch').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.themeChoice === (ev.theme || 'champagne'));
  });

  $('toggle-moderator-mode').checked = state.moderatorMode;
}

function getQrMode() {
  const checked = document.querySelector('input[name="qr-mode"]:checked');
  return checked ? checked.value : 'magic';
}

function buildGuestShareUrl() {
  const baseUrl = ($('org-public-url') && $('org-public-url').value.trim()) || getDefaultPublicUrl();
  const mode = getQrMode();
  if (mode === 'magic' && state.token) {
    const cleanBase = baseUrl.split('#')[0];
    return `${cleanBase}#convite=${encodeMagicFragment(state.token)}`;
  }
  return baseUrl.split('#')[0];
}

function refreshQrPreview() {
  const ev = state.config.event;
  const mode = getQrMode();
  const canvas = $('org-qr-canvas');
  $('qr-preview-subtitle').textContent = ev.subtitle || 'Mural de Memórias';
  $('qr-preview-title').textContent = ev.title || 'Nosso Grande Dia';

  const pinVal = $('org-event-pin').value.trim();
  if (mode === 'magic' && !state.token) {
    $('qr-preview-caption').textContent =
      'Conecte seu Token na aba 1 (GitHub) para gerar o QR Code Mágico com envio automático.';
  } else if (mode === 'pin') {
    $('qr-preview-caption').textContent = pinVal
      ? `Aponte a câmera e digite o PIN: ${pinVal}`
      : 'Aponte a câmera do celular e digite o PIN do evento.';
  } else {
    $('qr-preview-caption').textContent = 'Aponte a câmera do celular para fotografar e publicar no mural!';
  }

  const shareUrl = buildGuestShareUrl();
  try {
    renderQrToCanvas(canvas, shareUrl, { size: 220, fg: '#231E1A', bg: '#FFFFFF', quietZone: 3 });
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleTestAndSaveGitHub() {
  const owner = $('org-owner').value.trim();
  const repo = $('org-repo').value.trim();
  const branch = $('org-branch').value.trim() || 'main';
  const uploadsPath = $('org-uploads-path').value.trim() || 'uploads';
  const token = $('org-token').value.trim();
  const box = $('github-test-result');
  const btn = $('btn-test-save-github');

  if (!owner || !repo) {
    box.className = 'status-box err';
    box.textContent = 'Informe o usuário e o nome do repositório.';
    box.classList.remove('hidden');
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Testando conexão...';
  box.classList.add('hidden');

  const githubCfg = { owner, repo, branch, uploadsPath };

  try {
    const info = await testRepositoryConnection(githubCfg, token);
    state.config.github = githubCfg;
    saveLocalRepoOverride(githubCfg);

    if (token) {
      state.token = token;
      saveToken(token);
    }

    updateAuthBadge();
    box.className = info.canPush ? 'status-box ok' : 'status-box err';
    box.innerHTML = info.canPush
      ? `✅ <strong>Conectado com sucesso a ${escapeHtml(info.fullName)}!</strong><br>Permissão de escrita verificada (branch padrão: <code>${escapeHtml(info.defaultBranch)}</code>). Você já pode gerar o QR Code na aba 2 e receber fotos!`
      : `⚠️ Repositório <strong>${escapeHtml(info.fullName)}</strong> encontrado, mas o token informado não tem permissão de escrita (<code>Contents: Read and write</code>).`;
    box.classList.remove('hidden');

    if (!$('org-public-url').value || $('org-public-url').value.includes('github.io')) {
      $('org-public-url').value = `https://${owner}.github.io/${repo}/`;
    }

    loadGallery();
  } catch (err) {
    box.className = 'status-box err';
    box.textContent = `❌ ${err.message}`;
    box.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Salvar & Testar Conexão';
  }
}

async function handleEnableDirectPost() {
  const statusEl = $('direct-post-status');
  const btn = $('btn-enable-direct-post');

  if (!state.token) {
    showToast('Conecte seu token do GitHub na aba 1 primeiro.', true);
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Ativando envio direto...';

  try {
    const { encryptedToken, autoKey } = await encryptTokenForDirectPost(state.token);
    state.config.auth = {
      ...state.config.auth,
      requirePin: false,
      encryptedToken,
      autoKey
    };
    await saveConfigToGitHub(state.config.github, state.token, state.config);
    statusEl.innerHTML =
      '✅ <strong>Envio direto ativado no GitHub!</strong> Qualquer convidado que abrir o link do mural já pode publicar fotos direto sem precisar de senha ou configuração.';
    showToast('✨ Envio direto para todos os convidados ativado!');
    refreshQrPreview();
  } catch (err) {
    statusEl.textContent = `❌ ${err.message}`;
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = '✨ Ativar Envio Direto para Todos no GitHub';
  }
}

async function handleEncryptAndSavePin() {
  const pin = $('org-event-pin').value.trim();
  const statusEl = $('pin-encrypt-status');
  const btn = $('btn-encrypt-pin');

  if (!state.token) {
    showToast('Conecte seu token do GitHub na aba 1 primeiro.', true);
    return;
  }
  if (pin.length < 3) {
    showToast('Escolha um PIN com pelo menos 3 caracteres (ex.: 2026 ou AMOR).', true);
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Criptografando...';

  try {
    const encrypted = await encryptTokenWithPin(state.token, pin);
    state.config.auth = {
      ...state.config.auth,
      requirePin: true,
      encryptedToken: encrypted,
      autoKey: ''
    };
    await saveConfigToGitHub(state.config.github, state.token, state.config);
    statusEl.innerHTML = `✅ <strong>PIN configurado e salvo em config.js no GitHub!</strong> Os convidados já podem desbloquear o envio digitando <code>${escapeHtml(pin)}</code>.`;
    showToast('🔐 PIN criptografado e salvo no repositório!');
    refreshQrPreview();
  } catch (err) {
    statusEl.textContent = `❌ ${err.message}`;
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Salvar PIN no GitHub';
  }
}

function collectEventFormIntoState() {
  const categories = $('cfg-categories')
    .value.split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  state.config.event = {
    ...state.config.event,
    subtitle: $('cfg-subtitle').value.trim() || 'Mural de Memórias',
    title: $('cfg-title').value.trim() || 'Nosso Grande Dia',
    date: $('cfg-date').value.trim(),
    location: $('cfg-location').value.trim(),
    welcomeMessage: $('cfg-welcome').value.trim(),
    categories: categories.length ? categories : ['Momentos']
  };

  state.config.slideshow.intervalSeconds = Math.max(3, Number($('cfg-interval').value) || 7);
  saveLocalEventOverride(state.config.event);
  applyEventBranding();
}

async function handleSaveConfigToGitHub() {
  collectEventFormIntoState();
  const box = $('config-save-result');
  const btn = $('btn-save-config-github');

  if (!state.token) {
    box.className = 'status-box err';
    box.textContent = 'Conecte o Token do GitHub na aba 1 para salvar no repositório (ou clique em "Baixar config.js").';
    box.classList.remove('hidden');
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Salvando no GitHub...';

  try {
    await saveConfigToGitHub(state.config.github, state.token, state.config);
    box.className = 'status-box ok';
    box.textContent = '✅ Personalização salva em config.js no repositório! Em instantes todos os convidados verão o novo visual.';
    box.classList.remove('hidden');
    showToast('✨ Layout do evento salvo no GitHub!');
  } catch (err) {
    box.className = 'status-box err';
    box.textContent = `❌ ${err.message}`;
    box.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Salvar Personalização no GitHub';
  }
}

function handleDownloadConfigJs() {
  collectEventFormIntoState();
  const content = serializeConfigJs(state.config);
  const blob = new Blob([content], { type: 'application/javascript;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'config.js';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast('📄 Arquivo config.js baixado!');
}

function renderModerationList() {
  const listEl = $('mod-photo-list');
  if (state.photos.length === 0) {
    listEl.innerHTML = '<p class="muted-small">Nenhuma foto publicada no mural ainda.</p>';
    return;
  }

  listEl.innerHTML = '';
  for (const photo of state.photos) {
    const row = document.createElement('div');
    row.className = 'mod-item';
    row.innerHTML = `
      <img src="${escapeHtml(photo.imageUrl)}" alt="" class="mod-thumb" loading="lazy">
      <div class="mod-meta">
        <strong>${escapeHtml(photo.guestName)} <small style="font-weight:400;color:var(--text-soft)">• ${escapeHtml(photo.category)}</small></strong>
        <span>${escapeHtml(photo.message || formatRelativeTime(photo.createdAt))}</span>
      </div>
      <button type="button" class="btn btn-danger btn-xs">Remover</button>
    `;

    row.querySelector('button').addEventListener('click', () => handleDeletePhoto(photo));
    listEl.appendChild(row);
  }
}

async function handleDeletePhoto(photo) {
  if (!state.token) {
    showToast('Conecte seu token do organizador na aba 1 para remover fotos.', true);
    return;
  }

  const confirmed = window.confirm(
    `Remover permanentemente a foto de "${photo.guestName}" do repositório GitHub?`
  );
  if (!confirmed) return;

  try {
    showToast('Removendo foto do repositório...');
    await deletePhotoFromGitHub(state.config.github, state.token, photo);
    state.photos = state.photos.filter((p) => p.id !== photo.id);
    updateStats();
    renderGallery();
    renderModerationList();

    if (state.lightboxIndex >= 0) {
      if (state.filteredPhotos.length === 0) {
        closeLightbox();
      } else {
        state.lightboxIndex = Math.min(state.lightboxIndex, state.filteredPhotos.length - 1);
        renderLightboxCurrent();
      }
    }
    showToast('🗑️ Foto removida do mural.');
  } catch (err) {
    showToast(err.message, true);
  }
}

function setModeratorMode(enabled) {
  state.moderatorMode = Boolean(enabled);
  $('toggle-moderator-mode').checked = state.moderatorMode;
  $('moderator-banner').classList.toggle('hidden', !state.moderatorMode);
  renderGallery();
}

// ============================================================================
// Eventos e Inicialização
// ============================================================================
function bindEvents() {
  // Abrir envio de foto
  ['btn-upload-top', 'btn-upload-hero', 'btn-upload-empty', 'btn-upload-fab'].forEach((id) => {
    $(id).addEventListener('click', openUploadModal);
  });

  // Abrir Modo Telão
  ['btn-slideshow-top', 'btn-slideshow-hero'].forEach((id) => {
    $(id).addEventListener('click', openSlideshow);
  });

  // Acesso discreto ao Painel do Organizador: 5 cliques rápidos no símbolo ✦ ou URL #admin
  let adminTapCount = 0;
  let adminTapReset = null;
  const monogram = document.querySelector('.brand-monogram');
  if (monogram) {
    monogram.addEventListener('click', (e) => {
      adminTapCount++;
      clearTimeout(adminTapReset);
      adminTapReset = setTimeout(() => { adminTapCount = 0; }, 1600);
      if (adminTapCount >= 5) {
        e.preventDefault();
        adminTapCount = 0;
        openOrganizerModal('tab-github');
      }
    });
  }

  window.addEventListener('hashchange', () => {
    if (window.location.hash === '#admin') {
      openOrganizerModal('tab-github');
    }
  });

  // Memória automática do nome e categoria do convidado no dispositivo
  $('btn-edit-guest-name').addEventListener('click', () => {
    syncGuestIdentityUI(true);
    $('input-guest-name').focus();
    $('input-guest-name').select();
  });

  $('input-guest-name').addEventListener('input', (e) => {
    const val = e.target.value.trim();
    if (val) {
      saveGuestName(val);
      updateAuthBadge();
    }
  });

  $('input-category').addEventListener('change', (e) => {
    saveGuestCategory(e.target.value);
  });

  // Fechar modais
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });
  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModal(backdrop.id);
    });
  });

  // Busca, ordenação, layout e atualização
  $('search-input').addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderGallery();
  });

  $('btn-sort').addEventListener('click', () => {
    state.sortOrder = state.sortOrder === 'newest' ? 'oldest' : 'newest';
    $('sort-label').textContent = state.sortOrder === 'newest' ? 'Recentes' : 'Antigas';
    renderGallery();
  });

  $('btn-layout').addEventListener('click', () => {
    state.layoutMode = state.layoutMode === 'masonry' ? 'polaroid' : 'masonry';
    $('layout-label').textContent = state.layoutMode === 'masonry' ? 'Mosaico' : 'Polaroid';
    renderGallery();
  });

  $('btn-refresh').addEventListener('click', () => loadGallery({ silent: false }));

  // Upload: dropzone + input file
  const dropzone = $('upload-dropzone');
  const fileInput = $('input-photo-file');

  $('dropzone-placeholder').addEventListener('click', () => fileInput.click());
  $('btn-change-photo').addEventListener('click', () => fileInput.click());

  fileInput.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) {
      handleFileSelection(e.target.files[0]);
    }
  });

  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelection(e.dataTransfer.files[0]);
    }
  });

  $('input-message').addEventListener('input', (e) => {
    const max = state.config.upload.maxCaptionLength || 220;
    $('char-count').textContent = `${e.target.value.length} / ${max}`;
  });

  $('form-pin-unlock').addEventListener('submit', handlePinUnlock);
  $('form-upload').addEventListener('submit', handleUploadSubmit);

  // Lightbox
  $('lightbox-close').addEventListener('click', closeLightbox);
  $('lightbox-backdrop').addEventListener('click', closeLightbox);
  $('lightbox-prev').addEventListener('click', () => navigateLightbox(-1));
  $('lightbox-next').addEventListener('click', () => navigateLightbox(1));
  $('lightbox-download').addEventListener('click', downloadCurrentLightboxPhoto);
  $('lightbox-delete').addEventListener('click', () => {
    const photo = state.filteredPhotos[state.lightboxIndex];
    if (photo) handleDeletePhoto(photo);
  });

  // Swipe no Lightbox (mobile)
  let touchStartX = 0;
  $('lightbox').addEventListener('touchstart', (e) => {
    touchStartX = e.changedTouches[0].clientX;
  }, { passive: true });
  $('lightbox').addEventListener('touchend', (e) => {
    const diff = e.changedTouches[0].clientX - touchStartX;
    if (Math.abs(diff) > 55) {
      navigateLightbox(diff > 0 ? -1 : 1);
    }
  }, { passive: true });

  // Slideshow / Modo Telão
  $('ss-prev').addEventListener('click', () => advanceSlideshow(-1));
  $('ss-next').addEventListener('click', () => advanceSlideshow(1));
  $('ss-playpause').addEventListener('click', () => {
    state.slideshow.playing = !state.slideshow.playing;
    $('ss-playpause').textContent = state.slideshow.playing ? '❚❚' : '▶';
    scheduleSlideshowNext();
  });
  $('ss-toggle-qr').addEventListener('click', () => {
    state.slideshow.showQr = !state.slideshow.showQr;
    updateSlideshowQr();
  });
  $('ss-fullscreen').addEventListener('click', () => {
    if (!document.fullscreenElement) {
      $('slideshow').requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  });
  $('ss-exit').addEventListener('click', closeSlideshow);

  // Atalhos de teclado globais
  document.addEventListener('keydown', (e) => {
    if (state.slideshow.open) {
      if (e.key === 'Escape') closeSlideshow();
      else if (e.key === 'ArrowRight') advanceSlideshow(1);
      else if (e.key === 'ArrowLeft') advanceSlideshow(-1);
      else if (e.key === ' ') {
        e.preventDefault();
        $('ss-playpause').click();
      } else if (e.key.toLowerCase() === 'q') {
        $('ss-toggle-qr').click();
      } else if (e.key.toLowerCase() === 'f') {
        $('ss-fullscreen').click();
      }
      return;
    }

    if (state.lightboxIndex >= 0) {
      if (e.key === 'Escape') closeLightbox();
      else if (e.key === 'ArrowRight') navigateLightbox(1);
      else if (e.key === 'ArrowLeft') navigateLightbox(-1);
      return;
    }

    if (e.key === 'Escape') {
      closeModal('modal-upload');
      closeModal('modal-organizer');
    }
  });

  // Painel do Organizador: Tabs
  document.querySelectorAll('.org-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchOrganizerTab(btn.dataset.tab));
  });

  // Aba 1: GitHub
  $('btn-toggle-token').addEventListener('click', () => {
    const inp = $('org-token');
    const isHidden = inp.type === 'password';
    inp.type = isHidden ? 'text' : 'password';
    $('btn-toggle-token').textContent = isHidden ? 'Ocultar' : 'Mostrar';
  });

  $('btn-test-save-github').addEventListener('click', handleTestAndSaveGitHub);

  $('btn-clear-token').addEventListener('click', () => {
    clearToken();
    state.token = '';
    $('org-token').value = '';
    setModeratorMode(false);
    updateAuthBadge();
    showToast('Token removido deste navegador.');
  });

  // Aba 2: QR Code & PIN
  document.querySelectorAll('input[name="qr-mode"]').forEach((r) => {
    r.addEventListener('change', refreshQrPreview);
  });
  $('org-public-url').addEventListener('input', refreshQrPreview);
  $('org-event-pin').addEventListener('input', refreshQrPreview);
  $('btn-enable-direct-post').addEventListener('click', handleEnableDirectPost);
  $('btn-encrypt-pin').addEventListener('click', handleEncryptAndSavePin);

  $('btn-copy-magic-link').addEventListener('click', async () => {
    const url = buildGuestShareUrl();
    try {
      await navigator.clipboard.writeText(url);
      showToast('🔗 Link copiado para a área de transferência!');
    } catch {
      window.prompt('Copie o link do mural:', url);
    }
  });

  $('btn-download-qr').addEventListener('click', () => {
    refreshQrPreview();
    const dataUrl = $('org-qr-canvas').toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = 'qrcode-mural-evento.png';
    a.click();
    showToast('📥 QR Code baixado!');
  });

  $('btn-download-table-card').addEventListener('click', () => {
    const ev = state.config.event;
    const mode = getQrMode();
    const dataUrl = createPrintableTableCard({
      subtitle: ev.subtitle,
      title: ev.title,
      date: ev.date,
      qrText: buildGuestShareUrl(),
      pinCode: mode === 'pin' ? $('org-event-pin').value.trim() : ''
    });
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = 'cartao-de-mesa-mural.png';
    a.click();
    showToast('🖨️ Cartão de mesa imprimível baixado (PNG em alta resolução)!');
  });

  // Aba 3: Personalizar
  document.querySelectorAll('.swatch').forEach((btn) => {
    btn.addEventListener('click', () => {
      const theme = btn.dataset.themeChoice;
      state.config.event.theme = theme;
      document.querySelectorAll('.swatch').forEach((s) => s.classList.toggle('active', s === btn));
      applyEventBranding();
    });
  });

  ['cfg-subtitle', 'cfg-title', 'cfg-date', 'cfg-location', 'cfg-welcome'].forEach((id) => {
    $(id).addEventListener('input', () => {
      collectEventFormIntoState();
    });
  });

  $('btn-save-config-github').addEventListener('click', handleSaveConfigToGitHub);
  $('btn-download-config').addEventListener('click', handleDownloadConfigJs);

  // Aba 4: Moderação
  $('toggle-moderator-mode').addEventListener('change', (e) => {
    setModeratorMode(e.target.checked);
  });
  $('btn-exit-moderator').addEventListener('click', () => setModeratorMode(false));
}

// ============================================================================
// Boot
// ============================================================================
async function init() {
  const hashResult = consumeMagicHashFromUrl();
  if (hashResult.unlocked) {
    state.token = getSavedToken();
  }

  // Se o mural estiver configurado para envio direto (sem PIN), desbloqueia automaticamente
  if (!state.token) {
    const autoToken = await tryDecryptAutoToken(state.config.auth);
    if (autoToken) {
      state.token = autoToken;
    }
  }

  applyEventBranding();
  bindEvents();
  loadGallery();

  if (hashResult.unlocked) {
    showToast('✨ Bem-vindo ao mural! Sua câmera já está liberada para publicar fotos.', false, 4800);
  } else if (hashResult.openAdmin) {
    openOrganizerModal('tab-github');
  }

  // Auto-refresh suave a cada 45s quando a aba está visível
  state.autoRefreshTimerId = setInterval(() => {
    if (!document.hidden && !state.slideshow.open) {
      loadGallery({ silent: true });
    }
  }, 45000);
}

init();
