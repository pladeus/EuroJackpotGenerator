import fs from 'node:fs';

const FREQ_URL = 'https://www.euro-jackpot.net/sv/statistik/nummerfrekvens';

function extractFrequencies(rawText) {
  const mainFreq = {};
  const starFreq = {};

  // Rensa bort Markdown-länkar och fetstil
  const cleaned = rawText
    .replace(/\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\*\*/g, '')
    .replace(/__/g, '');

  const lines = cleaned
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);

  let section = 'main';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Byt till stjärnnummer/euro-nummer när vi passerar rubriken
    if (/euro-?nummer|stjärnnummer|tilläggsnummer/i.test(line) && !/huvudnummer/i.test(line)) {
      section = 'star';
    } else if (/huvudnummer/i.test(line) && Object.keys(mainFreq).length < 45) {
      section = 'main';
    }

    // Matcha Markdown-tabellrad: "| 20 | 105 | ..."
    if (line.startsWith('|')) {
      const cols = line
        .split('|')
        .map(c => c.trim())
        .filter(Boolean);

      if (cols.length >= 2 && /^\d{1,2}$/.test(cols[0])) {
        const n = Number(cols[0]);
        const freqMatch = cols[1].match(/^(\d{2,4})\b/);
        if (freqMatch) {
          const f = Number(freqMatch[1]);
          if (section === 'main' && n >= 1 && n <= 50 && !mainFreq[n] && f >= 30 && f <= 800) {
            mainFreq[n] = f;
          } else if (section === 'star' && n >= 1 && n <= 12 && !starFreq[n] && f >= 20 && f <= 800) {
            starFreq[n] = f;
          }
        }
      }
      continue;
    }

    // Matcha två rader i följd: rad i = "20", rad i+1 = "105"
    if (/^\d{1,2}$/.test(line) && i + 1 < lines.length) {
      const n = Number(line);
      const nextMatch = lines[i + 1].match(/^(\d{2,4})(?:\s*(?:ggr|gånger|times|x|%|\())?$/i);
      if (nextMatch) {
        const f = Number(nextMatch[1]);
        if (section === 'main' && n >= 1 && n <= 50 && !mainFreq[n] && f >= 30 && f <= 800) {
          mainFreq[n] = f;
        } else if (section === 'star' && n >= 1 && n <= 12 && !starFreq[n] && f >= 20 && f <= 800) {
          starFreq[n] = f;
        }
      }
    }
  }

  return { mainFreq, starFreq, cleaned };
}

async function run() {
  const jinaUrl = `https://r.jina.ai/${FREQ_URL}`;
  console.log('Hämtar nummerfrekvens via Jina Reader:', jinaUrl);

  const res = await fetch(jinaUrl, {
    headers: { 'Accept': 'text/plain', 'X-Return-Format': 'markdown' }
  });

  if (!res.ok) {
    throw new Error(`Jina Reader svarade HTTP ${res.status}`);
  }

  const text = await res.text();
  console.log(`Hämtade ${text.length} tecken.`);

  const { mainFreq, starFreq, cleaned } = extractFrequencies(text);
  console.log(`Hittade huvudnummer: ${Object.keys(mainFreq).length}, stjärnnummer: ${Object.keys(starFreq).length}`);

  if (Object.keys(mainFreq).length < 45 || Object.keys(starFreq).length < 10) {
    const idx = cleaned.search(/huvudnummer|frekvens|nummer/i);
    console.log('Utdrag från sidan:', cleaned.slice(Math.max(0, idx - 50), idx + 2500));
    throw new Error(`Behöver finjustera tolkningen (huvud: ${Object.keys(mainFreq).length}, stjärnor: ${Object.keys(starFreq).length})`);
  }

  const output = {
    source: FREQ_URL,
    via: 'Jina Reader + GitHub Actions',
    updatedAt: new Date().toISOString(),
    mainFreq,
    starFreq
  };

  fs.writeFileSync('stats.json', JSON.stringify(output, null, 2), 'utf-8');
  console.log('SUCCÉ! Sparade stats.json med samtliga nummerfrekvenser.');
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
