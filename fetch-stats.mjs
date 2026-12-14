import fs from 'node:fs';

const TARGET_URL = 'https://www.euro-jackpot.net/sv/statistik';

function extractFrequencies(rawText) {
  const mainFreq = {};
  const starFreq = {};

  // Rensa bort Markdown-länkar [text](url) så inte URL-siffror stör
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

    // Byt sektion när vi passerar rubriken för stjärnnummer / euronummer
    if (/stjärnnummer|euro\s*nummer|tilläggsnummer/i.test(line) && !/huvudnummer/i.test(line)) {
      section = 'star';
    } else if (/huvudnummer/i.test(line) && Object.keys(mainFreq).length < 45) {
      section = 'main';
    }

    // Matcha olika par-format på samma rad:
    // t.ex. "| 20 | 105 |", "20 | 105", "20 - 105", "20: 105", "20   105"
    const sameLineMatch = line.match(/^\|?\s*(\d{1,2})\s*(?:\||-|:|\s{2,}|\t)\s*(\d{2,4})\b/);
    if (sameLineMatch) {
      const n = Number(sameLineMatch[1]);
      const f = Number(sameLineMatch[2]);
      if (section === 'main' && n >= 1 && n <= 50 && !mainFreq[n] && f >= 30 && f <= 500) {
        mainFreq[n] = f;
      } else if (section === 'star' && n >= 1 && n <= 12 && !starFreq[n] && f >= 20 && f <= 500) {
        starFreq[n] = f;
      }
      continue;
    }

    // Matcha två på varandra följande rader: t.ex. rad i = "20" och rad i+1 = "105" (eller "105 gånger" / "105 ggr")
    if (/^\|?\s*\d{1,2}\s*\|?$/.test(line) && i + 1 < lines.length) {
      const n = Number(line.replace(/\|/g, '').trim());
      const next = lines[i + 1].replace(/\|/g, '').trim();
      const nextMatch = next.match(/^(\d{2,4})(?:\s*(?:ggr|gånger|times|x|%|\())?$/i);
      if (nextMatch) {
        const f = Number(nextMatch[1]);
        if (section === 'main' && n >= 1 && n <= 50 && !mainFreq[n] && f >= 30 && f <= 500) {
          mainFreq[n] = f;
        } else if (section === 'star' && n >= 1 && n <= 12 && !starFreq[n] && f >= 20 && f <= 500) {
          starFreq[n] = f;
        }
      }
    }
  }

  return { mainFreq, starFreq, cleaned };
}

async function run() {
  const jinaUrl = `https://r.jina.ai/${TARGET_URL}`;
  console.log('Hämtar via Jina Reader:', jinaUrl);

  const res = await fetch(jinaUrl, {
    headers: { 'Accept': 'text/plain', 'X-Return-Format': 'markdown' }
  });

  if (!res.ok) {
    throw new Error(`Jina Reader svarade med HTTP ${res.status}`);
  }

  const text = await res.text();
  console.log(`Hämtade ${text.length} tecken.`);

  const { mainFreq, starFreq, cleaned } = extractFrequencies(text);
  console.log(`Hittade huvudnummer: ${Object.keys(mainFreq).length}, stjärnnummer: ${Object.keys(starFreq).length}`);

  if (Object.keys(mainFreq).length < 45 || Object.keys(starFreq).length < 10) {
    // Skriv ut hela innehållet efter språkmenyn (från tecken 2500 till 9500) så vi ser exakt formatet
    console.log('--- INNEHÅLL FRÅN SIDAN (tecken 2500-9500) ---');
    console.log(cleaned.slice(2500, 9500));
    throw new Error('Behöver justera mönstermatchningen efter innehållet ovan.');
  }

  const output = {
    source: TARGET_URL,
    via: 'Jina Reader',
    updatedAt: new Date().toISOString(),
    mainFreq,
    starFreq
  };

  fs.writeFileSync('stats.json', JSON.stringify(output, null, 2), 'utf-8');
  console.log('SUCCÉ! Sparade stats.json.');
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
