const express = require('express');
const cors = require('cors');
const path = require('path');
const http = require('http');
const https = require('https');
const fs = require('fs');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;
const LINKS_FILE = path.join(__dirname, 'temp_links.json');
const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

function loadTempLinks() {
  try {
    if (!fs.existsSync(LINKS_FILE)) return {};
    return JSON.parse(fs.readFileSync(LINKS_FILE, 'utf8'));
  } catch {
    return {};
  }
}

function saveTempLinks(links) {
  fs.writeFileSync(LINKS_FILE, JSON.stringify(links, null, 2), 'utf8');
}

function cleanExpiredLinks(links) {
  const now = Date.now();
  let changed = false;
  for (const [token, data] of Object.entries(links)) {
    if (now > data.expiresAt) {
      delete links[token];
      changed = true;
    }
  }
  if (changed) saveTempLinks(links);
  return links;
}

function getValidLink(token) {
  const links = cleanExpiredLinks(loadTempLinks());
  const entry = links[token];
  if (!entry || Date.now() > entry.expiresAt) {
    return null;
  }
  return entry;
}

function isSafeUrl(urlObj) {
  // Bloque localhost, adresses IP privées (192.168.x.x, 10.x.x.x, 172.16-31.x.x)
  // et le metadata endpoint de Google Cloud / AWS souvent ciblé par les failles SSRF
  const host = urlObj.hostname.toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host === '169.254.169.254') return false;
  if (host.startsWith('192.168.') || host.startsWith('10.')) return false;
  if (/^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host)) return false;
  if (host.endsWith('.local')) return false;
  return true;
}

function fetchWithRedirects(rawUrl, maxRedirects = 5) {
  return new Promise((resolve, reject) => {
    let currentUrl;
    try {
      currentUrl = new URL(rawUrl);
    } catch (e) {
      return reject(new Error('URL invalide'));
    }

    if (!['http:', 'https:'].includes(currentUrl.protocol)) {
      return reject(new Error('Protocole non supporté'));
    }
    
    // Protection Anti-SSRF
    if (!isSafeUrl(currentUrl)) {
      return reject(new Error('Accès refusé : adresse réseau interne bloquée pour raison de sécurité (SSRF).'));
    }

    const client = currentUrl.protocol === 'https:' ? https : http;

    const req = client.get(
      currentUrl.toString(),
      {
        family: 4,
        timeout: 15000,
        headers: {
          'User-Agent': 'VLC/3.0.20 LibVLC/3.0.20',
          'Accept': '*/*'
        }
      },
      (res) => {
        if (
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location &&
          maxRedirects > 0
        ) {
          res.resume();
          const nextUrl = new URL(res.headers.location, currentUrl.toString()).toString();
          return resolve(fetchWithRedirects(nextUrl, maxRedirects - 1));
        }
        resolve({ res, finalUrl: currentUrl.toString() });
      }
    );

    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Délai dépassé (timeout)'));
    });

    req.on('error', (err) => {
      reject(err);
    });
  });
}

function normalizeTargetUrl(rawTarget) {
  let candidate = String(rawTarget || '').trim();
  if (candidate.startsWith('/proxy?url=')) {
    try {
      const dummy = new URL('http://localhost' + candidate);
      const inner = dummy.searchParams.get('url');
      if (inner) candidate = decodeURIComponent(inner);
    } catch {}
  }
  return candidate;
}

app.get('/create-temp', (req, res) => {
  const originalUrl = normalizeTargetUrl(req.query.url);
  if (!originalUrl) {
    return res.status(400).json({ error: 'Paramètre ?url= manquant' });
  }

  try {
    new URL(originalUrl);
  } catch {
    return res.status(400).json({ error: 'URL invalide' });
  }

  const token = crypto.randomBytes(12).toString('hex');
  const now = Date.now();
  const expiresAt = now + THREE_DAYS_MS;

  const links = cleanExpiredLinks(loadTempLinks());
  links[token] = {
    originalUrl,
    createdAt: now,
    expiresAt
  };
  saveTempLinks(links);

  const baseUrl = `${req.protocol}://${req.get('host')}`;
  res.json({
    tempUrl: `${baseUrl}/t/${token}`,
    expiresAt: new Date(expiresAt).toISOString(),
    validFor: '3 jours (72h)'
  });
});

app.get('/t/:token', async (req, res) => {
  const entry = getValidLink(req.params.token);
  if (!entry) {
    return res.status(410).send('Ce lien IPTV a expiré (durée de validité de 3 jours dépassée).');
  }

  try {
    const { res: upstream, finalUrl } = await fetchWithRedirects(entry.originalUrl);

    if (upstream.statusCode < 200 || upstream.statusCode >= 300) {
      upstream.resume();
      return res.status(upstream.statusCode).send(`Erreur source: ${upstream.statusCode}`);
    }

    let text = '';
    upstream.setEncoding('utf8');
    for await (const chunk of upstream) {
      text += chunk;
    }

    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const rewritten = text
      .split('\n')
      .map((line) => {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) return line;
        try {
          const absUrl = new URL(trimmed, finalUrl).toString();
          return `${baseUrl}/t/${req.params.token}/stream?url=${encodeURIComponent(absUrl)}`;
        } catch {
          return line;
        }
      })
      .join('\n');

    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.send(rewritten);
  } catch (err) {
    console.error('Échec lien temporaire:', err.message);
    return res.status(502).send(`Échec proxy: ${err.message}`);
  }
});

app.get('/t/:token/stream', async (req, res) => {
  const entry = getValidLink(req.params.token);
  if (!entry) {
    return res.status(410).send('Lien expiré.');
  }

  const targetUrl = normalizeTargetUrl(req.query.url);
  if (!targetUrl) {
    return res.status(400).send('Paramètre ?url= manquant');
  }

  try {
    const { res: upstream, finalUrl } = await fetchWithRedirects(targetUrl);

    if (upstream.statusCode < 200 || upstream.statusCode >= 300) {
      upstream.resume();
      return res.status(upstream.statusCode).send(`Erreur source: ${upstream.statusCode}`);
    }

    const contentType = upstream.headers['content-type'] || '';
    const pathname = new URL(finalUrl).pathname.toLowerCase();
    const isSubPlaylist =
      pathname.endsWith('.m3u') ||
      pathname.endsWith('.m3u8') ||
      contentType.toLowerCase().includes('mpegurl');

    if (isSubPlaylist) {
      let text = '';
      upstream.setEncoding('utf8');
      for await (const chunk of upstream) {
        text += chunk;
      }

      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const rewritten = text
        .split('\n')
        .map((line) => {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith('#')) return line;
          try {
            const absUrl = new URL(trimmed, finalUrl).toString();
            return `${baseUrl}/t/${req.params.token}/stream?url=${encodeURIComponent(absUrl)}`;
          } catch {
            return line;
          }
        })
        .join('\n');

      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      return res.send(rewritten);
    }

    if (contentType) {
      res.setHeader('Content-Type', contentType);
    }
    res.setHeader('Cache-Control', 'no-store');
    upstream.pipe(res);
  } catch (err) {
    res.status(502).send(`Échec stream: ${err.message}`);
  }
});

app.get('/proxy', async (req, res) => {
  const targetUrl = normalizeTargetUrl(req.query.url);
  if (!targetUrl) {
    return res.status(400).send('Paramètre ?url= manquant');
  }

  try {
    const { res: upstream, finalUrl } = await fetchWithRedirects(targetUrl);

    if (upstream.statusCode < 200 || upstream.statusCode >= 300) {
      upstream.resume();
      const errMsg = `Erreur source: ${upstream.statusCode} pour ${finalUrl}`;
      console.error(errMsg);
      return res.status(upstream.statusCode).send(errMsg);
    }

    const contentType = upstream.headers['content-type'] || '';
    const pathname = new URL(finalUrl).pathname.toLowerCase();
    const isPlaylist =
      pathname.endsWith('.m3u') ||
      pathname.endsWith('.m3u8') ||
      contentType.toLowerCase().includes('mpegurl');

    if (isPlaylist) {
      let text = '';
      upstream.setEncoding('utf8');
      for await (const chunk of upstream) {
        text += chunk;
      }

      const rewritten = text
        .split('\n')
        .map((line) => {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith('#')) return line;
          if (trimmed.startsWith('/proxy?url=')) return trimmed;
          try {
            const absUrl = new URL(trimmed, finalUrl).toString();
            return `/proxy?url=${encodeURIComponent(absUrl)}`;
          } catch {
            return line;
          }
        })
        .join('\n');

      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      return res.send(rewritten);
    }

    if (contentType) {
      res.setHeader('Content-Type', contentType);
    }
    res.setHeader('Cache-Control', 'no-store');
    upstream.pipe(res);
  } catch (err) {
    console.error('Échec proxy:', err.message, targetUrl);
    res.status(502).send(`Échec proxy: ${err.message}`);
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Serveur IPTV lancé sur http://0.0.0.0:${PORT}`);
});
