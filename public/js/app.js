let fullscreenTimer = null;
function isInteractiveElementForOk(el) {
  if (!el) return false;
  const tag = el.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  if (tag === "button" || tag === "a") return true;
  if (el.closest(".modal") || el.closest("#channel-list")) return true;
  return false;
}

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

function escapeHTML(str) {
  return String(str).replace(/[&<>'"]/g, tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag));
}
let statusHideTimer = null;
function setStatus(msg, autoHideMs = 3000) {
  if (!statusEl) return;
  statusEl.textContent = msg;
  statusEl.style.opacity = '1';
  clearTimeout(statusHideTimer);
  if (autoHideMs > 0) {
    statusHideTimer = setTimeout(() => {
      statusEl.style.opacity = '0';
    }, autoHideMs);
  }
}
if (video) {
  video.addEventListener('playing', () => { closeChannelListForPlayback(); scheduleFullscreenAfterPlay(); if (statusEl) statusEl.style.opacity = '0'; });
  video.addEventListener('error', () => {
    const err = video.error;
    console.error('Video element error:', err);
    if (err) setStatus(`Erreur vidéo (code ${err.code}) : ${err.message || 'source non supportée'}`);
  });
}


let channelListAutoHideTimer = null;


function closeChannelListForPlayback() {
  if (typeof channelListAutoHideTimer !== 'undefined' && channelListAutoHideTimer) {
    clearTimeout(channelListAutoHideTimer);
    channelListAutoHideTimer = null;
  }
  if (channelListEl) {
    channelListEl.classList.remove('open');
  }
}

function openChannelListFor15s() {
  if (!channelListEl) return;
  channelListEl.classList.add('open');
  if (channelListAutoHideTimer) clearTimeout(channelListAutoHideTimer);
  channelListAutoHideTimer = setTimeout(() => {
    channelListAutoHideTimer = null;
    if (channelListEl) channelListEl.classList.remove('open');
  }, 15000);
}

function setTvMode(enabled) {
  document.body.classList.toggle('tv-mode', enabled);
  if (tvModeBtn) tvModeBtn.textContent = enabled ? '📱 Mode Tél' : '📺 Mode TV';
}
setTvMode(true);
openChannelListFor15s();
setTimeout(() => {
  enterPlayerFullscreen().catch(() => {});
}, 300);
if (tvModeBtn) tvModeBtn.onclick = () => setTvMode(!document.body.classList.contains('tv-mode'));



let fullscreenAfterPlayTimer = null;

function scheduleFullscreenAfterPlay() {
  if (fullscreenAfterPlayTimer) clearTimeout(fullscreenAfterPlayTimer);
  fullscreenAfterPlayTimer = setTimeout(() => {
    fullscreenAfterPlayTimer = null;
    if (!document.fullscreenElement && !document.webkitFullscreenElement) {
      enterPlayerFullscreen().catch(() => {});
    }
  }, 5000);
}



function blurAfterNonInputClick(e) {
  const target = e && e.target;
  if (!target || typeof target.closest !== 'function') return;
  if (target.closest('input, textarea, select, #channel-list.open, #settings-modal:not(.hidden)')) return;
  if (target.closest('button, a, [role="button"], .channel') && typeof target.blur === 'function') {
    setTimeout(() => {
      if (document.activeElement === target && typeof target.blur === 'function') {
        try { target.blur(); } catch (_) {}
      }
    }, 0);
  }
}
document.addEventListener('click', blurAfterNonInputClick, true);

function isInteractiveElementForOk(el) {
  if (!el || el === document.body || el === document.documentElement) return false;
  if (typeof el.closest === 'function') {
    return Boolean(
      el.closest('button, a, input, select, textarea, [role="button"], .channel, #channel-list.open')
    );
  }
  return false;
}

async function enterPlayerFullscreen() {
  if (!playerZone) return;
  const req = playerZone.requestFullscreen || playerZone.webkitRequestFullscreen || (video && (video.requestFullscreen || video.webkitRequestFullscreen));
  if (req) await req.call(playerZone.requestFullscreen ? playerZone : video);
  try {
    if (screen.orientation && typeof screen.orientation.lock === 'function') {
      await screen.orientation.lock('landscape');
    }
  } catch (_) {}
}

async function exitPlayerFullscreen() {
  try {
    if (screen.orientation && typeof screen.orientation.unlock === 'function') {
      screen.orientation.unlock();
    }
  } catch (_) {}
  const exit = document.exitFullscreen || document.webkitExitFullscreen;
  if (exit && (document.fullscreenElement || document.webkitFullscreenElement)) {
    await exit.call(document);
  }
}

if (fullscreenBtn) {
  fullscreenBtn.onclick = async () => {
    try {
      if (!document.fullscreenElement && !document.webkitFullscreenElement) {
        await enterPlayerFullscreen();
      } else {
        await exitPlayerFullscreen();
      }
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
  const favUrls = new Set(IPTVStorage.getFavorites().map(item => item.url));
  const fragment = document.createDocumentFragment();
  channels.forEach((ch, idx) => {
    const div = document.createElement('div');
    div.className = 'channel' + (idx === currentIndex ? ' active' : '');
    const name = document.createElement('span');
    name.textContent = `${idx + 1}. ${ch.name}`;
    const favorite = document.createElement('button');
    favorite.type = 'button';
    favorite.className = 'favorite-btn';
    favorite.textContent = favUrls.has(ch.url) ? '★' : '☆';
    favorite.onclick = (e) => {
      e.stopPropagation();
      IPTVStorage.toggleFavorite(ch);
      renderChannels();
      if (document.getElementById('view-favorites').classList.contains('active')) renderFavoritesView();
    };
    div.appendChild(name); div.appendChild(favorite);
    div.onclick = () => playChannel(idx);
    fragment.appendChild(div);
  });
  channelListEl.appendChild(fragment);
}

let postLoadPlayTimer = null;
let manualChannelSelected = false;

function scheduleAutoPlayFirstAfterLoad() {
  if (manualChannelSelected || currentIndex !== -1) return;
  if (!Array.isArray(channels) || channels.length === 0) return;
  if (postLoadPlayTimer) clearTimeout(postLoadPlayTimer);
  postLoadPlayTimer = setTimeout(() => {
    postLoadPlayTimer = null;
    if (!manualChannelSelected && currentIndex === -1 && Array.isArray(channels) && channels.length > 0) {
      playChannel(0);
    }
  }, 10000);
}

function playChannel(index) {
  // Annuler l'ancien timer si on change de chaîne rapidement
  if (fullscreenTimer) clearTimeout(fullscreenTimer);
  
  // Programmer le plein écran 7s après le lancement de la chaîne
  fullscreenTimer = setTimeout(() => {
    const isFullscreen = !!(document.fullscreenElement || document.webkitFullscreenElement);
    if (!isFullscreen) {
      if (typeof enterPlayerFullscreen === 'function') enterPlayerFullscreen().catch(() => {});
    }
  }, 7000);

  if (!channels[index]) return;
  manualChannelSelected = true;
  scheduleFullscreenAfterPlay();
  if (postLoadPlayTimer) { clearTimeout(postLoadPlayTimer); postLoadPlayTimer = null; }
  currentIndex = index;
  closeChannelListForPlayback();
  const ch = channels[index];
  IPTVStorage.addHistory(ch);
  setStatus(`Chargement de : ${ch.name}...`);
  renderChannels();

  if (hls) { hls.destroy(); hls = null; }
  video.pause(); video.removeAttribute('src'); video.load();
  const bufferVal = bufferInput ? parseInt(bufferInput.value, 10) : 45;
  
  const streamUrl = `/proxy?url=${encodeURIComponent(ch.url)}`;
  if (video.canPlayType('application/vnd.apple.mpegurl')) {
    video.src = streamUrl;
    video.play().catch(e => setStatus(`Erreur lecture : ${e.message}`));
  } else if (Hls.isSupported()) {
    hls = new Hls({ maxBufferLength: bufferVal });
    hls.loadSource(streamUrl); hls.attachMedia(video);
    hls.on(Hls.Events.MANIFEST_PARSED, () => video.play().catch(e => setStatus(`Erreur lecture : ${e.message}`)));
    hls.on(Hls.Events.ERROR, (event, data) => {
      console.error('HLS Error:', data);
      if (data.fatal) {
        setStatus(`Erreur flux (${data.type} / ${data.details}) - code: ${data.response ? data.response.code : ''}`);
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) hls.startLoad();
        else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
      }
    });
  } else { setStatus("HLS non supporté."); }
}

function setPlaylistFeedback(msg, isError = false) {
  const el = document.getElementById('playlist-feedback');
  if (!el) return;
  el.textContent = msg || '';
  el.style.color = isError ? '#f87171' : '#93c5fd';
}

async function loadPlaylistFromUrl(url) {
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl) {
    setPlaylistFeedback('Entre une URL .m3u ou .m3u8 valide.', true);
    return;
  }
  const msgStart = 'Téléchargement de la playlist...';
  setStatus(msgStart);
  setPlaylistFeedback(msgStart, false);
  try {
    const controller = new AbortController();
    const timerId = setTimeout(() => controller.abort(), 20000);
    let res;
    try {
      res = await fetch(`/proxy?url=${encodeURIComponent(cleanUrl)}`, { signal: controller.signal });
    } finally {
      clearTimeout(timerId);
    }
    if (!res.ok) {
      const details = (await res.text().catch(() => '')).trim();
      throw new Error(details || `HTTP ${res.status}`);
    }
    const text = await res.text();
    channels = parseM3U(text);
    renderChannels();
    scheduleAutoPlayFirstAfterLoad();
    IPTVStorage.setPlaylistUrl(cleanUrl);
    const msgOk = `${channels.length} chaîne(s) chargée(s).`;
    setStatus(msgOk);
    setPlaylistFeedback(msgOk, false);
    const modal = document.getElementById('settings-modal');
    const channelListEl = document.getElementById('channel-list');
    if (modal) modal.classList.add('hidden');
    if (channelListEl) channelListEl.classList.remove('hidden');
  } catch (err) {
    const msgErr = `Échec chargement playlist : ${err.message}`;
    setStatus(msgErr);
    setPlaylistFeedback(msgErr, true);
  }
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

document.addEventListener('DOMContentLoaded', () => {
  setTimeout(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('reset') === '1') {
      IPTVStorage.setPlaylistUrl('');
      setStatus('URL de playlist réinitialisée.');
      setPlaylistFeedback('URL de playlist réinitialisée.', false);
      return;
    }
    const savedUrl = IPTVStorage.getPlaylistUrl();
    const savedContent = IPTVStorage.getPlaylistContent();
    const urlInputEl = document.getElementById('m3u-url');
    if (savedUrl) {
      if (urlInputEl) urlInputEl.value = savedUrl;
      const isGlobalIndex = /iptv-org\.github\.io\/iptv\/index\.m3u/i.test(savedUrl);
      if (isGlobalIndex) {
        const msg = 'Index mondial iptv-org bloqué au démarrage sur TV (trop volumineux).';
        setStatus(msg);
        setPlaylistFeedback(msg, true);
        return;
      }
      loadPlaylistFromUrl(savedUrl);
    } else if (savedContent) {
      channels = parseM3U(savedContent);
      renderChannels();
      scheduleAutoPlayFirstAfterLoad();
      setStatus(channels.length + ' chaîne(s) chargée(s).');
    }
  }, 1000);

  const modal = document.getElementById('settings-modal');
  const openBtn = document.getElementById('open-settings-btn');
  const closeBtn = document.getElementById('close-settings-btn');
  if (openBtn) openBtn.onclick = () => {
    modal.classList.remove('hidden');
    if (channelListEl) { channelListEl.classList.remove('open'); channelListEl.classList.add('hidden'); }
  };
  if (closeBtn) closeBtn.onclick = () => {
    modal.classList.add('hidden');
    if (channelListEl) channelListEl.classList.remove('hidden');
  };
  if (modal) modal.onclick = (e) => {
    if (e.target === modal) {
      modal.classList.add('hidden');
      if (channelListEl) channelListEl.classList.remove('hidden');
    }
  };

  const urlInput = document.getElementById('m3u-url');
  const loadBtn = document.getElementById('load-url-btn');
  const triggerUrlLoad = () => loadPlaylistFromUrl(urlInput ? urlInput.value : '');
  if (loadBtn) loadBtn.onclick = triggerUrlLoad;
  if (urlInput) {
    urlInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.keyCode === 13) {
        e.preventDefault();
        triggerUrlLoad();
      }
    });
  }
  
  const fileInput = document.getElementById('m3u-file');
  if (fileInput) fileInput.onchange = (e) => {
    const file = e.target.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      channels = parseM3U(content); renderChannels(); IPTVStorage.setPlaylistContent(content);
      scheduleAutoPlayFirstAfterLoad();
      setStatus(channels.length + ' chaîne(s) chargée(s).'); modal.classList.add('hidden'); if (channelListEl) channelListEl.classList.remove('hidden');
    };
    reader.readAsText(file);
  };

  const navItems = document.querySelectorAll('.nav-item[data-target]');
  const settingsNavBtn = document.getElementById('nav-settings-btn');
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

  if (settingsNavBtn && modal) {
    settingsNavBtn.onclick = () => {
      navItems.forEach(i => i.classList.remove('active'));
      settingsNavBtn.classList.add('active');
      modal.classList.remove('hidden');
      if (channelListEl) { channelListEl.classList.remove('open'); channelListEl.classList.add('hidden'); }
    };
  }

  let fsBackBtn = document.getElementById('fs-back-btn');
  if (!fsBackBtn) {
    fsBackBtn = document.createElement('button');
    fsBackBtn.id = 'fs-back-btn';
    fsBackBtn.type = 'button';
    fsBackBtn.textContent = '← Retour';
    fsBackBtn.onclick = (e) => { e.stopPropagation(); exitPlayerFullscreen().catch(() => {}); };
    document.body.appendChild(fsBackBtn);
  }

  document.addEventListener('fullscreenchange', () => {
    const active = !!(document.fullscreenElement || document.webkitFullscreenElement);
    if (active) document.body.classList.add('is-fullscreen');
    else {
      document.body.classList.remove('is-fullscreen');
      if (channelListEl) channelListEl.classList.remove('open');
      try {
        if (screen.orientation && typeof screen.orientation.unlock === 'function') screen.orientation.unlock();
      } catch (_) {}
    }
  });

  const fabBtn = document.getElementById('toggle-channels-btn');
  if (fabBtn && channelListEl) {
    fabBtn.onclick = (e) => { e.stopPropagation(); channelListEl.classList.toggle('open'); };
    channelListEl.addEventListener('click', (e) => { if (e.target.closest('.channel')) channelListEl.classList.remove('open'); });
  }

  let fabHideTimer = null;
  function revealFabBtn() {
    if (!fabBtn || !document.body.classList.contains('is-fullscreen')) return;
    fabBtn.classList.add('visible');
    clearTimeout(fabHideTimer);
    fabHideTimer = setTimeout(() => {
      if (!channelListEl || !channelListEl.classList.contains('open')) {
        fabBtn.classList.remove('visible');
      }
    }, 3500);
  }
  const prevBtn = document.getElementById('prev-channel-btn');
  const nextBtn = document.getElementById('next-channel-btn');
  let zapHideTimer = null;

  function showZapControls() {
    if (!playerZone) return;
    playerZone.classList.remove('zap-hidden');
    playerZone.classList.add('zap-visible');
    clearTimeout(zapHideTimer);
    zapHideTimer = setTimeout(() => {
      if (!playerZone) return;
      if (document.activeElement === prevBtn || document.activeElement === nextBtn) {
        try { document.activeElement.blur(); } catch (_) {}
      }
      playerZone.classList.remove('zap-visible');
      playerZone.classList.add('zap-hidden');
    }, 5000);
  }

  function stepChannel(delta) {
    if (!Array.isArray(channels) || channels.length === 0) {
      setStatus('Aucune chaîne chargée.');
      return;
    }
    const base = currentIndex >= 0 ? currentIndex : 0;
    const nextIdx = (base + delta + channels.length) % channels.length;
    playChannel(nextIdx);
    showZapControls();
  }

  if (prevBtn) prevBtn.onclick = (e) => { e.stopPropagation(); stepChannel(-1); };
  if (nextBtn) nextBtn.onclick = (e) => { e.stopPropagation(); stepChannel(1); };

  if (playerZone) {
    ['pointermove', 'mousemove', 'pointerdown', 'touchstart', 'focusin'].forEach(ev => {
      playerZone.addEventListener(ev, showZapControls, { passive: true });
    });
  }

  let digitBuffer = '';
  let digitTimer = null;

  function flushDigitBuffer() {
    if (digitTimer) {
      clearTimeout(digitTimer);
      digitTimer = null;
    }
    const raw = digitBuffer;
    digitBuffer = '';
    const num = parseInt(raw, 10);
    if (!Number.isFinite(num) || num < 1) return;
    if (!Array.isArray(channels) || channels.length === 0) {
      setStatus('Aucune chaîne chargée.');
      return;
    }
    const idx = num - 1;
    if (!channels[idx]) {
      setStatus(`Chaîne n°${num} introuvable (1 à ${channels.length}).`);
      return;
    }
    playChannel(idx);
    showZapControls();
  }

  document.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

    if (e.key === 'Enter' || e.keyCode === 13) {
      if (!isInteractiveElementForOk(document.activeElement)) {
        e.preventDefault();
        if (!document.fullscreenElement && !document.webkitFullscreenElement) {
          enterPlayerFullscreen().catch(() => {});
        } else if (typeof exitPlayerFullscreen === 'function') {
          exitPlayerFullscreen().catch(() => {});
        }
      }
    }

    if (
      e.key === 'ChannelList' ||
      e.key === 'List' ||
      e.key === 'ContextMenu' ||
      e.keyCode === 1019 ||
      e.keyCode === 458
    ) {
      e.preventDefault();
      if (channelListEl) {
        channelListEl.classList.toggle('open');
      }
      return;
    }

    if (/^[0-9]$/.test(e.key)) {
      e.preventDefault();
      digitBuffer += e.key;
      if (digitBuffer.length > 4) digitBuffer = digitBuffer.slice(-4);
      setStatus(`Chaîne n° ${digitBuffer}...`, 1500);
      showZapControls();
      if (digitTimer) clearTimeout(digitTimer);
      digitTimer = setTimeout(flushDigitBuffer, 900);
      return;
    }

    if (e.key === 'Enter' && digitBuffer) {
      e.preventDefault();
      flushDigitBuffer();
      return;
    }

    if (e.key === 'ChannelUp' || e.key === 'MediaTrackNext' || e.key === 'PageUp') {
      e.preventDefault();
      stepChannel(1);
    } else if (e.key === 'ChannelDown' || e.key === 'MediaTrackPrevious' || e.key === 'PageDown') {
      e.preventDefault();
      stepChannel(-1);
    } else if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
      showZapControls();
    }
  });

  if (playerZone && fabBtn) {
    ['pointerdown', 'pointermove', 'touchstart'].forEach(ev => {
      playerZone.addEventListener(ev, revealFabBtn, { passive: true });
    });
  }
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && fabBtn) {
      clearTimeout(fabHideTimer);
      fabBtn.classList.remove('visible');
    }
  });
});

let deferredInstallPrompt = null;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  const banner = document.getElementById('pwa-install-banner');
  if (banner) banner.style.display = 'flex';
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  const banner = document.getElementById('pwa-install-banner');
  if (banner) banner.style.display = 'none';
});

document.addEventListener('DOMContentLoaded', () => {
  const installBtn = document.getElementById('pwa-install-btn');
  const dismissBtn = document.getElementById('pwa-dismiss-btn');
  const banner = document.getElementById('pwa-install-banner');

  if (installBtn) {
    installBtn.addEventListener('click', async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      if (banner) banner.style.display = 'none';
      if (choice && choice.outcome === 'accepted') {
        setStatus('Installation acceptée.');
      }
    });
  }

  if (dismissBtn && banner) {
    dismissBtn.addEventListener('click', () => {
      banner.style.display = 'none';
    });
  }
});




// --- LOGIQUE TÉLÉCOMMANDE (Zapping & Liste) ---
let zappingBuffer = '';
let zappingTimer = null;

document.addEventListener('keydown', (e) => {
  // 🛑 SÉCURITÉ : Si l'application n'est pas au premier plan, on ne fait RIEN.
  // La TV reprend ses droits (changer de source, ouvrir le menu TV, etc.)
  if (!document.hasFocus()) return;

  const tag = (e.target && e.target.tagName || '').toLowerCase();
  // On ignore si on tape dans un champ de texte
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

  // --- 1. ZAPPING NUMÉRIQUE (0 à 9) ---
  if (e.key >= '0' && e.key <= '9') {
    e.preventDefault();
    zappingBuffer += e.key;
    setStatus(`Zapping : ${zappingBuffer}`);

    if (zappingTimer) clearTimeout(zappingTimer);
    zappingTimer = setTimeout(() => {
      const num = parseInt(zappingBuffer, 10);
      if (!isNaN(num) && num > 0 && num <= channels.length) {
        playChannel(num - 1);
      } else {
        setStatus(`Chaîne ${zappingBuffer} introuvable`);
      }
      zappingBuffer = '';
    }, 1500);
  }

  // --- 2. BOUTON CH.LIST (et touches L / C / List) ---
  const key = e.key ? e.key.toLowerCase() : '';
  if (
    e.key === 'ChannelList' || 
    e.key === 'List' || 
    key === 'l' || 
    key === 'c' || 
    e.keyCode === 76 || // L
    e.keyCode === 67 || // C
    e.keyCode === 1019  // Code TV Hisense
  ) {
    e.preventDefault();
    const list = document.getElementById('channel-list');
    if (list) {
      list.classList.toggle('open');
      // On force le focus sur la liste pour que les flèches fonctionnent
      if (list.classList.contains('open')) {
        const firstChannel = list.querySelector('.channel');
        if (firstChannel) firstChannel.focus();
      }
    }
  }
});
