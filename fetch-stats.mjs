import fs from 'node:fs';

const BASE_STATS_URL = 'https://www.euro-jackpot.net/sv/statistik';

async function fetchViaJina(targetUrl) {
  const jinaUrl = `https://r.jina.ai/${targetUrl}`;
  console.log('Hämtar via Jina Reader:', jinaUrl);
  const res = await fetch(jinaUrl, {
    headers: { 'Accept': 'text/plain', 'X-Return-Format': 'markdown' }
  });
  if (!res.ok) {
    throw new Error(`Jina Reader svarade HTTP ${res.status} för ${targetUrl}`);
  }
  return await res.text();
}

function extractFrequenciesFromFrequencyPage(rawText) {
  const mainFreq = {};
  const starFreq = {};

  // Ta bort URL-parenteser i länkar men behåll texten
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

    // Matcha Markdown-tabellrad: "| 20 | 105 | ..." eller "| 20 | 105 ggr | ..."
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
          if (section === 'main' && n >= 1 && n <= 50 && !mainFreq[n] && f >= 30 && f <= 600) {
            mainFreq[n] = f;
          } else if (section === 'star' && n >= 1 && n <= 12 && !starFreq[n] && f >= 20 && f <= 600) {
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
        if (section === 'main' && n >= 1 && n <= 50 && !mainFreq[n] && f >= 30 && f <= 600) {
          mainFreq[n] = f;
        } else if (section === 'star' && n >= 1 && n <= 12 && !starFreq[n] && f >= 20 && f <= 600) {
          starFreq[n] = f;
        }
      }
    }
  }

  return { mainFreq, starFreq, cleaned };
}

async function run() {
  // Steg 1: Hämta huvudsidan för att hitta exakt länk till "nummerrelaterad statistik"
  const mainPageMd = await fetchViaJina(BASE_STATS_URL);

  const linkMatches = [...mainPageMd.matchAll(/\[([^\]]+)\]\((https?:\/\/www\.euro-jackpot\.net\/sv\/statistik[^)]+)\)/gi)];
  const discoveredUrls = linkMatches.map(m => m[2]);
  console.log('Hittade statistik-undersidor:', [...new Set(discoveredUrls)]);

  // Prioritera länken som hör till nummerrelaterad statistik / frekvens, följt av kända adresser
  const candidateUrls = [
    ...linkMatches
      .filter(m => /nummer|frekvens/i.test(m[1] + ' ' + m[2]))
      .map(m => m[2]),
    'https://www.euro-jackpot.net/sv/statistik/nummerfrekvens',
    'https://www.euro-jackpot.net/sv/statistik/nummerstatistik',
    ...discoveredUrls
  ];

  const uniqueCandidates = [...new Set(candidateUrls)];

  for (const url of uniqueCandidates) {
    try {
      const subMd = await fetchViaJina(url);
      const { mainFreq, starFreq, cleaned } = extractFrequenciesFromFrequencyPage(subMd);
      console.log(`Resultat från ${url} -> huvudnummer: ${Object.keys(mainFreq).length}, stjärnnummer: ${Object.keys(starFreq).length}`);

      if (Object.keys(mainFreq).length >= 45 && Object.keys(starFreq).length >= 10) {
        const output = {
          source: url,
          via: 'Jina Reader + GitHub Actions',
          updatedAt: new Date().toISOString(),
          mainFreq,
          starFreq
        };
        fs.writeFileSync('stats.json', JSON.stringify(output, null, 2), 'utf-8');
        console.log('SUCCÉ! Sparade komplett stats.json från', url);
        return;
      } else {
        const idx = cleaned.search(/frekvens|huvudnummer|dragna/i);
        console.log('Utdrag från undersida:', cleaned.slice(Math.max(0, idx - 50), idx + 1500));
      }
    } catch (err) {
      console.log('Hoppar över', url, '-', err.message);
    }
  }

  throw new Error('Kunde inte extrahera nummerfrekvenser från någon av undersidorna.');
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
