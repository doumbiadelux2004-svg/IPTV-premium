const express = require('express');
const cors = require('cors');
const path = require('path');
const http = require('http');
const https = require('https');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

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
