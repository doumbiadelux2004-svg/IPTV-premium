const fs = require('fs');
const http = require('http');
const https = require('https');

const INPUT_URL = process.argv[2] || 'https://iptv-org.github.io/iptv/countries/fr.m3u';
const OUTPUT_FILE = 'working.m3u';
const CONCURRENCY = 5;
const TIMEOUT_MS = 6000;

function requestRaw(rawUrl, redirectsLeft = 4) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return reject(new Error('URL invalide'));
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return reject(new Error('Protocole non supporté'));
    }

    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.get(
      parsed.toString(),
      {
        family: 4,
        timeout: TIMEOUT_MS,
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
          redirectsLeft > 0
        ) {
          res.resume();
          try {
            const nextUrl = new URL(res.headers.location, parsed.toString()).toString();
            return resolve(requestRaw(nextUrl, redirectsLeft - 1));
          } catch {
            return reject(new Error('Redirection invalide'));
          }
        }
        resolve(res);
      }
    );

    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Délai dépassé'));
    });
    req.on('error', (err) => reject(err));
  });
}

async function fetchText(rawUrl) {
  const res = await requestRaw(rawUrl);
  if (res.statusCode < 200 || res.statusCode >= 300) {
    res.resume();
    throw new Error(`HTTP ${res.statusCode}`);
  }
  res.setEncoding('utf8');
  let out = '';
  for await (const chunk of res) {
    out += chunk;
  }
  return out;
}

async function checkUrl(rawUrl) {
  try {
    const res = await requestRaw(rawUrl);
    const ok = res.statusCode >= 200 && res.statusCode < 300;
    res.destroy();
    return ok;
  } catch {
    return false;
  }
}

function parseEntries(m3uText) {
  const lines = m3uText.split(/\r?\n/);
  const entries = [];
  let extinf = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('#EXTINF:')) {
      extinf = trimmed;
    } else if (!trimmed.startsWith('#')) {
      entries.push({
        extinf: extinf || '#EXTINF:-1,Chaîne',
        url: trimmed
      });
      extinf = null;
    }
  }
  return entries;
}

async function run() {
  console.log('Téléchargement de la playlist :', INPUT_URL);
  const text = await fetchText(INPUT_URL);
  const entries = parseEntries(text);
  console.log(`Total de chaînes trouvées : ${entries.length}. Test en cours...`);

  const working = [];
  let index = 0;
  let checked = 0;

  async function worker() {
    while (index < entries.length) {
      const current = entries[index++];
      const ok = await checkUrl(current.url);
      checked++;
      if (ok) {
        working.push(current);
      }
      if (checked % 10 === 0 || checked === entries.length) {
        console.log(`Progression : ${checked}/${entries.length} testées | OK : ${working.length}`);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  const outLines = ['#EXTM3U'];
  for (const item of working) {
    outLines.push(item.extinf);
    outLines.push(item.url);
  }
  fs.writeFileSync(OUTPUT_FILE, outLines.join('\n') + '\n', 'utf8');
  console.log(`Terminé : ${working.length} chaîne(s) répondeuse(s) sauvegardée(s) dans ${OUTPUT_FILE}`);
}

run().catch((err) => {
  console.error('Erreur :', err.message);
  process.exit(1);
});
