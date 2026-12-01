const video = document.getElementById('video');
const playerZone = document.getElementById('player-zone');
const channelListEl = document.getElementById('channel-list');
const statusEl = document.getElementById('status');
const bufferInput = document.getElementById('buffer-sec');
const voiceBtn = document.getElementById('voice-btn');
const tvModeBtn = document.getElementById('tv-mode-btn');
const fullscreenBtn = document.getElementById('fullscreen-btn');
let hls = null;
// MODULE_SEARCH_CAT
let allChannels = []; // La liste complete non filtree
let channels = [];    // La liste affichee (filtree)
let currentCategory = 'all';
let searchQuery = '';
let currentIndex = -1;
let fullscreenTimer = null;
let zappingBuffer = '';
let zappingTimer = null;
let hlsRetryCount = 0;
const HLS_MAX_RETRY = 3;

function escapeHTML(str) {
  return String(str).replace(/[&<>'"]/g, tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag));
}
function setStatus(msg) { if (statusEl) statusEl.textContent = msg; }

// --- MODULE_2_PLAYER_ROBUST : Gestion Overlay ---
const playerOverlay = document.getElementById('player-overlay');
const overlayText = document.getElementById('overlay-text');

function showOverlay(text = 'Chargement...') {
  if (playerOverlay) {
    if (overlayText) overlayText.textContent = text;
    playerOverlay.classList.remove('hidden');
  }
}
function hideOverlay() {
  if (playerOverlay) playerOverlay.classList.add('hidden');
}



function enterPlayerFullscreen() {
  // 1. On tente de verrouiller l'orientation en paysage (si supporté)
  try {
    if (screen.orientation && screen.orientation.lock) {
      screen.orientation.lock('landscape').catch(() => {});
    }
  } catch(e) {}

  // 2. On passe en plein écran natif sur le conteneur
  const target = playerZone || video;
  if (target.requestFullscreen) {
    return target.requestFullscreen().catch(() => {
      document.body.classList.add('is-fullscreen');
    });
  } else if (target.webkitRequestFullscreen) {
    target.webkitRequestFullscreen();
  } else if (video.webkitEnterFullscreen) {
    video.webkitEnterFullscreen();
  } else {
    document.body.classList.add('is-fullscreen');
  }
  return Promise.resolve();
}

function exitPlayerFullscreen() {
  try {
    if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock();
  } catch(e) {}
  
  if (document.exitFullscreen) return document.exitFullscreen();
  if (document.webkitExitFullscreen) document.webkitExitFullscreen();
  document.body.classList.remove('is-fullscreen');
  return Promise.resolve();
}

function setTvMode(enabled) {
  document.body.classList.toggle('tv-mode', enabled);
  if (tvModeBtn) tvModeBtn.textContent = enabled ? '📱 Mode Tél' : '📺 Mode TV';
}
if (window.innerWidth >= 1200) setTvMode(true);
if (tvModeBtn) tvModeBtn.onclick = () => setTvMode(!document.body.classList.contains('tv-mode'));

if (fullscreenBtn) {
  fullscreenBtn.onclick = async () => {
    try {
      if (!document.fullscreenElement && !document.webkitFullscreenElement) await enterPlayerFullscreen();
      else await exitPlayerFullscreen();
    } catch (err) { setStatus(`Plein écran indisponible : ${err.message}`); }
  };
}

// ==========================================
// --- CONTRÔLES VIDÉO PERSONNALISÉS ---
// ==========================================
// Branchement Recherche & Catégories
const searchInput = document.getElementById('search-input');
const categorySelect = document.getElementById('category-select');
let searchDebounceTimer;

if (searchInput) {
  searchInput.addEventListener('input', (e) => {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      searchQuery = e.target.value.trim();
      applyFilters();
    }, 300); // Debounce de 300ms
  });
  // Empêcher la barre espace de faire play/pause pendant la saisie
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === ' ') e.stopPropagation();
  });
}

if (categorySelect) {
  categorySelect.addEventListener('change', (e) => {
    currentCategory = e.target.value;
    applyFilters();
  });
}

const customControls = document.getElementById('custom-video-controls');
const playPauseBtn = document.getElementById('play-pause-btn');
const muteBtn = document.getElementById('mute-btn');
const pipBtn = document.getElementById('pip-btn');
const ctrlFullscreenBtn = document.getElementById('ctrl-fullscreen-btn');
const prevChannelBtn = document.getElementById('prev-channel-btn');
const nextChannelBtn = document.getElementById('next-channel-btn');
let controlsHideTimer = null;

function showControls() {
  if (!customControls) return;
  customControls.classList.remove('hidden-controls');
  customControls.classList.add('show-controls');
  if (playerZone) {
    playerZone.classList.remove('zap-hidden');
    playerZone.classList.add('zap-visible');
  }
  if (controlsHideTimer) clearTimeout(controlsHideTimer);
  controlsHideTimer = setTimeout(hideControls, 3500);
}
function hideControls() {
  if (!customControls) return;
  customControls.classList.remove('show-controls');
  customControls.classList.add('hidden-controls');
  if (playerZone) {
    playerZone.classList.remove('zap-visible');
    playerZone.classList.add('zap-hidden');
  }
}
function toggleControls() {
  if (!customControls) return;
  if (customControls.classList.contains('show-controls')) hideControls();
  else showControls();
}
function updatePlayPauseIcon() { if (playPauseBtn) playPauseBtn.textContent = video.paused ? '\u25B6' : '\u23F8'; }
function updateMuteIcon() { if (muteBtn) muteBtn.textContent = video.muted ? '\uD83D\uDD07' : '\uD83D\uDD0A'; }

if (playPauseBtn) playPauseBtn.onclick = (e) => {
  e.stopPropagation();
  if (video.paused) video.play().catch(()=>{}); else video.pause();
  showControls();
};
if (muteBtn) muteBtn.onclick = (e) => {
  e.stopPropagation();
  video.muted = !video.muted;
  updateMuteIcon();
  showControls();
};
if (pipBtn) pipBtn.onclick = async (e) => {
  e.stopPropagation();
  try {
    if (document.pictureInPictureElement) await document.exitPictureInPicture();
    else if (document.pictureInPictureEnabled) await video.requestPictureInPicture();
    else setStatus('PiP non support\u00E9');
  } catch (err) { setStatus('PiP : ' + err.message); }
  showControls();
};
if (ctrlFullscreenBtn) ctrlFullscreenBtn.onclick = async (e) => {
  e.stopPropagation();
  try {
    if (!document.fullscreenElement && !document.webkitFullscreenElement && !document.body.classList.contains('is-fullscreen')) await enterPlayerFullscreen();
    else await exitPlayerFullscreen();
  } catch (err) { setStatus('Plein \u00E9cran : ' + err.message); }
  showControls();
};
if (prevChannelBtn) prevChannelBtn.onclick = (e) => {
  e.stopPropagation();
  if (channels.length) playChannel((currentIndex - 1 + channels.length) % channels.length);
};
if (nextChannelBtn) nextChannelBtn.onclick = (e) => {
  e.stopPropagation();
  if (channels.length) playChannel((currentIndex + 1) % channels.length);
};

video.addEventListener('play', () => { 
  updatePlayPauseIcon(); 
  showControls(); 
  hideOverlay(); 
});
video.addEventListener('playing', hideOverlay);
video.addEventListener('waiting', () => showOverlay('Mise en mémoire...'));

video.addEventListener('pause', () => { updatePlayPauseIcon(); showControls(); });
video.addEventListener('volumechange', updateMuteIcon);
video.addEventListener('loadeddata', updatePlayPauseIcon);

if (playerZone) {
  playerZone.addEventListener('click', (e) => {
    if (e.target.closest('button')) return;
    toggleControls();
  });
  playerZone.addEventListener('mousemove', showControls);
  playerZone.addEventListener('touchstart', showControls, { passive: true });
}

function parseM3U(content) {
  const lines = content.split(/\r?\n/);
  const parsed = [];
  let currentName = '';
  let currentGroup = 'Général';
  let currentTvgId = '';

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    
    if (line.startsWith('#EXTINF:')) {
      const commaIdx = line.lastIndexOf(',');
      currentName = commaIdx !== -1 ? line.slice(commaIdx + 1).trim() : 'Chaîne';
      
      // Extraction de la categorie (group-title)
      const groupMatch = line.match(/group-title="([^"]+)"/i);
      if (groupMatch && groupMatch[1]) {
        currentGroup = groupMatch[1].trim();
      } else {
        currentGroup = 'Général';
      }
      
      // Extraction du tvg-id pour l'EPG
      const tvgMatch = line.match(/tvg-id="([^"]+)"/i);
      currentTvgId = tvgMatch && tvgMatch[1] ? tvgMatch[1].trim() : '';
    } else if (!line.startsWith('#')) {
      parsed.push({ 
        name: currentName || `Chaîne ${parsed.length + 1}`, 
        url: line,
        group: currentGroup,
        tvgId: currentTvgId
      });
      currentName = '';
      currentGroup = 'Général';
    }
  }
  return parsed;
}

function applyFilters() {
  channels = allChannels.filter(ch => {
    const matchCategory = currentCategory === 'all' || ch.group === currentCategory;
    const matchSearch = ch.name.toLowerCase().includes(searchQuery.toLowerCase());
    return matchCategory && matchSearch;
  });
  renderChannels();
}

function updateCategories() {
  const select = document.getElementById('category-select');
  if (!select) return;
  
  const groups = [...new Set(allChannels.map(ch => ch.group))].filter(Boolean).sort();
  select.innerHTML = '<option value="all">Toutes les catégories</option>';
  
  groups.forEach(g => {
    const opt = document.createElement('option');
    opt.value = g;
    opt.textContent = g;
    select.appendChild(opt);
  });
}

function renderChannels() {
  if (!channelListEl) return;
  channelListEl.innerHTML = '';
  channels.forEach((ch, idx) => {
    const div = document.createElement('div');
    div.className = 'channel' + (idx === currentIndex ? ' active' : '');
    const name = document.createElement('span');
    name.textContent = `${idx + 1}. ${ch.name}`;
    const favorite = document.createElement('button');
    favorite.type = 'button';
    favorite.className = 'favorite-btn';
    favorite.textContent = IPTVStorage.getFavorites().some(item => item.url === ch.url) ? '★' : '☆';
    favorite.onclick = (e) => {
      e.stopPropagation();
      IPTVStorage.toggleFavorite(ch);
      renderChannels();
      if (document.getElementById('view-favorites').classList.contains('active')) renderFavoritesView();
    };
    div.appendChild(name); div.appendChild(favorite);
    div.onclick = () => playChannel(idx);
    channelListEl.appendChild(div);
  });
}

// --- MODULE_ZAP_OVERLAY : Gestion du bandeau ---
let zappingOverlayTimer = null;

function showZappingOverlay(name, number) {
  const overlay = document.getElementById('zapping-overlay');
  const numEl = document.getElementById('zapping-number');
  const nameEl = document.getElementById('zapping-name');
  
  if (!overlay || !numEl || !nameEl) return;
  
  numEl.textContent = number;
  nameEl.textContent = name;
  
  overlay.classList.remove('hidden');
  
  if (zappingOverlayTimer) clearTimeout(zappingOverlayTimer);
  zappingOverlayTimer = setTimeout(() => {
    overlay.classList.add('hidden');
  }, 3000); // Disparait apres 3 secondes
}

function playChannel(index, directChannel = null) {
  const ch = directChannel || channels[index];
  if (!ch) return;
  
  if (directChannel) {
    currentIndex = -1; // On n'est pas dans la liste Live
  } else {
    currentIndex = index;
  }
  showZappingOverlay(ch.name, index + 1); // Affichage du bandeau
  IPTVStorage.addHistory(ch);
  setStatus(`Chargement de : ${ch.name}...`);
  renderChannels();

  if (fullscreenTimer) clearTimeout(fullscreenTimer);
  // Plein écran automatique UNIQUEMENT si on est en mode TV (pas en mode Téléphone)
  if (document.body.classList.contains('tv-mode')) {
    fullscreenTimer = setTimeout(() => {
      const isFullscreen = !!(document.fullscreenElement || document.webkitFullscreenElement || document.body.classList.contains('is-fullscreen'));
      if (!isFullscreen) enterPlayerFullscreen().catch(() => {});
    }, 7000);
  }

  // MODULE_2_PLAYER_ROBUST
  showOverlay('Connexion au flux...');
  if (hls) { hls.destroy(); hls = null; }
  video.pause(); video.removeAttribute('src'); video.load();
  const bufferVal = bufferInput ? parseInt(bufferInput.value, 10) : 45;
  
  const proxiedUrl = `/proxy?url=${encodeURIComponent(ch.url)}`;

  if (video.canPlayType('application/vnd.apple.mpegurl')) {
    video.src = proxiedUrl;
    video.play().catch(e => {
      setStatus(`Erreur lecture : ${e.message}`);
      showOverlay('Erreur de lecture');
    });
  } else if (Hls.isSupported()) {
    hlsRetryCount = 0;
    hls = new Hls({ 
      maxBufferLength: bufferVal,
      maxMaxBufferLength: bufferVal * 1.5,
      capLevelToPlayerSize: true, // Ne télécharge pas de la 4K sur un écran de téléphone
      liveSyncDurationCount: 5, // Reste un peu plus en arrière pour absorber les coupures
      liveMaxLatencyDurationCount: 15,
      manifestLoadingMaxRetry: 10,
      levelLoadingMaxRetry: 10,
      fragLoadingMaxRetry: 10,
      fragLoadingRetryDelay: 1000,
      manifestLoadingTimeOut: 20000,
      levelLoadingTimeOut: 20000,
      fragLoadingTimeOut: 20000
    });
    hls.loadSource(proxiedUrl); hls.attachMedia(video);
    
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      hlsRetryCount = 0;
      video.play().catch(e => {
        setStatus(`Erreur lecture : ${e.message}`);
        showOverlay('Erreur de lecture');
      });
    });
    
    hls.on(Hls.Events.ERROR, (event, data) => {
      if (!data.fatal) return;
      console.warn('HLS fatal:', data.type, data.details);
      
      if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
        if (hlsRetryCount < HLS_MAX_RETRY) {
          hlsRetryCount++;
          const delay = hlsRetryCount * 2000; // 2s, 4s, 6s
          setStatus(`Reconnexion... (${hlsRetryCount}/${HLS_MAX_RETRY})`);
          showOverlay(`Reconnexion dans ${delay/1000}s... (${hlsRetryCount}/${HLS_MAX_RETRY})`);
          setTimeout(() => { 
            if (hls) {
              showOverlay('Nouvelle tentative...');
              hls.startLoad(); 
            }
          }, delay);
        } else {
          setStatus('Flux indisponible. Changement de chaîne impossible.');
          showOverlay('Flux indisponible');
        }
      } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
        if (hlsRetryCount < HLS_MAX_RETRY) {
          hlsRetryCount++;
          setStatus(`R\u00E9cup\u00E9ration... (${hlsRetryCount}/${HLS_MAX_RETRY})`);
          showOverlay(`R\u00E9cup\u00E9ration du flux... (${hlsRetryCount}/${HLS_MAX_RETRY})`);
          setTimeout(() => { 
            if (hls) hls.recoverMediaError(); 
          }, 1500);
        } else {
          setStatus('Flux corrompu.');
          showOverlay('Flux corrompu');
        }
      } else {
        setStatus(`Erreur fatale : ${data.details}`);
        showOverlay('Erreur fatale');
      }
    });
  } else { 
    setStatus("HLS non supporté."); 
    showOverlay("Format non supporté");
  }
}

async function loadPlaylistFromUrl(url) {
  if (!url) return;
  setStatus('Téléchargement de la playlist...');
  try {
    const res = await fetch(`/proxy?url=${encodeURIComponent(url)}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    allChannels = parseM3U(text);
    updateCategories();
    applyFilters();
    setStatus(`${channels.length} chaîne(s) chargée(s).`);
    IPTVStorage.setPlaylistUrl(url);
  } catch (err) { setStatus(`Échec chargement playlist : ${err.message}`); }
}

function renderHomeView() {
  const container = document.getElementById('view-home');
  if (!container) return;
  const history = IPTVStorage.getHistory();
  if (history.length === 0) {
    container.innerHTML = '<div class="empty-state"><h2>Bienvenue sur IPTV Premium</h2><p>Vos chaînes récemment regardées apparaîtront ici.</p></div>';
    return;
  }
  let html = '<div class="home-content"><h3 class="section-title">Reprendre la lecture</h3><div class="history-grid">';
  history.forEach(ch => {
    html += `<div class="history-card" data-url="${escapeHTML(ch.url)}"><div class="history-icon">📺</div><div class="history-name">${escapeHTML(ch.name)}</div></div>`;
  });
  html += '</div></div>';
  container.innerHTML = html;
  container.querySelectorAll('.history-card').forEach(el => {
    el.onclick = () => {
      const url = el.getAttribute('data-url');
      const index = channels.findIndex(c => c.url === url);
      if (index !== -1) { playChannel(index); document.querySelector('.nav-item[data-target="live"]').click(); }
      else setStatus('Chaîne introuvable.');
    };
  });
}

function renderFavoritesView() {
  const container = document.getElementById('view-favorites');
  if (!container) return;
  const favorites = IPTVStorage.getFavorites();
  if (favorites.length === 0) {
    container.innerHTML = `<div class="empty-state"><h2>⭐ Aucun favori</h2><p>Appuyez sur l'étoile ☆ d'une chaîne pour l'ajouter.</p></div>`;
    return;
  }
  let html = '<div class="favorites-list">';
  favorites.forEach(ch => {
    html += `<div class="channel" data-url="${escapeHTML(ch.url)}"><span>${escapeHTML(ch.name)}</span><button class="favorite-btn">★</button></div>`;
  });
  html += '</div>';
  container.innerHTML = html;
  container.querySelectorAll('.channel').forEach(el => {
    el.onclick = (e) => {
      e.stopPropagation();
      const url = el.getAttribute('data-url');
      const index = channels.findIndex(c => c.url === url);
      if (index !== -1) { playChannel(index); document.querySelector('.nav-item[data-target="live"]').click(); }
      else setStatus("Chaîne introuvable.");
    };
  });
}



// ==========================================
// --- IMPORT PLAYLIST (URL + fichier local) ---
// ==========================================
const loadUrlBtn = document.getElementById('load-url-btn');
const m3uUrlInput = document.getElementById('m3u-url');
const m3uFileInput = document.getElementById('m3u-file');
const playlistFeedbackEl = document.getElementById('playlist-feedback');

function setPlaylistFeedback(msg, isError) {
  if (!playlistFeedbackEl) return;
  playlistFeedbackEl.textContent = msg;
  playlistFeedbackEl.style.color = isError ? '#f87171' : '#4ade80';
}

async function handleLoadUrlClick() {
  const url = (m3uUrlInput && m3uUrlInput.value || '').trim();
  if (!url) { setPlaylistFeedback('Colle d abord une URL .m3u ou .m3u8.', true); return; }
  setPlaylistFeedback('Telechargement en cours...', false);
  setStatus('Telechargement de la playlist...');
  try {
    const res = await fetch('/proxy?url=' + encodeURIComponent(url));
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const text = await res.text();
    const parsed = parseM3U(text);
    if (!parsed.length) throw new Error('Aucune chaine trouvee dans le fichier');
    allChannels = parsed;
    updateCategories();
    applyFilters();
    setStatus(parsed.length + ' chaine(s) chargee(s).');
    setPlaylistFeedback('OK ' + parsed.length + ' chaine(s) chargee(s).', false);
    try { IPTVStorage.setPlaylistUrl(url); } catch(e) {}
  } catch (err) {
    const msg = 'Echec : ' + err.message;
    setStatus(msg);
    setPlaylistFeedback(msg, true);
  }
}

function handleFileImport(ev) {
  const file = ev.target.files && ev.target.files[0];
  if (!file) return;
  setPlaylistFeedback('Lecture du fichier...', false);
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const parsed = parseM3U(e.target.result);
      if (!parsed.length) throw new Error('Aucune chaine trouvee');
      allChannels = parsed;
      updateCategories();
      applyFilters();
      setStatus(parsed.length + ' chaine(s) chargee(s).');
      setPlaylistFeedback('OK ' + parsed.length + ' chaine(s) chargee(s).', false);
    } catch (err) {
      setPlaylistFeedback('Fichier invalide : ' + err.message, true);
    }
  };
  reader.onerror = () => setPlaylistFeedback('Erreur lecture fichier', true);
  reader.readAsText(file);
}

if (loadUrlBtn) loadUrlBtn.onclick = handleLoadUrlClick;
if (m3uUrlInput) {
  m3uUrlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); handleLoadUrlClick(); }
  });
}
if (m3uFileInput) m3uFileInput.onchange = handleFileImport;

// Reprise automatique de la playlist sauvegardee au demarrage
document.addEventListener('DOMContentLoaded', () => {
  try {
    const saved = IPTVStorage.getPlaylistUrl && IPTVStorage.getPlaylistUrl();
    if (saved) {
      if (m3uUrlInput) m3uUrlInput.value = saved;
      loadPlaylistFromUrl(saved);
    }
  } catch(e) {}
});

// ==========================================
// --- OUVERTURE / FERMETURE MODALE PARAMETRES ---
// ==========================================
const settingsModal = document.getElementById('settings-modal');
const openSettingsBtn = document.getElementById('open-settings-btn');
const navSettingsBtn = document.getElementById('nav-settings-btn');
const closeSettingsBtn = document.getElementById('close-settings-btn');

function openSettings() {
  if (settingsModal) settingsModal.classList.remove('hidden');
}
function closeSettings() {
  if (settingsModal) settingsModal.classList.add('hidden');
}

if (openSettingsBtn) openSettingsBtn.onclick = openSettings;
if (navSettingsBtn) navSettingsBtn.onclick = openSettings;
if (closeSettingsBtn) closeSettingsBtn.onclick = closeSettings;

if (settingsModal) {
  settingsModal.addEventListener('click', (e) => {
    if (e.target === settingsModal) closeSettings();
  });
}



// --- MODULE_EPG : Gestion du Guide TV ---
const epgModal = document.getElementById('epg-modal');
const closeEpgBtn = document.getElementById('close-epg-btn');
const epgListEl = document.getElementById('epg-list');
const epgChannelNameEl = document.getElementById('epg-channel-name');
const epgBtn = document.getElementById('epg-btn');

// On garde en memoire l'URL XMLTV de base
let epgBaseUrl = '';

function getEpgUrlFromPlaylist(playlistUrl) {
  try {
    const url = new URL(playlistUrl);
    // Si c'est du Xtream Codes, on remplace get.php par xmltv.php
    if (url.pathname.includes('/get.php')) {
      url.pathname = url.pathname.replace('/get.php', '/xmltv.php');
      url.searchParams.delete('type');
      url.searchParams.delete('output');
      return url.toString();
    }
  } catch(e) {}
  return '';
}

async function loadEPG(channel) {
  epgChannelNameEl.textContent = channel.name;
  epgListEl.innerHTML = '<p style="text-align: center; color: var(--muted);">Chargement des programmes...</p>';
  epgModal.classList.remove('hidden');

  if (!channel.tvgId) {
    epgListEl.innerHTML = '<p style="text-align: center; color: #f87171;">Aucun identifiant EPG (tvg-id) pour cette chaîne.</p>';
    return;
  }

  if (!epgBaseUrl) {
    const playlistUrl = IPTVStorage.getPlaylistUrl ? IPTVStorage.getPlaylistUrl() : '';
    epgBaseUrl = getEpgUrlFromPlaylist(playlistUrl);
  }

  if (!epgBaseUrl) {
    epgListEl.innerHTML = '<p style="text-align: center; color: #f87171;">URL EPG introuvable. (Pas Xtream Codes)</p>';
    return;
  }

  try {
    // On passe par le proxy pour eviter les erreurs CORS
    const res = await fetch('/proxy?url=' + encodeURIComponent(epgBaseUrl));
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const xmlText = await res.text();
    
    // Parsing du XML
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(xmlText, "text/xml");
    
    // Trouver les programmes pour ce tvg-id
    const programmes = xmlDoc.querySelectorAll(`programme[channel="${channel.tvgId}"]`);
    
    if (programmes.length === 0) {
      epgListEl.innerHTML = '<p style="text-align: center; color: var(--muted);">Aucun programme trouvé pour cette chaîne.</p>';
      return;
    }

    // Trier par heure de debut
    const progArray = Array.from(programmes).sort((a, b) => {
      return new Date(a.getAttribute('start')) - new Date(b.getAttribute('start'));
    });

    const now = new Date();
    let html = '';
    let foundCurrent = false;

    progArray.forEach(prog => {
      const startStr = prog.getAttribute('start');
      const stopStr = prog.getAttribute('stop');
      const title = prog.querySelector('title') ? prog.querySelector('title').textContent : 'Sans titre';
      const desc = prog.querySelector('desc') ? prog.querySelector('desc').textContent : '';
      
      // Formatage de l'heure (ex: 20231125T201500 +0000 -> 20:15)
      const formatTime = (str) => {
        if (!str) return '';
        const h = str.substring(9, 11);
        const m = str.substring(11, 13);
        return `${h}:${m}`;
      };
      
      const startTime = formatTime(startStr);
      const stopTime = formatTime(stopStr);
      
      // On ne garde que les programmes recents et a venir
      const startDate = new Date(startStr.substring(0, 4) + '-' + startStr.substring(4, 6) + '-' + startStr.substring(6, 8) + 'T' + startStr.substring(9, 11) + ':' + startStr.substring(11, 13) + ':' + startStr.substring(13, 15));
      
      if (startDate < new Date(now.getTime() - 3600000)) return; // Ignorer le passe lointain

      const isNow = startDate <= now && (!stopStr || new Date(stopStr.substring(0, 4) + '-' + stopStr.substring(4, 6) + '-' + stopStr.substring(6, 8) + 'T' + stopStr.substring(9, 11) + ':' + stopStr.substring(11, 13) + ':' + stopStr.substring(13, 15)) > now);
      
      if (isNow && !foundCurrent) {
        html += `<div style="padding: 8px; text-align: center; background: rgba(59, 130, 246, 0.2); color: #3b82f6; font-weight: bold; font-size: 12px;">EN COURS</div>`;
        foundCurrent = true;
      }

      html += `<div class="epg-program">
        <div class="epg-time">${startTime}</div>
        <div class="epg-info">
          <div class="epg-title">${title}</div>
          ${desc ? `<div class="epg-desc">${desc}</div>` : ''}
        </div>
      </div>`;
    });

    if (!html) {
      epgListEl.innerHTML = '<p style="text-align: center; color: var(--muted);">Aucun programme à venir.</p>';
    } else {
      epgListEl.innerHTML = html;
    }

  } catch (err) {
    console.error('Erreur EPG:', err);
    epgListEl.innerHTML = `<p style="text-align: center; color: #f87171;">Erreur lors du chargement de l'EPG.<br><small>${err.message}</small></p>`;
  }
}

if (epgBtn) {
  epgBtn.onclick = (e) => {
    e.stopPropagation();
    if (channels[currentIndex]) loadEPG(channels[currentIndex]);
    showControls();
  };
}
if (closeEpgBtn) closeEpgBtn.onclick = () => epgModal.classList.add('hidden');



// ==========================================
// --- MODULE_VOD_JS : GESTION FILMS & SERIES ---
// Gestion de l'onglet VOD dans la navigation
document.addEventListener('click', (e) => {
  const navItem = e.target.closest('.nav-item');
  if (navItem && navItem.getAttribute('data-target') === 'vod') {
    document.querySelectorAll('.view').forEach(v => v.classList.add('hidden'));
    document.getElementById('view-vod').classList.remove('hidden');
    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
    navItem.classList.add('active');
    // On force le focus sur la recherche VOD
    setTimeout(() => {
      const search = document.getElementById('vod-search-input');
      if (search) setFocus(search);
    }, 100);
  }
});

// ==========================================
let vodChannels = [];

function renderVodChannels() {
  const listEl = document.getElementById('vod-list');
  if (!listEl) return;
  
  listEl.innerHTML = '';
  if (vodChannels.length === 0) {
    listEl.innerHTML = '<div class="empty-state" style="grid-column: 1/-1;"><h2>🎬 Aucun film ou série</h2><p>Chargez une playlist VOD dans les paramètres.</p></div>';
    return;
  }

  vodChannels.forEach((ch, idx) => {
    const div = document.createElement('div');
    div.className = 'channel';
    div.textContent = ch.name;
    div.onclick = () => playChannel(-1, ch); // -1 car ce n'est pas la liste Live
    listEl.appendChild(div);
  });
}

async function loadVodFromUrl(url) {
  if (!url) return;
  setPlaylistFeedback('Téléchargement VOD en cours...', false);
  try {
    const res = await fetch(`/proxy?url=${encodeURIComponent(url)}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    vodChannels = parseM3U(text);
    renderVodChannels();
    setPlaylistFeedback(`OK ${vodChannels.length} film(s)/série(s) chargé(s).`, false);
    localStorage.setItem('iptv_vod_url', url);
  } catch (err) {
    setPlaylistFeedback(`Échec VOD : ${err.message}`, true);
  }
}

// Branchement des événements VOD
document.addEventListener('DOMContentLoaded', () => {
  const loadVodBtn = document.getElementById('load-vod-btn');
  const vodUrlInput = document.getElementById('vod-url');
  const vodSearchInput = document.getElementById('vod-search-input');

  if (loadVodBtn && vodUrlInput) {
    loadVodBtn.onclick = () => loadVodFromUrl(vodUrlInput.value.trim());
  }

  if (vodSearchInput) {
    vodSearchInput.addEventListener('input', (e) => {
      const query = e.target.value.toLowerCase();
      const allVod = parseM3U(localStorage.getItem('iptv_vod_cache') || '');
      // Note: pour simplifier, on ne refait pas le filtre complet ici, on utilise une approche basique
      // On filtrera directement dans le DOM pour la rapidité
      const cards = document.querySelectorAll('#vod-list .channel');
      cards.forEach(card => {
        card.style.display = card.textContent.toLowerCase().includes(query) ? '' : 'none';
      });
    });
  }

  // Reprise auto de la VOD au démarrage
  const savedVod = localStorage.getItem('iptv_vod_url');
  if (savedVod) {
    if (vodUrlInput) vodUrlInput.value = savedVod;
    loadVodFromUrl(savedVod);
  }
});

// ==========================================
// --- MODULE_PIN_JS : LOGIQUE DE VERROUILLAGE ---
// ==========================================
let enteredPin = '';
const CORRECT_PIN = '0000'; // <--- CODE ICI

function updatePinDisplay() {
  for (let i = 0; i < 4; i++) {
    const dot = document.getElementById('pin-dot-' + i);
    if (dot) {
      if (i < enteredPin.length) dot.classList.add('filled');
      else dot.classList.remove('filled');
    }
  }
}

window.pinInput = function(digit) {
  if (enteredPin.length < 4) {
    enteredPin += digit;
    updatePinDisplay();
    document.getElementById('pin-error').textContent = '';
    if (enteredPin.length === 4) setTimeout(window.pinSubmit, 300);
  }
};

window.pinDelete = function() {
  enteredPin = enteredPin.slice(0, -1);
  updatePinDisplay();
};

window.pinSubmit = function() {
  if (enteredPin === CORRECT_PIN) {
    localStorage.setItem('iptv_auth', 'true');
    const modal = document.getElementById('pin-modal');
    if (modal) modal.classList.add('hidden');
    enteredPin = '';
    updatePinDisplay();
  } else {
    document.getElementById('pin-error').textContent = 'Code incorrect';
    enteredPin = '';
    updatePinDisplay();
  }
};

function checkAuth() {
  const isAuth = localStorage.getItem('iptv_auth');
  const modal = document.getElementById('pin-modal');
  if (!modal) return;

  if (isAuth === 'true') {
    modal.classList.add('hidden');
  } else {
    modal.classList.remove('hidden');
    setTimeout(() => {
      const firstBtn = document.querySelector('.pin-btn');
      if (firstBtn) setFocus(firstBtn);
    }, 500);
  }
}

// Gestion du clavier physique (télécommande)
document.addEventListener('keydown', (e) => {
  const modal = document.getElementById('pin-modal');
  if (!modal || modal.classList.contains('hidden')) return;

  if (e.key >= '0' && e.key <= '9') {
    e.preventDefault();
    window.pinInput(e.key);
  } else if (e.key === 'Backspace' || e.key === 'Delete') {
    e.preventDefault();
    window.pinDelete();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    window.pinSubmit();
  }
}, true);

// Lancer la vérification au démarrage
window.addEventListener('load', checkAuth);

// Ajouter un bouton de déconnexion dans les paramètres
const settingsBody = document.querySelector('#settings-modal .modal-body');
if (settingsBody && !document.getElementById('logout-btn')) {
  const logoutBtn = document.createElement('button');
  logoutBtn.id = 'logout-btn';
  logoutBtn.textContent = '🔒 Verrouiller l\'application';
  logoutBtn.style.cssText = 'background: #ef4444; color: white; margin-top: 20px; width: 100%; padding: 12px; border-radius: 8px; border: none; font-weight: bold; cursor: pointer;';
  logoutBtn.onclick = () => {
    localStorage.removeItem('iptv_auth');
    window.location.reload();
  };
  settingsBody.appendChild(logoutBtn);
}
// ==========================================

// ==========================================
// --- MODULE_1_TV_NAV : MOTEUR DE NAVIGATION ---
// ==========================================
let currentFocusedElement = null;

function getFocusableElements() {
  const selectors = 'button, .channel, .history-card, .nav-item, input, .favorite-btn';
  return Array.from(document.querySelectorAll(selectors)).filter(el => {
    return el.offsetWidth > 0 && el.offsetHeight > 0 && !el.disabled && !el.closest('.hidden');
  });
}

function setFocus(el) {
  if (!el) return;
  if (currentFocusedElement) currentFocusedElement.classList.remove('tv-focus');
  currentFocusedElement = el;
  currentFocusedElement.classList.add('tv-focus');
  currentFocusedElement.focus();
  currentFocusedElement.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function moveFocus(direction) {
  const elements = getFocusableElements();
  if (elements.length === 0) return;
  
  if (!currentFocusedElement) {
    setFocus(elements[0]);
    return;
  }

  const currentRect = currentFocusedElement.getBoundingClientRect();
  let bestMatch = null;
  let maxScore = -Infinity;

  elements.forEach(el => {
    if (el === currentFocusedElement) return;
    const rect = el.getBoundingClientRect();
    const dx = (rect.left + rect.width / 2) - (currentRect.left + currentRect.width / 2);
    const dy = (rect.top + rect.height / 2) - (currentRect.top + currentRect.height / 2);
    
    let isInDirection = false;
    let primaryDist = 0;
    let secondaryDist = 0;

    if (direction === 'ArrowRight') {
      isInDirection = dx > 5;
      primaryDist = dx;
      secondaryDist = Math.abs(dy);
    } else if (direction === 'ArrowLeft') {
      isInDirection = dx < -5;
      primaryDist = Math.abs(dx);
      secondaryDist = Math.abs(dy);
    } else if (direction === 'ArrowDown') {
      isInDirection = dy > 5;
      primaryDist = dy;
      secondaryDist = Math.abs(dx);
    } else if (direction === 'ArrowUp') {
      isInDirection = dy < -5;
      primaryDist = Math.abs(dy);
      secondaryDist = Math.abs(dx);
    }

    if (isInDirection) {
      // Score : on privilégie la direction principale, puis on pénalise l'écart perpendiculaire
      let score = primaryDist + (secondaryDist * 2);
      if (score < maxScore || maxScore === -Infinity) {
        maxScore = score;
        bestMatch = el;
      }
    }
  });

  if (bestMatch) setFocus(bestMatch);
}

// Écouteur de touche dédié à la navigation (priorité haute)
document.addEventListener('keydown', (e) => {
  const tag = (e.target && e.target.tagName || '').toLowerCase();
  if (tag === 'input' && e.key !== 'Enter') return; // Laisse le clavier virtuel gérer
  
  const list = document.getElementById('channel-list');
  const listIsOpen = list && list.classList.contains('open');
  const isFullscreen = !!(document.fullscreenElement || document.webkitFullscreenElement || document.body.classList.contains('is-fullscreen'));
  const modal = document.getElementById('settings-modal');
  const modalIsOpen = modal && !modal.classList.contains('hidden');
  const nav = document.getElementById('bottom-nav');

  // On active le focus si on est dans un menu ou si aucune vidéo ne joue
  const isPlaying = video.src && !video.paused;
  const shouldNavigate = listIsOpen || modalIsOpen || !isPlaying || document.activeElement !== document.body;

  if (shouldNavigate && ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
    // Si on est en plein écran, on ne navigue pas (on laisse le zapping/volume)
    if (isFullscreen && !listIsOpen && !modalIsOpen) return;
    
    e.preventDefault();
    e.stopPropagation();
    moveFocus(e.key);
    return;
  }

  // Touche OK / Enter pour valider
  if (shouldNavigate && (e.key === 'Enter' || e.key === 'OK')) {
    if (document.activeElement && document.activeElement.classList.contains('tv-focus')) {
      e.preventDefault();
      e.stopPropagation();
      document.activeElement.click();
      return;
    }
  }
}, true); // true = capture phase (intercepte avant les autres)

// Initialiser le focus sur le premier élément au chargement
window.addEventListener('load', () => {
  setTimeout(() => {
    const els = getFocusableElements();
    if (els.length > 0) setFocus(els[0]);
  }, 500);
});

// ==========================================
// ==========================================
// --- LOGIQUE TÉLÉCOMMANDE DÉCODEUR TV ---
// ==========================================

// === DEBUG TELECOMMANDE (affiche la touche en haut a droite, temporaire) ===
if (!document.getElementById('debug-key-overlay')) {
  const dbg = document.createElement('div');
  dbg.id = 'debug-key-overlay';
  dbg.style.cssText = 'position:fixed;top:8px;right:8px;background:rgba(0,0,0,0.88);color:#4ade80;font-size:15px;font-weight:bold;padding:8px 14px;border-radius:8px;z-index:99999;font-family:monospace;pointer-events:none;display:none;';
  dbg.textContent = '';
  document.body.appendChild(dbg);
}

document.addEventListener('keydown', (e) => {
  const dbg = document.getElementById('debug-key-overlay');
  if (!dbg) return;
  const tag = (e.target && e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
  dbg.textContent = 'KEY: "' + e.key + '" | code=' + e.keyCode;
  dbg.style.display = 'block';
  console.log('[DEBUG KEY] key=' + e.key + ' keyCode=' + e.keyCode + ' code=' + e.code);
  if (window.__debugKeyTimer) clearTimeout(window.__debugKeyTimer);
  window.__debugKeyTimer = setTimeout(() => { dbg.style.display = 'none'; }, 6000);
}, true);


document.addEventListener('keydown', (e) => {
  // Si l'app n'est pas active, on laisse la TV gérer
  if (!document.hasFocus()) return;

  const tag = (e.target && e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

  const list = document.getElementById('channel-list');
  const listIsOpen = list && list.classList.contains('open');
  const isFullscreen = !!(document.fullscreenElement || document.webkitFullscreenElement || document.body.classList.contains('is-fullscreen'));
  const modal = document.getElementById('settings-modal');
  const modalIsOpen = modal && !modal.classList.contains('hidden');

  // --- 1. ZAPPING NUMÉRIQUE (0 à 9) ---
  if (e.key >= '0' && e.key <= '9') {
    e.preventDefault();
    zappingBuffer += e.key;
    setStatus(`Zapping : ${zappingBuffer}`);
    if (zappingTimer) clearTimeout(zappingTimer);
    zappingTimer = setTimeout(() => {
      const num = parseInt(zappingBuffer, 10);
      if (!isNaN(num) && num > 0 && num <= channels.length) playChannel(num - 1);
      else setStatus(`Chaîne ${zappingBuffer} introuvable`);
      zappingBuffer = '';
    }, 1500);
    return;
  }

  // --- 2. BOUTON BACK (Retour) ---
  if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'GoBack' || e.keyCode === 27 || e.keyCode === 8 || e.keyCode === 461) {
    e.preventDefault();
    if (modalIsOpen) { modal.classList.add('hidden'); return; }
    if (listIsOpen) { list.classList.remove('open'); return; }
    if (isFullscreen) { exitPlayerFullscreen().catch(() => {}); return; }
    return;
  }

  // --- 3. BOUTON EXIT ---
  if (e.key === 'Exit' || e.keyCode === 174) {
    e.preventDefault();
    if (hls) { hls.destroy(); hls = null; }
    video.pause(); video.removeAttribute('src'); video.load();
    setStatus('Lecture arrêtée.');
    if (isFullscreen) exitPlayerFullscreen().catch(() => {});
    return;
  }

  // --- 4. BOUTON CH.LIST / LISTE (elargi) ---
  const listKeys = ['ChannelList', 'List', 'Guide', 'Menu', 'Info', 'TV', 'l', 'c', 'g', 'i', 'm', 't'];
  const listCodes = [76, 67, 71, 73, 77, 82, 84, 403, 427, 447, 448, 457, 461, 1019];
  const pressedKey = (e.key || '').toLowerCase();
  if (listKeys.includes(e.key) || listKeys.includes(pressedKey) || listCodes.includes(e.keyCode)) {
    e.preventDefault();
    if (list) {
      list.classList.toggle('open');
      if (list.classList.contains('open')) {
        const active = list.querySelector('.channel.active') || list.querySelector('.channel');
        if (active) { active.focus(); active.scrollIntoView({ block: 'nearest' }); }
      }
    }
    return;
  }

  // --- 5. BOUTON PARAMÈTRES ---
  if (e.key === 'Settings' || e.keyCode === 179) { // Code fréquent pour la touche engrenage
    e.preventDefault();
    if (modal) modal.classList.remove('hidden');
    return;
  }

  // --- 5b. TOUCHE INFO / GUIDE (EPG) ---
  if (e.key === 'Info' || e.key === 'Guide' || e.keyCode === 457 || e.keyCode === 458) {
    e.preventDefault();
    if (channels[currentIndex]) loadEPG(channels[currentIndex]);
    return;
  }

  // --- 6. NAVIGATION DANS LA LISTE (Flèches) ---
  if (listIsOpen) {
    const channelEls = Array.from(list.querySelectorAll('.channel'));
    const currentIndex = channelEls.indexOf(document.activeElement);

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      let nextIndex = e.key === 'ArrowDown' ? currentIndex + 1 : currentIndex - 1;
      if (nextIndex >= channelEls.length) nextIndex = 0;
      if (nextIndex < 0) nextIndex = channelEls.length - 1;
      channelEls[nextIndex].focus();
      channelEls[nextIndex].scrollIntoView({ block: 'nearest' });
      return;
    }
    if (e.key === 'Enter' || e.keyCode === 13) {
      e.preventDefault();
      if (document.activeElement && document.activeElement.classList.contains('channel')) {
        document.activeElement.click();
        list.classList.remove('open');
      }
      return;
    }
  }

  // --- 7. CHANGEMENT DE CHAÎNE (CH+ / CH- ou Flèches si liste fermée) ---
  // __ch_codes_widened : codes CH+ / CH- elargis (Hisense, LG, Samsung, Philips)
  const nextCodes = [176, 34, 427, 428, 458, 459, 461, 494, 1013];
  if (e.key === 'PageDown' || e.key === 'MediaTrackNext' || e.key === 'ChannelDown' || nextCodes.includes(e.keyCode) || (e.key === 'ArrowDown' && !listIsOpen)) {
    e.preventDefault();
    playChannel((currentIndex + 1) % channels.length);
    return;
  }
  const prevCodes = [177, 33, 425, 426, 456, 457, 460, 493, 1012];
  if (e.key === 'PageUp' || e.key === 'MediaTrackPrevious' || e.key === 'ChannelUp' || prevCodes.includes(e.keyCode) || (e.key === 'ArrowUp' && !listIsOpen)) {
    e.preventDefault();
    playChannel((currentIndex - 1 + channels.length) % channels.length);
    return;
  }

  // --- 8. VOLUME (+ / -) ---
  if (e.key === 'AudioVolumeUp' || e.keyCode === 175 || e.key === '+' || (e.key === 'ArrowRight' && !listIsOpen)) {
    e.preventDefault();
    video.volume = Math.min(1, video.volume + 0.1);
    setStatus(`Volume : ${Math.round(video.volume * 100)}%`);
    return;
  }
  if (e.key === 'AudioVolumeDown' || e.keyCode === 174 || e.key === '-' || (e.key === 'ArrowLeft' && !listIsOpen)) {
    e.preventDefault();
    video.volume = Math.max(0, video.volume - 0.1);
    setStatus(`Volume : ${Math.round(video.volume * 100)}%`);
    return;
  }

  // --- 9. BOUTON OK (Plein écran ou Pause) ---
  if (e.key === 'Enter' || e.keyCode === 13) {
    if (!modalIsOpen && !listIsOpen) {
      e.preventDefault();
      if (!isFullscreen) {
        if (typeof enterPlayerFullscreen === 'function') enterPlayerFullscreen().catch(() => {});
      } else {
        // En plein écran, OK met en pause/reprend
        if (video.paused) video.play().catch(()=>{});
        else video.pause();
      }
      return;
    }
  }

  // --- 10. LECTURE / PAUSE ---
  if (e.key === 'MediaPlayPause' || e.key === ' ' || e.keyCode === 179) {
    e.preventDefault();
    if (video.paused) video.play().catch(()=>{});
    else video.pause();
    return;
  }
});
