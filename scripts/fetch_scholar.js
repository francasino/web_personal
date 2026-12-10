/**
 * Node.js Citation Updater for Dr. Fran Casino
 * Fetches live metrics from Google Scholar (with OpenAlex fallback)
 * and updates js/data.js, js/main.js, and index.html.
 * Usage: node scripts/fetch_scholar.js
 */

const fs = require('fs');
const path = require('path');
const https = require('https');

const SCHOLAR_USER_ID = "YzfuK8AAAAAJ";
const ORCID = "0000-0003-4296-2876";
const ROOT_DIR = path.join(__dirname, '..');
const DATA_JS_PATH = path.join(ROOT_DIR, 'js', 'data.js');
const MAIN_JS_PATH = path.join(ROOT_DIR, 'js', 'main.js');
const INDEX_HTML_PATH = path.join(ROOT_DIR, 'index.html');

const MONTHS_EN = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];
const MONTHS_ES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"
];

function fetchText(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return resolve(fetchText(res.headers.location, headers));
      }
      if (res.statusCode !== 200) {
        return reject(new Error(`HTTP ${res.statusCode}`));
      }
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve(data));
    });
    req.setTimeout(12000, () => {
      req.destroy(new Error('Request timeout'));
    });
    req.on('error', reject);
  });
}

async function fetchFromScholar() {
  const url = `https://scholar.google.com/citations?user=${SCHOLAR_USER_ID}&hl=en`;
  const html = await fetchText(url, {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    'Accept-Language': 'en-US,en;q=0.9'
  });

  const cMatch = html.match(/Citations<\/a><\/td><td class="gsc_rsb_std">(\d+)<\/td>/);
  const hMatch = html.match(/h-index<\/a><\/td><td class="gsc_rsb_std">(\d+)<\/td>/);
  const i10Match = html.match(/i10-index<\/a><\/td><td class="gsc_rsb_std">(\d+)<\/td>/);

  if (!cMatch) {
    throw new Error('Could not parse citations table from Google Scholar response');
  }

  return {
    source: 'Google Scholar',
    citations: parseInt(cMatch[1], 10),
    hIndex: hMatch ? parseInt(hMatch[1], 10) : null,
    i10Index: i10Match ? parseInt(i10Match[1], 10) : null
  };
}

async function fetchFromOpenAlex() {
  const url = `https://api.openalex.org/authors/https://orcid.org/${ORCID}`;
  const raw = await fetchText(url, {
    'User-Agent': 'AcademicPortfolio/1.0 (mailto:franciscojose.casino@urv.cat)'
  });
  const data = JSON.parse(raw);
  return {
    source: 'OpenAlex',
    citations: data.cited_by_count || null,
    hIndex: data.summary_stats ? data.summary_stats.h_index : null,
    i10Index: data.summary_stats ? data.summary_stats.i10_index : null
  };
}

function formatNumber(n) {
  return new Intl.NumberFormat('en-US').format(n);
}

function updateFiles({ citations, hIndex, i10Index, source }) {
  const now = new Date();
  const monthEn = `${MONTHS_EN[now.getMonth()]} ${now.getFullYear()}`;
  const monthEs = `${MONTHS_ES[now.getMonth()]} de ${now.getFullYear()}`;

  // 1. Update js/data.js
  let dataContent = fs.readFileSync(DATA_JS_PATH, 'utf8');
  const currentCitesMatch = dataContent.match(/\{ id: "citations", val: (\d+),/);
  const currentCites = currentCitesMatch ? parseInt(currentCitesMatch[1], 10) : 0;

  // Never downgrade citations if fallback source (OpenAlex) reports a lower count
  if (source === 'OpenAlex' && citations && citations < currentCites) {
    console.log(`[Notice] OpenAlex citations (${citations}) < current (${currentCites}); preserving current values.`);
    return;
  }

  if (citations && citations > 0) {
    dataContent = dataContent.replace(/(\{ id: "citations", val: )(\d+)(,)/, `$1${citations}$3`);
  }
  if (hIndex && hIndex > 0) {
    dataContent = dataContent.replace(/(\{ id: "hindex", val: )(\d+)(,)/, `$1${hIndex}$3`);
  }
  if (i10Index && i10Index > 0) {
    dataContent = dataContent.replace(/(\{ id: "i10", val: )(\d+)(,)/, `$1${i10Index}$3`);
  }

  // Update Google Scholar social link metric string
  if (citations && hIndex) {
    dataContent = dataContent.replace(
      /(id:\s*"scholar"[\s\S]*?metric:\s*")[^"]*(")/,
      `$1${formatNumber(citations)} citations · h-index ${hIndex}$2`
    );
  }
  dataContent = dataContent.replace(
    /Verified against Google Scholar \(user=YzfuK8AAAAAJ, [^)]+\)/,
    `Verified against Google Scholar (user=YzfuK8AAAAAJ, ${monthEn})`
  );
  fs.writeFileSync(DATA_JS_PATH, dataContent, 'utf8');
  console.log(`[Success] Updated js/data.js (${source}: citations=${citations}, h-index=${hIndex}, i10-index=${i10Index})`);

  // 2. Update js/main.js metricsNote date
  if (fs.existsSync(MAIN_JS_PATH)) {
    let mainContent = fs.readFileSync(MAIN_JS_PATH, 'utf8');
    mainContent = mainContent.replace(
      /(metricsNote:\s*")Google Scholar · [^"]*(")/,
      `$1Google Scholar · ${monthEn}$2`
    );
    mainContent = mainContent.replace(
      /(metricsNote:\s*")Google Scholar · [a-záéíóú]+ de \d{4}[^"]*(")/,
      `$1Google Scholar · ${monthEs}$2`
    );
    fs.writeFileSync(MAIN_JS_PATH, mainContent, 'utf8');
    console.log(`[Success] Updated js/main.js metricsNote (${monthEn} / ${monthEs})`);
  }

  // 3. Update index.html static fallback values
  if (fs.existsSync(INDEX_HTML_PATH)) {
    let html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
    if (citations && citations > 0) {
      html = html.replace(
        /(<p class="metric__value" data-target=")\d+(" data-prefix="\+">\+)[\d,]+(<\/p>\s*<p class="metric__label" data-i18n="metricCitations">)/,
        `$1${citations}$2${formatNumber(citations)}$3`
      );
    }
    if (hIndex && hIndex > 0) {
      html = html.replace(
        /(<p class="metric__value" data-target=")\d+(" data-prefix="">)\d+(<\/p>\s*<p class="metric__label" data-i18n="metricHIndex">)/,
        `$1${hIndex}$2${hIndex}$3`
      );
    }
    if (i10Index && i10Index > 0) {
      html = html.replace(
        /(<p class="metric__value" data-target=")\d+(" data-prefix="">)\d+(<\/p>\s*<p class="metric__label" data-i18n="metricI10">)/,
        `$1${i10Index}$2${i10Index}$3`
      );
    }
    html = html.replace(
      /(<span data-i18n="metricsNote">)[\s\S]*?(<\/span>)/,
      `$1Google Scholar · ${monthEn}$2`
    );
    fs.writeFileSync(INDEX_HTML_PATH, html, 'utf8');
    console.log(`[Success] Updated index.html fallback metrics`);
  }
}

async function run() {
  let result = null;

  console.log(`[Google Scholar] Querying profile ${SCHOLAR_USER_ID}...`);
  try {
    result = await fetchFromScholar();
    console.log(`[Google Scholar] Citations: ${result.citations}, h-index: ${result.hIndex}, i10-index: ${result.i10Index}`);
  } catch (err) {
    console.warn(`[Google Scholar] Failed (${err.message}), trying OpenAlex fallback...`);
    try {
      result = await fetchFromOpenAlex();
      console.log(`[OpenAlex] Citations: ${result.citations}, h-index: ${result.hIndex}, i10-index: ${result.i10Index}`);
    } catch (err2) {
      console.warn(`[OpenAlex] Failed (${err2.message}). Existing values preserved.`);
      process.exitCode = 1;
      return;
    }
  }

  if (result && result.citations) {
    updateFiles(result);
  }
}

run();
