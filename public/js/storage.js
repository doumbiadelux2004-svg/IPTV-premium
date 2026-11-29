const IPTVStorage = (() => {
  const KEY = 'iptv-premium-data';
  const PLAYLIST_KEY = 'iptv-playlist-content';

  const defaults = {
    favorites: [],
    history: [],
    playlistUrl: '', 
    settings: {
      sound: true,
      voice: true
    }
  };

  function read() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY));
      return saved ? { ...defaults, ...saved } : structuredClone(defaults);
    } catch {
      return structuredClone(defaults);
    }
  }

  function save(data) {
    localStorage.setItem(KEY, JSON.stringify(data));
  }

  function getFavorites() { return read().favorites; }
  function toggleFavorite(channel) {
    const data = read();
    const index = data.favorites.findIndex(item => item.url === channel.url);
    if (index >= 0) { data.favorites.splice(index, 1); } else { data.favorites.push(channel); }
    save(data);
    return data.favorites;
  }
  function addHistory(channel) {
    const data = read();
    data.history = [channel, ...data.history.filter(item => item.url !== channel.url)].slice(0, 30);
    save(data);
  }
  function getHistory() { return read().history; }
  function getSettings() { return read().settings; }
  function setSetting(name, value) {
    const data = read();
    data.settings[name] = value;
    save(data);
  }

  function getPlaylistUrl() { return read().playlistUrl || ''; }
  function setPlaylistUrl(url) {
    const data = read();
    data.playlistUrl = url;
    localStorage.removeItem(PLAYLIST_KEY); // Vide le fichier local
    save(data);
  }

  function getPlaylistContent() { return localStorage.getItem(PLAYLIST_KEY) || ''; }
  function setPlaylistContent(content) {
    const data = read();
    localStorage.setItem(PLAYLIST_KEY, content);
    data.playlistUrl = ''; // Vide l'URL
    save(data);
  }

  return {
    getFavorites, toggleFavorite, addHistory, getHistory, getSettings, setSetting,
    getPlaylistUrl, setPlaylistUrl, getPlaylistContent, setPlaylistContent
  };
})();
