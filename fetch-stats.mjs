import fs from 'node:fs';

const URL = 'https://www.euro-jackpot.net/sv/statistik';

async function run() {
  console.log('Hämtar statistik från', URL);
  const res = await fetch(URL, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'sv-SE,sv;q=0.9,en;q=0.8'
    }
  });

  console.log('HTTP-status:', res.status);
  const html = await res.text();
  console.log('Hämtad HTML-längd:', html.length, 'tecken');

  // Kontrollera om Cloudflare eller bot-skydd stoppade anropet
  if (html.includes('cf-browser-verification') || html.includes('Just a moment...') || html.length < 3000) {
    console.log('Svar från servern (första 600 tecken):', html.slice(0, 600));
    throw new Error('Sidan skyddas av bot-filter eller returnerade för lite innehåll.');
  }

  const mainFreq = {};
  const starFreq = {};

  // Metod 1: Klassiska HTML-tabeller <table>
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

  // Metod 2: Rensa HTML-taggar till rena textrader och leta efter mönster som "20" följt av "105" (eller "105 gånger")
  if (Object.keys(mainFreq).length < 45 || Object.keys(starFreq).length < 10) {
    const textLines = html
      .replace(/<script[\s\S]*?<\/script>/gi, '\n')
      .replace(/<style[\s\S]*?<\/style>/gi, '\n')
      .replace(/<[^>]+>/g, '\n')
      .split(/\r?\n/)
      .map(l => l.replace(/&nbsp;/g, ' ').trim())
      .filter(Boolean);

    let mode = 'main';
    for (let i = 0; i < textLines.length; i++) {
      const line = textLines[i];

      if (/stjärnnummer|euro\s*nummer|tilläggsnummer/i.test(line)) {
        mode = 'star';
      } else if (/huvudnummer|dragna nummer/i.test(line) && Object.keys(mainFreq).length < 45) {
        mode = 'main';
      }

      // Matcha t.ex. rad i = "20" och rad i+1 = "105" eller "105 ggr" eller "105 gånger"
      if (/^\d{1,2}$/.test(line) && i + 1 < textLines.length) {
        const n = Number(line);
        const nextLine = textLines[i + 1];
        const freqMatch = nextLine.match(/^(\d{2,4})(?:\s*(?:ggr|gånger|times|x|%|\())?$/i);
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

  console.log('Hittade huvudnummer:', Object.keys(mainFreq).length, 'stjärnnummer:', Object.keys(starFreq).length);

  if (Object.keys(mainFreq).length < 45 || Object.keys(starFreq).length < 10) {
    // Skriv ut ett litet utdrag runt "Frekvens" eller "20" så vi ser exakt hur HTML-strukturen ser ut i loggen
    const idx = html.search(/frekvens|dragningar|stat/i);
    console.log('HTML-utdrag för felsökning:', html.slice(Math.max(0, idx - 200), idx + 1200));
    throw new Error(`Hittade för få nummer (huvud: ${Object.keys(mainFreq).length}, stjärnor: ${Object.keys(starFreq).length})`);
  }

  const output = {
    source: URL,
    updatedAt: new Date().toISOString(),
    mainFreq,
    starFreq
  };

  fs.writeFileSync('stats.json', JSON.stringify(output, null, 2), 'utf-8');
  console.log('KLAR! Sparade stats.json.');
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
