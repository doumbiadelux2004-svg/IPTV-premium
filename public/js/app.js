const video = document.getElementById('video');
const playerZone = document.getElementById('player-zone');
const channelListEl = document.getElementById('channel-list');
const statusEl = document.getElementById('status');
const bufferInput = document.getElementById('buffer-sec');
const voiceBtn = document.getElementById('voice-btn');
const tvModeBtn = document.getElementById('tv-mode-btn');
const fullscreenBtn = document.getElementById('fullscreen-btn');
let hls = null;
let channels = [];
let currentIndex = -1;
let fullscreenTimer = null;
let zappingBuffer = '';
let zappingTimer = null;

function escapeHTML(str) {
  return String(str).replace(/[&<>'"]/g, tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag));
}
function setStatus(msg) { if (statusEl) statusEl.textContent = msg; }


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

function parseM3U(content) {
  const lines = content.split(/\r?\n/);
  const parsed = [];
  let currentName = '';
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF:')) {
      const commaIdx = line.lastIndexOf(',');
      currentName = commaIdx !== -1 ? line.slice(commaIdx + 1).trim() : 'Chaîne';
    } else if (!line.startsWith('#')) {
      parsed.push({ name: currentName || `Chaîne ${parsed.length + 1}`, url: line });
      currentName = '';
    }
  }
  return parsed;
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

function playChannel(index) {
  if (!channels[index]) return;
  currentIndex = index;
  const ch = channels[index];
  IPTVStorage.addHistory(ch);
  setStatus(`Chargement de : ${ch.name}...`);
  renderChannels();

  if (fullscreenTimer) clearTimeout(fullscreenTimer);
  fullscreenTimer = setTimeout(() => {
    const isFullscreen = !!(document.fullscreenElement || document.webkitFullscreenElement || document.body.classList.contains('is-fullscreen'));
    if (!isFullscreen) enterPlayerFullscreen().catch(() => {});
  }, 7000);

  if (hls) { hls.destroy(); hls = null; }
  video.pause(); video.removeAttribute('src'); video.load();
  const bufferVal = bufferInput ? parseInt(bufferInput.value, 10) : 45;
  
  const proxiedUrl = `/proxy?url=${encodeURIComponent(ch.url)}`;

  if (video.canPlayType('application/vnd.apple.mpegurl')) {
    video.src = proxiedUrl;
    video.play().catch(e => setStatus(`Erreur lecture : ${e.message}`));
  } else if (Hls.isSupported()) {
    hls = new Hls({ maxBufferLength: bufferVal });
    hls.loadSource(proxiedUrl); hls.attachMedia(video);
    hls.on(Hls.Events.MANIFEST_PARSED, () => video.play().catch(e => setStatus(`Erreur lecture : ${e.message}`)));
    hls.on(Hls.Events.ERROR, (event, data) => {
      if (data.fatal) {
        setStatus(`Erreur flux (${data.type}) : ${data.details}`);
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) hls.startLoad();
      }
    });
  } else { setStatus("HLS non supporté."); }
}

async function loadPlaylistFromUrl(url) {
  if (!url) return;
  setStatus('Téléchargement de la playlist...');
  try {
    const res = await fetch(`/proxy?url=${encodeURIComponent(url)}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    channels = parseM3U(text);
    renderChannels();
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

// --- LOGIQUE TÉLÉCOMMANDE ---
document.addEventListener('keydown', (e) => {
  if (!document.hasFocus()) return;
  const tag = (e.target && e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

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
  }

  const key = e.key ? e.key.toLowerCase() : '';
  if (e.key === 'ChannelList' || e.key === 'List' || key === 'l' || key === 'c' || e.keyCode === 76 || e.keyCode === 67 || e.keyCode === 1019) {
    e.preventDefault();
    const list = document.getElementById('channel-list');
    if (list) {
      list.classList.toggle('open');
      if (list.classList.contains('open')) {
        const firstChannel = list.querySelector('.channel');
        if (firstChannel) firstChannel.focus();
      }
    }
  }
});

document.addEventListener('DOMContentLoaded', () => {
  setTimeout(() => {
    const savedUrl = IPTVStorage.getPlaylistUrl();
    const savedContent = IPTVStorage.getPlaylistContent();
    if (savedUrl) { document.getElementById('m3u-url').value = savedUrl; loadPlaylistFromUrl(savedUrl); }
    else if (savedContent) { channels = parseM3U(savedContent); renderChannels(); setStatus(channels.length + ' chaîne(s) chargée(s).'); }
  }, 1000);

  const modal = document.getElementById('settings-modal');
  const openBtn = document.getElementById('open-settings-btn');
  const closeBtn = document.getElementById('close-settings-btn');
  const settingsNavBtn = document.getElementById('nav-settings-btn');

  if (openBtn && modal) openBtn.onclick = () => modal.classList.remove('hidden');
  if (settingsNavBtn && modal) settingsNavBtn.onclick = () => modal.classList.remove('hidden');
  if (closeBtn && modal) closeBtn.onclick = () => modal.classList.add('hidden');
  if (modal) modal.onclick = (e) => { if (e.target === modal) modal.classList.add('hidden'); };

  const loadBtn = document.getElementById('load-url-btn');
  if (loadBtn) loadBtn.onclick = () => loadPlaylistFromUrl(document.getElementById('m3u-url').value.trim());
  
  const fileInput = document.getElementById('m3u-file');
  if (fileInput) fileInput.onchange = (e) => {
    const file = e.target.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      channels = parseM3U(content); renderChannels(); IPTVStorage.setPlaylistContent(content);
      setStatus(channels.length + ' chaîne(s) chargée(s).'); if(modal) modal.classList.add('hidden');
    };
    reader.readAsText(file);
  };

  const navItems = document.querySelectorAll('.nav-item[data-target]');
  navItems.forEach(item => {
    item.onclick = () => {
      navItems.forEach(i => i.classList.remove('active'));
      if (settingsNavBtn) settingsNavBtn.classList.remove('active');
      item.classList.add('active');
      document.querySelectorAll('.view').forEach(v => v.classList.add('hidden'));
      document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
      const targetView = document.getElementById('view-' + item.getAttribute('data-target'));
      if (targetView) { targetView.classList.remove('hidden'); targetView.classList.add('active'); }
      if (item.getAttribute('data-target') === 'home') renderHomeView();
      if (item.getAttribute('data-target') === 'favorites') renderFavoritesView();
    };
  });

  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement) document.body.classList.add('is-fullscreen');
    else { document.body.classList.remove('is-fullscreen'); if (channelListEl) channelListEl.classList.remove('open'); }
  });
});
