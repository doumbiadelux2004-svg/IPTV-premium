
function escapeHTML(str) {
  return String(str).replace(/[&<>'"]/g, 
    tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag)
  );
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

    function setTvMode(enabled) {
      document.body.classList.toggle('tv-mode', enabled);
      tvModeBtn.textContent = enabled ? '📱 Mode Tél' : '📺 Mode TV';
    }

    // Active automatiquement le mode TV sur grand écran par défaut
    if (window.innerWidth >= 1200) {
      setTvMode(true);
    }

    tvModeBtn.onclick = () => {
      setTvMode(!document.body.classList.contains('tv-mode'));
    };

    fullscreenBtn.onclick = async () => {
      try {
        if (!document.fullscreenElement) {
          await (playerZone.requestFullscreen ? playerZone.requestFullscreen() : video.requestFullscreen());
        } else {
          await document.exitFullscreen();
        }
      } catch (err) {
        setStatus(`Plein écran indisponible : ${err.message}`);
      }
    };

    function setStatus(msg) {
      statusEl.textContent = msg;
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
          parsed.push({
            name: currentName || `Chaîne ${parsed.length + 1}`,
            url: line
          });
          currentName = '';
        }
      }
      return parsed;
    }

    function renderChannels() {
      channelListEl.innerHTML = '';
      channels.forEach((ch, idx) => {
        const div = document.createElement('div');
        div.className = 'channel' + (idx === currentIndex ? ' active' : '');
        div.tabIndex = 0;
        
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
        };

        div.appendChild(name);
        div.appendChild(favorite);

        div.onclick = () => playChannel(idx);
        div.onkeydown = (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            playChannel(idx);
          }
        };
        channelListEl.appendChild(div);
      });

      const activeEl = channelListEl.querySelector('.channel.active');
      if (activeEl) {
        activeEl.scrollIntoView({ block: 'nearest' });
      }
    }

    function playChannel(idx) {
      if (idx < 0 || idx >= channels.length) return;
      currentIndex = idx;
      renderChannels();

      const ch = channels[idx];
      const targetSec = Math.max(5, Number(bufferInput.value) || 45);
      const proxiedUrl = `/proxy?url=${encodeURIComponent(ch.url)}`;

      setStatus(`Chargement : ${ch.name} (cible tampon : ${targetSec}s)...`);

      if (hls) {
        hls.destroy();
        hls = null;
      }

      if (window.Hls && Hls.isSupported()) {
        hls = new Hls({
          maxBufferLength: targetSec,
          maxMaxBufferLength: targetSec + 30,
          maxBufferSize: 60 * 1000 * 1000,
          liveSyncDuration: Math.min(targetSec, 45),
          liveMaxLatencyDuration: targetSec + 30,
          fragLoadingMaxRetry: 6,
          fragLoadingRetryDelay: 1000,
          lowLatencyMode: false
        });
        hls.loadSource(proxiedUrl);
        hls.attachMedia(video);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          video.play().catch(() => {});
          setStatus(`Lecture : ${ch.name} | Tampon cible : ${targetSec}s`);
        });
        hls.on(Hls.Events.ERROR, (_, data) => {
          if (data.fatal) {
            setStatus(`Erreur flux (${data.type} - ${data.details}). Vérifie le lien ou le serveur.`);
          }
        });
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = proxiedUrl;
        video.play().catch(() => {});
      } else {
        setStatus('HLS non supporté par ce navigateur.');
      }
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
        setStatus(channels.length + ' chaîne(s) prêtes. Choisissez-en une.');
        IPTVStorage.setPlaylistUrl(url);
      } catch (err) {
        setStatus(`Échec chargement playlist : ${err.message}`);
      }
    }

    function handleVoiceCommand(transcript) {
      const clean = transcript.toLowerCase().trim();
      setStatus(`Vocal entendu : "${transcript}"`);

      if (clean.includes('chaîne suivante') || clean.includes('suivante')) {
        if (channels.length > 0) playChannel((currentIndex + 1) % channels.length);
        return;
      }
      if (clean.includes('chaîne précédente') || clean.includes('précédente')) {
        if (channels.length > 0) playChannel((currentIndex - 1 + channels.length) % channels.length);
        return;
      }

      const foundIdx = channels.findIndex((c) => c.name.toLowerCase().includes(clean));
      if (foundIdx !== -1) {
        playChannel(foundIdx);
      } else {
        setStatus(`Aucune chaîne trouvée pour "${transcript}".`);
      }
    }

    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      voiceBtn.disabled = true;
      voiceBtn.textContent = '🎤 Vocal indisponible';
    } else {
      const rec = new SpeechRec();
      rec.lang = 'fr-FR';
      rec.interimResults = false;
      rec.maxAlternatives = 1;

      voiceBtn.onclick = () => {
        setStatus('Écoute en français... parle maintenant.');
        try {
          rec.start();
        } catch (e) {
          setStatus(`Micro déjà actif ou non disponible : ${e.message}`);
        }
      };

      rec.onresult = (event) => {
        const text = event.results[0][0].transcript;
        handleVoiceCommand(text);
      };

      rec.onerror = (event) => {
        setStatus(`Erreur vocale : ${event.error}`);
      };
    }

    setTimeout(() => {
      const savedUrl = IPTVStorage.getPlaylistUrl();
      const savedContent = IPTVStorage.getPlaylistContent();
      
      if (savedUrl) {
        document.getElementById('m3u-url').value = savedUrl;
        loadPlaylistFromUrl(savedUrl);
      } else if (savedContent) {
        channels = parseM3U(savedContent);
        renderChannels();
        setStatus(channels.length + ' chaîne(s) chargée(s) depuis le fichier local.');
        setStatus(channels.length + ' chaîne(s) prêtes. Choisissez-en une.');
      }
    }, 1000);

    document.getElementById('load-url-btn').onclick = () => {
      loadPlaylistFromUrl(document.getElementById('m3u-url').value.trim());
    };

    document.getElementById('m3u-file').onchange = (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const content = String(reader.result || '');
        channels = parseM3U(content);
        renderChannels();
        IPTVStorage.setPlaylistContent(content);
        setStatus(`${channels.length} chaîne(s) importée(s) depuis ${file.name}.`);
        setStatus(channels.length + ' chaîne(s) prêtes. Choisissez-en une.');
        IPTVStorage.setPlaylistUrl(url);
      };
      reader.readAsText(file);
    };

    document.addEventListener('keydown', (e) => {
      if (document.activeElement && ['INPUT'].includes(document.activeElement.tagName)) return;
      if (e.key === 'ArrowDown' && channels.length > 0) {
        e.preventDefault();
        playChannel((currentIndex + 1) % channels.length);
      } else if (e.key === 'ArrowUp' && channels.length > 0) {
        e.preventDefault();
        playChannel((currentIndex - 1 + channels.length) % channels.length);
      } else if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        fullscreenBtn.click();
      }
    });

    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js').catch((err) => console.error('SW error:', err));
      });
    }
  
// --- GESTION DU MODAL PARAMÈTRES ---
document.addEventListener('DOMContentLoaded', () => {
  const openBtn = document.getElementById('open-settings-btn');
  const closeBtn = document.getElementById('close-settings-btn');
  const modal = document.getElementById('settings-modal');

  if (openBtn && closeBtn && modal) {
    openBtn.onclick = () => modal.classList.remove('hidden');
    closeBtn.onclick = () => modal.classList.add('hidden');
    // Fermer en touchant le fond noir
    modal.onclick = (e) => {
      if (e.target === modal) modal.classList.add('hidden');
    };
  }
});

// --- GESTION DE LA BOTTOM NAV & DES VUES ---
document.addEventListener('DOMContentLoaded', () => {
  const navItems = document.querySelectorAll('.nav-item[data-target]');
  const settingsBtn = document.getElementById('nav-settings-btn');
  const modal = document.getElementById('settings-modal');

  function switchView(targetId) {
    // Cacher toutes les vues
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.querySelectorAll('.view').forEach(v => v.classList.add('hidden'));
    
    // Afficher la vue ciblée
    const targetView = document.getElementById('view-' + targetId);
    if (targetView) {
      targetView.classList.remove('hidden');
      targetView.classList.add('active');
    }
  }

  navItems.forEach(item => {
    item.onclick = () => {
      navItems.forEach(i => i.classList.remove('active'));
      document.getElementById('nav-settings-btn').classList.remove('active');
      item.classList.add('active');
      
      const target = item.getAttribute('data-target');
      switchView(target);
    };
  });

  if (settingsBtn && modal) {
    settingsBtn.onclick = () => {
      navItems.forEach(i => i.classList.remove('active'));
      settingsBtn.classList.add('active');
      modal.classList.remove('hidden');
    };
  }
});

// --- AFFICHAGE DES FAVORIS ---
function renderFavoritesView() {
  const container = document.getElementById('view-favorites');
  if (!container) return;
  const favorites = IPTVStorage.getFavorites();

  if (favorites.length === 0) {
    container.innerHTML = `<div class="empty-state"><h2>⭐ Aucun favori</h2><p>Appuyez sur l'étoile ☆ d'une chaîne pour l'ajouter ici.</p></div>`;
    return;
  }

  let html = '<div class="favorites-list">';
  favorites.forEach(ch => {
    html += `
      <div class="channel" data-url="${ch.url}">
        <span>${ch.name}</span>
        <button class="favorite-btn">★</button>
      </div>
    `;
  });
  html += '</div>';
  container.innerHTML = html;

  // Ajouter l'événement de clic pour lancer la chaîne
  container.querySelectorAll('.channel').forEach(el => {
    el.onclick = (e) => {
      e.stopPropagation();
      const url = el.getAttribute('data-url');
      const index = channels.findIndex(c => c.url === url);
      
      if (index !== -1) {
        playChannel(index);
        // Basculer automatiquement sur l'onglet Direct
        const liveNavBtn = document.querySelector('.nav-item[data-target="live"]');
        if (liveNavBtn) liveNavBtn.click();
      } else {
        setStatus("Cette chaîne n'est pas dans la playlist actuelle.");
      }
    };
  });
}

// Intercepter le clic sur l'onglet Favoris pour actualiser la liste
document.addEventListener('DOMContentLoaded', () => {
  const favNavBtn = document.querySelector('.nav-item[data-target="favorites"]');
  if (favNavBtn) {
    favNavBtn.addEventListener('click', () => {
      setTimeout(renderFavoritesView, 50); // Petit délai pour laisser l'écran s'afficher
    });
  }
});


// --- AFFICHAGE DE L'ACCUEIL (HISTORIQUE) ---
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
    html += '<div class="history-card" data-url="' + escapeHTML(ch.url) + '"><div class="history-icon">📺</div><div class="history-name">' + escapeHTML(ch.name) + '</div></div>';
  });
  html += '</div></div>';
  container.innerHTML = html;

  container.querySelectorAll('.history-card').forEach(el => {
    el.onclick = () => {
      const url = el.getAttribute('data-url');
      const index = channels.findIndex(c => c.url === url);
      if (index !== -1) {
        playChannel(index);
        document.querySelector('.nav-item[data-target="live"]').click();
      } else {
        setStatus('Chaîne introuvable dans la playlist actuelle.');
      }
    };
  });
}

document.addEventListener('DOMContentLoaded', () => {
  const homeNavBtn = document.querySelector('.nav-item[data-target="home"]');
  if (homeNavBtn) {
    homeNavBtn.addEventListener('click', () => {
      setTimeout(renderHomeView, 50);
    });
  }
  setTimeout(renderHomeView, 500);
});

// --- BOUTON FLOTTANT POUR LA LISTE DES CHAÎNES ---
document.addEventListener('DOMContentLoaded', () => {
  const fabBtn = document.getElementById('toggle-channels-btn');
  const channelList = document.getElementById('channel-list');

  if (fabBtn && channelList) {
    // Ouvrir / Fermer au clic sur le bouton
    fabBtn.onclick = (e) => {
      e.stopPropagation();
      channelList.classList.toggle('open');
    };

    // Fermer la liste quand on clique sur une chaîne
    channelList.addEventListener('click', (e) => {
      const channelCard = e.target.closest('.channel');
      if (channelCard) {
        channelList.classList.remove('open');
      }
    });
  }
});


// --- GESTION DU PLEIN ÉCRAN ET DU BOUTON FLOTTANT ---
document.addEventListener('DOMContentLoaded', () => {
  const fabBtn = document.getElementById('toggle-channels-btn');
  const channelList = document.getElementById('channel-list');

  // Détecter quand on entre/sort du plein écran
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement) {
      document.body.classList.add('is-fullscreen');
    } else {
      document.body.classList.remove('is-fullscreen');
      if (channelList) channelList.classList.remove('open'); // Refermer la liste
    }
  });

  // Ouvrir / Fermer la liste au clic sur le bouton
  if (fabBtn && channelList) {
    fabBtn.onclick = (e) => {
      e.stopPropagation();
      channelList.classList.toggle('open');
    };

    // Fermer la liste quand on choisit une chaîne
    channelList.addEventListener('click', (e) => {
      if (e.target.closest('.channel')) {
        channelList.classList.remove('open');
      }
    });
  }
});
