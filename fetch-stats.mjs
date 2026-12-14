import fs from 'node:fs';

const URL = 'https://www.euro-jackpot.net/sv/statistik';

async function run() {
  console.log('Hämtar statistik från', URL);
  const res = await fetch(URL, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      'Accept-Language': 'sv-SE,sv;q=0.9,en;q=0.8'
    }
  });

  if (!res.ok) {
    throw new Error(`HTTP-fel ${res.status} vid hämtning av euro-jackpot.net`);
  }

  const html = await res.text();
  const mainFreq = {};
  const starFreq = {};

  // Extrahera alla tabeller i HTML-koden
  const tables = html.match(/<table[\s\S]*?<\/table>/gi) || [];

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

  if (Object.keys(mainFreq).length < 45 || Object.keys(starFreq).length < 10) {
    throw new Error(`Hittade för få nummer (huvud: ${Object.keys(mainFreq).length}, stjärnor: ${Object.keys(starFreq).length})`);
  }

  const output = {
    source: URL,
    updatedAt: new Date().toISOString(),
    mainFreq,
    starFreq
  };

  fs.writeFileSync('stats.json', JSON.stringify(output, null, 2), 'utf-8');
  console.log('Sparade stats.json med', Object.keys(mainFreq).length, 'huvudnummer och', Object.keys(starFreq).length, 'stjärnnummer.');
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
