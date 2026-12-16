// Legge il volantino Coop Firenze del negozio di Pontassieve e scrive offerte.json
// (in cima al repo, servito da GitHub Pages insieme all'app).
// Fonte: le stesse chiamate che fa la pagina "Offerte e volantini" di coopfirenze.it:
//   1. dati del negozio, con l'elenco dei volantini attivi (PDF);
//   2. il testo del PDF che il sito stesso estrae (rendition "cqdam.text.txt").
// Nessuna dipendenza: serve solo Node 20+.
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const SITO = 'https://www.coopfirenze.it';
const NEGOZIO = process.env.COOP_NEGOZIO || '001044'; // PONTASSIEVE, P.zza Del Vivo 11
const USCITA = process.argv[2] || 'offerte.json';
const TESTO_GREZZO = process.env.SALVA_TESTO; // solo per le prove

async function scarica(percorso, tipo = 'json') {
  const url = SITO + encodeURI(percorso);
  for (let tentativo = 1; ; tentativo++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (lista spesa personale; una lettura al giorno)', Accept: tipo === 'json' ? 'application/json' : 'text/plain' } });
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      return tipo === 'json' ? r.json() : r.text();
    } catch (e) {
      if (tentativo >= 3) throw e;
      await new Promise((ok) => setTimeout(ok, 5000 * tentativo));
    }
  }
}

// ---------- lettura del testo del volantino ----------

const STOP = [
  /^(NON )?SOCI$/, /^OPPURE$/, /^ORIGINE /, /^PIÙ VALORE/, /^ESCLUSIVA SOCI/, /^IN ESCLUSIVA/i, /^MAX \d/, /^PER CARTA SOCIO/,
  /^DA NON PERDERE/, /^NUOVO$/, /^RACCOLTO$/, /^100% /, /^(DAL|AL|FINO AL) \d/, /^\*/, /^LOGO /, /^DISPONIBILI/, /^SE SEI SOCIO/, /^(GENNAIO|FEBBRAIO|MARZO|APRILE|MAGGIO|GIUGNO|LUGLIO|AGOSTO|SETTEMBRE|OTTOBRE|NOVEMBRE|DICEMBRE)\b/,
  /^UNA BUONA SPESA/, /^SOLO ALLA COOP/, /^OFFERTE VALIDE/, /^PUNTI$/, /^SPESA IN$/, /^CARTA$/, /^SE PAGHI/, /^OGNI \d/, /^RICETTA/, /^INGREDIENTI/,
  /^SCONTO/, /^CONTO S/, /^TUTTO IL GUSTO/, /^PREZZO/, /^NOVITÀ$/, /^PROMO/, /^COLLEZIONA/, /^\d+$/, /^ALL'INTERNO/,
];

const pulisci = (s) => s
  .replace(/n\s?vece di i/g, 'invece di')
  .replace(/^CONTO S (\d{1,2})%/, 'SCONTO -$1%')
  .replace(/‐�\s*/g, '-')
  .replace(/-(\d{2})\1%%/g, '-$1%') // "-3030%%" (doppione del PDF)
  .replace(/%%/g, '%')
  .replace(/\s+/g, ' ')
  .trim();

const lettere = (s) => s.replace(/[^A-Za-zÀ-ÿ]/g, '');
function eNome(riga) {
  if (riga.length < 3 || /€|%/.test(riga)) return false;
  const l = lettere(riga);
  if (l.length < 3) return false;
  const maiuscole = l.replace(/[^A-ZÀ-Þ]/g, '').length;
  if (maiuscole / l.length < 0.85) return false;
  return !STOP.some((re) => re.test(riga));
}
const eDettaglio = (riga) => /^(x\d|\d+([.,]\d+)?\s?(g|kg|ml|cl|l|litr)|conf|vari |vaso|\d+x\d)/i.test(riga);
const numero = (s) => Number(s.replace(/\./g, '').replace(',', '.'));
const capitalizza = (s) => {
  const t = s.toLowerCase().replace(/\s+/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

export function leggiOfferte(testo) {
  // prezzi spezzati su due righe: "€2’\n76" -> "€ 2,76"
  testo = testo.replace(/€\s?(\d+)[’']\s*\n\s*(\d{2})\b/g, '€ $1,$2');
  const righe = testo.split(/\r?\n/).map(pulisci).filter(Boolean);
  const offerte = [];
  let cur = null;
  let ultimaEraNome = false;

  const chiudi = () => {
    if (cur && !cur.prezzo && cur.prezzoKg) { cur.prezzo = cur.prezzoKg.p; cur.unita = 'al ' + cur.prezzoKg.u; }
    if (cur && cur.nome.length && (cur.prezzo || cur.sconto) && !(cur.prezzo > 60)) {
      const nomeRighe = cur.nome.slice(-4);
      const alKg = cur.unita === 'al kg' || cur.unita === 'al litro';
      const calcolato = cur.prezzo && cur.prezzoPieno && alKg === !!cur.pienoAlKg
        ? Math.round((1 - cur.prezzo / cur.prezzoPieno) * 100) : null;
      offerte.push({
        nome: capitalizza(nomeRighe.join(' ')),
        formato: cur.formato || '',
        prezzo: cur.prezzo || null,
        prezzoPieno: cur.prezzoPieno || null,
        unita: cur.unita || '',
        sconto: cur.sconto || (calcolato > 0 && calcolato < 90 ? calcolato : null),
        soloSoci: !!cur.soloSoci,
      });
    }
    cur = null;
  };

  for (const riga of righe) {
    if (eNome(riga)) {
      if (!ultimaEraNome) { chiudi(); cur = { nome: [] }; }
      cur.nome.push(riga.replace(/\s*-\s*$/, ''));
      ultimaEraNome = true;
      continue;
    }
    ultimaEraNome = false;
    if (!cur) continue;
    if (/^(SOCI|ESCLUSIVA SOCI|IN ESCLUSIVA PER I SOCI)/i.test(riga) && !cur.prezzo) cur.soloSoci = true;
    if (!cur.formato && !cur.prezzo && eDettaglio(riga)) { cur.formato = riga.replace(/\s*-\s*$/, ''); continue; }
    const pieno = riga.match(/invece di € ?(\d+(?:[.,]\d+)?)/);
    if (pieno && !cur.prezzoPieno) { cur.prezzoPieno = numero(pieno[1]); cur.pienoAlKg = /al (kg|litro)/.test(riga); }
    const sconto = riga.match(/-\s?(\d{1,2})%/);
    if (sconto && !cur.sconto) cur.sconto = Number(sconto[1]);
    // "-50% € 19,50": il prezzo scontato segue la percentuale, quello di prima era il pieno
    const dopo = riga.match(/-\s?\d{1,2}% € ?(\d+,\d{2})/);
    if (dopo && cur.prezzo && !cur.prezzoPieno) { cur.prezzoPieno = cur.prezzo; cur.prezzo = numero(dopo[1]); cur.unita = ''; continue; }
    if (pieno || cur.prezzo) continue;
    const kg = riga.match(/^€ ?(\d+(?:,\d+)?) al (kg|litro)$/);
    if (kg) { if (!cur.prezzoKg) cur.prezzoKg = { p: numero(kg[1]), u: kg[2] }; continue; }
    // primo prezzo "vero" (a confezione o al pezzo)
    const p = riga.match(/^€ ?(\d+(?:,\d{1,2})?)(?!\d)(?:\s*(a conf\.|cad\.))?/);
    if (p) { cur.prezzo = numero(p[1]); cur.unita = p[2] || ''; }
  }
  chiudi();

  // doppioni (stesso nome): tengo il primo
  const visti = new Set();
  return offerte.filter((o) => {
    const k = o.nome.toLowerCase();
    if (visti.has(k)) return false;
    visti.add(k);
    return o.nome.length <= 80;
  });
}

// ---------- programma ----------

async function main() {
  const negozio = await scarica(`/negozi-e-promo/offerte-e-volantini.puntovendita.store.json?code=${NEGOZIO}`);
  const ora = Date.now();
  const volantini = (negozio.flyers || [])
    .filter((f) => f.folder !== 'cataloghi' && f.renditions?.['cqdam.text.txt'])
    .filter((f) => !f.flyerValidityEnd || Date.parse(f.flyerValidityEnd) >= ora);

  const uscita = { negozio: negozio.descrizione || 'PONTASSIEVE', aggiornato: new Date().toISOString(), volantini: [] };
  for (const f of volantini) {
    const testo = await scarica(f.renditions['cqdam.text.txt'], 'text');
    if (TESTO_GREZZO) { mkdirSync(TESTO_GREZZO, { recursive: true }); writeFileSync(`${TESTO_GREZZO}/${f.pdfName}.txt`, testo); }
    const offerte = leggiOfferte(testo);
    uscita.volantini.push({
      titolo: f.title,
      dal: f.flyerValidityStart || f.dateOn || null,
      al: f.flyerValidityEnd || f.dateOff || null,
      pdf: SITO + encodeURI(f.uri),
      offerte,
    });
    console.log(`${f.title} (${f.flyerValidityStart?.slice(0, 10)} → ${f.flyerValidityEnd?.slice(0, 10)}): ${offerte.length} offerte`);
  }

  // Se il sito non risponde come previsto, non cancello le offerte già pubblicate.
  const totale = uscita.volantini.reduce((n, v) => n + v.offerte.length, 0);
  if (!totale && existsSync(USCITA)) { console.log('Nessuna offerta letta: lascio il file com\'era.'); return; }

  // Riscrivo solo se le offerte sono cambiate (così non nasce un commit al giorno).
  if (existsSync(USCITA)) {
    const vecchio = JSON.parse(readFileSync(USCITA, 'utf8'));
    if (JSON.stringify(vecchio.volantini) === JSON.stringify(uscita.volantini)) { console.log('Nessun cambiamento.'); return; }
  }
  mkdirSync(dirname(USCITA) || '.', { recursive: true });
  writeFileSync(USCITA, JSON.stringify(uscita, null, 1) + '\n');
  console.log('Scritto', USCITA, totale, 'offerte');
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });
