import fs from 'node:fs';

const TARGET_URL = 'https://www.euro-jackpot.net/sv/statistik';

// Flera hämtningsvägar så vi kommer runt Azure/GitHub IP-blockeringen hos euro-jackpot.net
const SOURCES = [
  {
    name: 'Jina Reader (Markdown/Text-proxy)',
    url: `https://r.jina.ai/${TARGET_URL}`,
    headers: { 'Accept': 'text/plain', 'X-Return-Format': 'markdown' }
  },
  {
    name: 'AllOrigins Raw Proxy',
    url: `https://api.allorigins.win/raw?url=${encodeURIComponent(TARGET_URL)}`,
    headers: { 'Accept': 'text/html' }
  },
  {
    name: 'CodeTabs Proxy',
    url: `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(TARGET_URL)}`,
    headers: { 'Accept': 'text/html' }
  },
  {
    name: 'Direktanrop euro-jackpot.net',
    url: TARGET_URL,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Accept-Language': 'sv-SE,sv;q=0.9,en;q=0.8'
    }
  }
];

function extractFrequencies(rawText) {
  const mainFreq = {};
  const starFreq = {};

  // 1. HTML-tabeller <table> om svaret är HTML
  const tables = rawText.match(/<table[\s\S]*?<\/table>/gi) || [];
  for (const table of tables) {
    const rows = table.match(/<tr[\s\S]*?<\/tr>/gi) || [];
    const pairs = [];
    for (const row of rows) {
      const cells = (row.match(/<t[dh][\s\S]*?<\/t[dh]>/gi) || [])
        .map(c => c.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
      if (cells.length >= 2) {
        const numMatch = cells[0].match(/^(\d{1,2})$/);
        const freqMatch = cells[1].match(/(\d{2,4})/);
        if (numMatch && freqMatch) {
          pairs.push({ num: Number(numMatch[1]), freq: Number(freqMatch[1]) });
        }
      }
    }
    if (pairs.length >= 45 && pairs.every(p => p.num >= 1 && p.num <= 50)) {
      pairs.forEach(p => { mainFreq[p.num] = p.freq; });
    } else if (pairs.length >= 10 && pairs.length <= 12 && pairs.every(p => p.num >= 1 && p.num <= 12)) {
      pairs.forEach(p => { starFreq[p.num] = p.freq; });
    }
  }

  // 2. Markdown-tabeller "| 20 | 105 |" eller textrader (från Jina Reader eller rensad HTML)
  if (Object.keys(mainFreq).length < 45 || Object.keys(starFreq).length < 10) {
    const lines = rawText
      .replace(/<script[\s\S]*?<\/script>/gi, '\n')
      .replace(/<style[\s\S]*?<\/style>/gi, '\n')
      .replace(/<[^>]+>/g, '\n')
      .split(/\r?\n/)
      .map(l => l.replace(/&nbsp;/g, ' ').trim())
      .filter(Boolean);

    let mode = 'main';
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      if (/stjärnnummer|euro\s*nummer|tilläggsnummer/i.test(line)) {
        mode = 'star';
      } else if (/huvudnummer|dragna nummer/i.test(line) && Object.keys(mainFreq).length < 45) {
        mode = 'main';
      }

      // Matcha Markdown-tabellrad: "| 20 | 105 |" eller "20 | 105"
      const pipeMatch = line.match(/^\|?\s*(\d{1,2})\s*\|\s*(\d{2,4})\b/);
      if (pipeMatch) {
        const n = Number(pipeMatch[1]);
        const f = Number(pipeMatch[2]);
        if (mode === 'main' && n >= 1 && n <= 50 && !mainFreq[n] && f >= 30 && f <= 500) {
          mainFreq[n] = f;
        } else if (mode === 'star' && n >= 1 && n <= 12 && !starFreq[n] && f >= 20 && f <= 500) {
          starFreq[n] = f;
        }
        continue;
      }

      // Matcha två på varandra följande rader: "20" följt av "105"
      if (/^\d{1,2}$/.test(line) && i + 1 < lines.length) {
        const n = Number(line);
        const freqMatch = lines[i + 1].match(/^(\d{2,4})(?:\s*(?:ggr|gånger|times|x|%|\())?$/i);
        if (freqMatch) {
          const f = Number(freqMatch[1]);
          if (mode === 'main' && n >= 1 && n <= 50 && !mainFreq[n] && f >= 30 && f <= 500) {
            mainFreq[n] = f;
          } else if (mode === 'star' && n >= 1 && n <= 12 && !starFreq[n] && f >= 20 && f <= 500) {
            starFreq[n] = f;
          }
        }
      }
    }
  }

  return { mainFreq, starFreq };
}

async function run() {
  for (const src of SOURCES) {
    console.log(`Provar källa: ${src.name}...`);
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);

      const res = await fetch(src.url, {
        headers: src.headers,
        signal: controller.signal
      });
      clearTimeout(timeout);

      console.log(`  HTTP-status: ${res.status}`);
      if (!res.ok) continue;

      const text = await res.text();
      console.log(`  Hämtade ${text.length} tecken.`);

      const { mainFreq, starFreq } = extractFrequencies(text);
      console.log(`  Hittade huvudnummer: ${Object.keys(mainFreq).length}, stjärnnummer: ${Object.keys(starFreq).length}`);

      if (Object.keys(mainFreq).length >= 45 && Object.keys(starFreq).length >= 10) {
        const output = {
          source: TARGET_URL,
          via: src.name,
          updatedAt: new Date().toISOString(),
          mainFreq,
          starFreq
        };
        fs.writeFileSync('stats.json', JSON.stringify(output, null, 2), 'utf-8');
        console.log(`SUCCÉ! Sparade stats.json via ${src.name}.`);
        return;
      } else if (text.length > 500) {
        // Logga ett utdrag om sidan hämtades men formatet behövde finjusteras
        const idx = text.search(/frekvens|dragningar|stat|20\s*\|/i);
        console.log('  Textutdrag:', text.slice(Math.max(0, idx - 100), idx + 800));
      }
    } catch (err) {
      console.log(`  Misslyckades (${src.name}):`, err.message);
    }
  }

  throw new Error('Ingen av källorna kunde hämta fullständig statistik från euro-jackpot.net.');
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
