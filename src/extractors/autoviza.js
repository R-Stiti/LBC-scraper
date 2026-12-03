const USAGE_LABELS = [
  'Location courte-durée',
  'Démonstration',
  'Auto-école',
  'Taxi/VTC',
  'Administratif'
];

const DATE_LINE_REGEX = /^(?:19|20)\d{2}\s*,\s*[a-zà-ÿ]+$/i;
const KM_LINE_REGEX = /^(\d[\d\s\u00a0\u202f]*)\s*km$/i;

function fetchUrlText(url) {
  return new Promise((resolve, reject) => {
    GM_xmlhttpRequest({
      method: 'GET',
      url,
      timeout: 12000,
      onload: (resp) => {
        if (resp.status >= 200 && resp.status < 400 && resp.responseText) {
          resolve(resp.responseText);
        } else {
          reject(new Error(`Autoviza HTTP ${resp.status}`));
        }
      },
      onerror: () => reject(new Error('Erreur reseau Autoviza')),
      ontimeout: () => reject(new Error('Timeout Autoviza'))
    });
  });
}

function cleanLines(rootEl) {
  return (rootEl.innerText || rootEl.textContent || '')
    .split('\n')
    .map((l) => l.replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function parseAutovizaHtml(html, url) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const fullText = (doc.body?.textContent || '').replace(/[\u00a0\u202f]/g, ' ');

  // 1. Usages spéciaux (location, taxi, auto-école...)
  const usages = {};
  const usagesDetectes = [];
  USAGE_LABELS.forEach((label) => {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`${escaped}\\s*(Non d[eé]tect[eé]|D[eé]tect[eé])`, 'i');
    const m = fullText.match(re);
    if (m) {
      const val = m[1].trim();
      usages[label] = val;
      if (!/^non\s/i.test(val)) {
        usagesDetectes.push(label);
      }
    }
  });

  // 2. Timeline "Historique du véhicule" (balises <ol><li>)
  const evenements = [];
  const listItems = Array.from(doc.querySelectorAll('ol li'));

  listItems.forEach((li) => {
    const lines = cleanLines(li);
    if (lines.length === 0) return;

    const joined = lines.join(' | ');
    const looksLikeEvent =
      lines.some((l) => DATE_LINE_REGEX.test(l)) ||
      /importation|mise en circulation|changement de titulaire|kilom[eé]trage|sans informations|contr[oô]le technique|sinistre|expertise/i.test(joined);

    if (!looksLikeEvent) return;

    let proprietaire = null;
    let date = null;
    let km = null;
    const rest = [];

    lines.forEach((line) => {
      if (proprietaire === null && /^(\d{1,2}|\?)$/.test(line)) {
        proprietaire = line === '?' ? '?' : Number(line);
        return;
      }
      if (!date && DATE_LINE_REGEX.test(line)) {
        date = line;
        return;
      }
      const kmMatch = line.match(KM_LINE_REGEX);
      if (km === null && kmMatch) {
        km = Number(kmMatch[1].replace(/\s/g, ''));
        return;
      }
      if (/^d[eé]partement$/i.test(line)) {
        return;
      }
      rest.push(line);
    });

    const evenement = rest[0] || '';
    const detail = rest.slice(1).join(' - ') || null;

    evenements.push({
      date,
      km,
      proprietaire,
      evenement,
      detail
    });
  });

  // 3. Détection automatique des alertes (import, trou d'historique, baisse km)
  const alertes = [];
  let maxOwners = 0;

  evenements.forEach((ev) => {
    if (typeof ev.proprietaire === 'number' && ev.proprietaire > maxOwners) {
      maxOwners = ev.proprietaire;
    }
    const text = `${ev.evenement} ${ev.detail || ''}`;
    if (/importation/i.test(text)) {
      alertes.push(`Vehicule importe (${ev.date || 'date inconnue'})`);
    }
    if (/sans informations/i.test(text)) {
      alertes.push(ev.detail || ev.evenement);
    }
    if (/sinistre|accident|vge|vei/i.test(text)) {
      alertes.push(`Evenement sinistre/expertise detecte (${ev.date || ''})`);
    }
  });

  if (usagesDetectes.length > 0) {
    alertes.push(`Usage special detecte : ${usagesDetectes.join(', ')}`);
  }

  // Vérification chronologique du kilométrage (Autoviza liste du plus récent au plus ancien)
  const kmChrono = evenements
    .filter((ev) => typeof ev.km === 'number' && ev.km > 0)
    .slice()
    .reverse();

  for (let i = 1; i < kmChrono.length; i++) {
    const prev = kmChrono[i - 1];
    const curr = kmChrono[i];
    if (curr.km < prev.km - 500) {
      alertes.push(
        `Baisse de kilometrage relevee : ${prev.km} km (${prev.date || '?'}) -> ${curr.km} km (${curr.date || '?'})`
      );
    }
  }

  return {
    statut: evenements.length > 0 ? 'ok' : 'partiel',
    url,
    nb_proprietaires_detectes: maxOwners || null,
    usages_speciaux: usages,
    alertes: [...new Set(alertes)],
    evenements
  };
}

export async function fetchAutovizaReport(url) {
  if (!url) return null;
  try {
    const html = await fetchUrlText(url);
    return parseAutovizaHtml(html, url);
  } catch (err) {
    console.warn('[LBC Universal Exporter] Autoviza indisponible:', err);
    return {
      statut: 'indisponible',
      url,
      erreur: err.message || String(err),
      alertes: [],
      evenements: []
    };
  }
}
