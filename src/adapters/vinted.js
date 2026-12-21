import { parseVintedUrl } from '../utils/format.js';

const SHOW_ORIGINAL_RE = /(?:voir|afficher)\s+(?:le\s+texte\s+|l['’])?original|texte\s+original|(?:see|show|view)\s+original/i;
const SHOW_TRANSLATION_RE = /^(?:traduire|translate)(?:\b|$)|voir\s+la\s+traduction|afficher\s+la\s+traduction|(?:see|show|view)\s+translation/i;
const EXPAND_DESC_RE = /^(?:plus|voir plus|lire la suite|afficher plus|more|read more|\.{3}\s*plus)$/i;
const IGNORED_SPEC_KEYS_RE = /^(?:acheter|message|envoyer un message|faire une offre|favoris|partager|signaler|protection acheteurs|frais de port|en savoir plus|paiement|livraison|suivre|contacter|voir le profil)$/i;
const IGNORED_SPEC_VALS_RE = /^(?:acheter|message|faire une offre|suivre|voir plus|plus|moins)$/i;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function cleanVintedUrl(url) {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`;
  } catch {
    return String(url || '').split('?')[0];
  }
}

function normalizeCmp(str) {
  return String(str || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function hasDistinctPair(a, b) {
  const na = normalizeCmp(a);
  const nb = normalizeCmp(b);
  return Boolean(na && nb && na !== nb);
}

function parseMoney(val) {
  if (val == null) return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'object') {
    return parseMoney(val.amount ?? val.numeric ?? val.value);
  }
  const cleaned = String(val).replace(/\s/g, '').replace(',', '.');
  const m = cleaned.match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : null;
}

function formatDateIso(ts) {
  if (!ts) return null;
  if (typeof ts === 'number') {
    const ms = ts < 1e12 ? ts * 1000 : ts;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? String(ts) : d.toISOString();
}

function normalizeVintedPhotoUrl(url) {
  if (!url) return null;
  if (/avatar|50x50|100x100|icon/i.test(url)) return null;
  return url;
}

function readCleanText(el) {
  if (!el) return '';
  const clone = el.cloneNode(true);
  clone.querySelectorAll('button, [role="button"], script, style, svg').forEach((n) => n.remove());
  clone.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  clone.querySelectorAll('p, div, li').forEach((blk) => blk.append('\n'));
  return (clone.textContent || '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\n\s*(?:plus|moins|voir plus|voir moins|read more|show less)\s*$/i, '')
    .trim();
}

function getDescEl(doc) {
  return (
    doc.querySelector('[itemprop="description"]') ||
    doc.querySelector('[data-testid="item-description"]')
  );
}

function readTitle(doc) {
  return (
    doc.querySelector('[data-testid="item-page-summary-plugin"] h1')?.textContent?.trim() ||
    doc.querySelector('h1')?.textContent?.trim() ||
    ''
  );
}

function readCurrentPair(doc) {
  return {
    title: readTitle(doc),
    desc: readCleanText(getDescEl(doc))
  };
}

async function expandTruncatedDescription(descEl) {
  if (!descEl) return false;
  const scope = descEl.parentElement || descEl;
  const candidates = scope.querySelectorAll('button, [role="button"]');
  for (const el of candidates) {
    const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (EXPAND_DESC_RE.test(txt)) {
      el.click();
      await sleep(180);
      return true;
    }
  }
  return false;
}

function getToggleScopes(descEl) {
  const scopes = [];
  let node = descEl;
  for (let i = 0; i < 4 && node && node !== document.body; i++) {
    if (node.querySelector('[data-testid="grid-item"], .feed-grid__item')) break;
    scopes.push(node);
    node = node.parentElement;
  }
  const summary = document.querySelector('[data-testid="item-page-summary-plugin"]');
  if (summary && !scopes.includes(summary)) scopes.push(summary);
  const aside = descEl?.closest('aside, section');
  if (aside && !scopes.includes(aside) && !aside.querySelector('[data-testid="grid-item"]')) {
    scopes.push(aside);
  }
  return scopes;
}

function findTranslationToggle(descEl) {
  const scopes = getToggleScopes(descEl);
  for (const scope of scopes) {
    const candidates = scope.querySelectorAll('button, [role="button"], a');
    for (const el of candidates) {
      if (el.closest('header, nav, footer, [data-testid="grid-item"], [data-testid*="comment"], [data-testid*="review"]')) {
        continue;
      }
      if (el.tagName === 'A') {
        const href = el.getAttribute('href') || '';
        if (href && href !== '#' && !href.startsWith('javascript:')) continue;
      }
      const label = [el.textContent, el.getAttribute('aria-label')]
        .filter(Boolean)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!label || label.length > 80) continue;

      if (SHOW_ORIGINAL_RE.test(label)) {
        return { el, mode: 'viewing_translated', scope };
      }
      if (SHOW_TRANSLATION_RE.test(label)) {
        return { el, mode: 'viewing_original', scope };
      }
    }
  }
  return null;
}

function detectSourceLanguage(scopes, descEl) {
  const langAttr = descEl?.getAttribute('lang') || descEl?.closest('[lang]')?.getAttribute('lang');
  if (langAttr && !/^fr(-|$)/i.test(langAttr) && langAttr !== document.documentElement.lang) {
    return langAttr;
  }
  for (const scope of scopes) {
    const nodes = scope.querySelectorAll('span, p, div, small');
    for (const n of nodes) {
      if (n.children.length > 2) continue;
      const t = (n.textContent || '').replace(/\s+/g, ' ').trim();
      if (!t || t.length > 120) continue;
      const m =
        t.match(/traduit(?:e)?\s+(?:de\s+l['’]|du\s+|de\s+|depuis\s+(?:l['’]|le\s+|la\s+)?)(.+?)(?:\s+par\s+|\s*[·|•]|$)/i) ||
        t.match(/langue\s+d['’]origine\s*:\s*([^\n·|•]+)/i) ||
        t.match(/translated\s+from\s+([^\n·|•]+?)(?:\s+by\s+|\s*[·|•]|$)/i);
      if (m && m[1]) return m[1].trim();
    }
  }
  return null;
}

async function waitForPairChange(before, timeoutMs = 3000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    await sleep(100);
    await expandTruncatedDescription(getDescEl(document));
    const curr = readCurrentPair(document);
    if (hasDistinctPair(curr.desc, before.desc) || hasDistinctPair(curr.title, before.title)) {
      await sleep(150);
      await expandTruncatedDescription(getDescEl(document));
      return { changed: true, pair: readCurrentPair(document) };
    }
  }
  return { changed: false, pair: readCurrentPair(document) };
}

async function captureLiveBilingualTexts(onStatus) {
  const descEl = getDescEl(document);
  await expandTruncatedDescription(descEl);
  const before = readCurrentPair(document);
  const scopes = getToggleScopes(descEl);
  let sourceLang = detectSourceLanguage(scopes, descEl);
  const toggle = findTranslationToggle(descEl);

  if (!toggle) {
    return {
      hasToggle: false,
      hasBoth: false,
      mode: null,
      before,
      sourceLang
    };
  }

  if (onStatus) {
    onStatus(toggle.mode === 'viewing_translated' ? 'Texte original...' : 'Traduction...');
  }

  toggle.el.click();
  const { changed, pair: after } = await waitForPairChange(before, 3000);

  if (!sourceLang) {
    const newDescEl = getDescEl(document);
    sourceLang = detectSourceLanguage(getToggleScopes(newDescEl), newDescEl);
  }

  // Remet la fiche dans son état d'affichage initial
  try {
    const restoreToggle = findTranslationToggle(getDescEl(document));
    if (restoreToggle && restoreToggle.mode !== toggle.mode) {
      restoreToggle.el.click();
    }
  } catch {
    // ignore
  }

  if (!changed) {
    return {
      hasToggle: true,
      hasBoth: false,
      mode: toggle.mode,
      before,
      sourceLang
    };
  }

  const original = toggle.mode === 'viewing_translated' ? after : before;
  const translated = toggle.mode === 'viewing_translated' ? before : after;

  return {
    hasToggle: true,
    hasBoth: true,
    mode: toggle.mode,
    before,
    original,
    translated,
    sourceLang
  };
}

function getApiHeaders() {
  const headers = {
    Accept: 'application/json, text/plain, */*',
    'X-Requested-With': 'XMLHttpRequest'
  };
  const csrf = document.querySelector('meta[name="csrf-token"]')?.getAttribute('content');
  if (csrf) headers['X-CSRF-Token'] = csrf;
  return headers;
}

async function fetchVintedApiItem(itemId) {
  const apiUrl = `https://www.vinted.fr/api/v2/items/${itemId}`;
  const headers = getApiHeaders();

  try {
    const res = await fetch(apiUrl, { credentials: 'include', headers });
    if (res.ok) {
      const json = await res.json();
      if (json?.item) return json.item;
    }
  } catch {
    // Fallback GM_xmlhttpRequest ci-dessous
  }

  return new Promise((resolve) => {
    GM_xmlhttpRequest({
      method: 'GET',
      url: apiUrl,
      timeout: 12000,
      headers,
      onload: (resp) => {
        if (resp.status >= 200 && resp.status < 400) {
          try {
            const json = JSON.parse(resp.responseText);
            if (json?.item) {
              resolve(json.item);
              return;
            }
          } catch {
            // ignore
          }
        }
        resolve(null);
      },
      onerror: () => resolve(null),
      ontimeout: () => resolve(null)
    });
  });
}

async function fetchVintedHtml(url) {
  try {
    const res = await fetch(url, {
      credentials: 'include',
      headers: { Accept: 'text/html,application/xhtml+xml' }
    });
    if (res.ok) return await res.text();
  } catch {
    // Fallback GM_xmlhttpRequest
  }

  return new Promise((resolve, reject) => {
    GM_xmlhttpRequest({
      method: 'GET',
      url,
      timeout: 15000,
      onload: (resp) => {
        if (resp.status >= 200 && resp.status < 400 && resp.responseText) {
          resolve(resp.responseText);
        } else {
          reject(new Error(`Vinted HTTP ${resp.status}`));
        }
      },
      onerror: () => reject(new Error('Erreur reseau Vinted')),
      ontimeout: () => reject(new Error('Timeout Vinted'))
    });
  });
}

function normalizeVintedFromApi(item, adUrl) {
  const cleanUrl = cleanVintedUrl(item.url || adUrl);
  const price = parseMoney(item.price ?? item.price_numeric);
  const totalPrice = parseMoney(item.total_item_price);
  const serviceFee = parseMoney(item.service_fee);

  const brand = typeof item.brand === 'object' ? item.brand?.title : item.brand_title || item.brand;
  const size = typeof item.size === 'object' ? item.size?.title : item.size_title || item.size;
  const colors = [item.color1, item.color2].filter(Boolean).join(', ') || null;

  const specs = {};
  if (brand) specs['Marque'] = brand;
  if (size) specs['Taille'] = size;
  if (item.status) specs['Etat'] = item.status;
  if (colors) specs['Couleur'] = colors;
  if (item.package_size_id || item.package_size) {
    specs['Format colis'] = typeof item.package_size === 'object' ? item.package_size?.title : String(item.package_size);
  }
  if (item.material || item.composition) {
    specs['Matiere'] = item.material || item.composition;
  }
  if (item.view_count != null) specs['Vues'] = String(item.view_count);
  if (item.favourite_count != null) specs['Favoris'] = String(item.favourite_count);
  if (item.is_reserved) specs['Statut'] = 'Reserve';
  if (item.is_closed) specs['Statut'] = 'Vendu / Cloture';

  if (Array.isArray(item.item_attributes)) {
    item.item_attributes.forEach((attr) => {
      const k = attr?.title || attr?.code;
      const v = Array.isArray(attr?.values)
        ? attr.values.map((x) => x.title || x).join(', ')
        : attr?.value;
      if (k && v && !specs[k]) specs[k] = String(v);
    });
  }

  const photos = [
    ...new Set(
      (item.photos || [])
        .map((p) => normalizeVintedPhotoUrl(p?.full_size_url || p?.high_resolution?.url || p?.url))
        .filter(Boolean)
    )
  ];

  const user = item.user || {};
  let sellerNote = null;
  if (typeof user.feedback_reputation === 'number') {
    const score = user.feedback_reputation <= 1 ? user.feedback_reputation * 5 : user.feedback_reputation;
    sellerNote = `${score.toFixed(1)}/5`;
  }

  const priceInsights = {};
  if (totalPrice != null && totalPrice !== price) {
    priceInsights.prix_protection_incluse_eur = totalPrice;
  }
  if (serviceFee != null) {
    priceInsights.frais_protection_eur = serviceFee;
  }

  const categoryName =
    item.catalog_title ||
    item.catalog?.title ||
    item.category ||
    (brand ? `Articles_${brand}` : 'Articles');

  const rawTitle = item.title || '';
  const rawDesc = item.description || '';
  const origTitle = item.original_title || item.title_original || rawTitle || null;
  const origDesc = item.original_description || item.description_original || rawDesc || null;
  const transTitle = item.translated_title || item.title_translated || (item.original_title ? rawTitle : null);
  const transDesc = item.translated_description || item.description_translated || (item.original_description ? rawDesc : null);
  const apiHasBoth = hasDistinctPair(origDesc, transDesc);

  return {
    plateforme: {
      nom: 'VINTED',
      dossier: 'Vinted',
      prefixe: 'VINTED',
      couleur_rgb: [0, 119, 130]
    },
    id: String(item.id),
    url: cleanUrl,
    exporte_le: new Date().toISOString(),
    source_extraction: 'vinted_api_v2',
    categorie: {
      id: item.catalog_id || null,
      nom: categoryName,
      slug: null
    },
    titre: transTitle || origTitle || 'Article Vinted',
    prix_eur: price,
    indicateurs_prix: priceInsights,
    date_publication: formatDateIso(item.created_at_ts || item.created_at),
    derniere_maj: formatDateIso(item.updated_at_ts || item.updated_at),
    localisation: {
      ville: user.city || item.city || null,
      code_postal: null,
      departement: user.country_title || item.country || null,
      region: null
    },
    vendeur: {
      nom: user.login || null,
      type: user.business ? 'Professionnel' : 'Particulier',
      note: sellerNote,
      nb_avis: user.feedback_count ?? null
    },
    caracteristiques: specs,
    liens_utiles: {},
    historique_autoviza: null,
    textes: {
      langue_source: item.original_language || item.source_language || item.language || null,
      est_traduit: apiHasBoth,
      titre_original: origTitle,
      titre_traduit: apiHasBoth ? transTitle : null,
      description_originale: origDesc,
      description_traduite: apiHasBoth ? transDesc : null,
      source_traduction: apiHasBoth ? 'api' : 'api_unique'
    },
    description: transDesc || origDesc || '',
    photos: {
      nombre: photos.length,
      urls_hd: photos
    }
  };
}

function extractVintedFromDoc(doc, adUrl, itemId) {
  const cleanUrl = cleanVintedUrl(adUrl);
  let ldProduct = null;
  doc.querySelectorAll('script[type="application/ld+json"]').forEach((s) => {
    try {
      const data = JSON.parse(s.textContent);
      const candidates = Array.isArray(data) ? data : [data];
      candidates.forEach((entry) => {
        if (entry?.['@type'] === 'Product') ldProduct = entry;
      });
    } catch {
      // ignore
    }
  });

  const title = readTitle(doc) || ldProduct?.name || doc.title.split('|')[0].trim();

  const priceEl = doc.querySelector('[data-testid="item-price"]');
  const price =
    parseMoney(priceEl?.textContent) ??
    parseMoney(ldProduct?.offers?.price);

  const totalPriceEl = doc.querySelector('[data-testid="item-total-price"], [aria-label*="Protection acheteurs"]');
  const totalPrice = parseMoney(totalPriceEl?.textContent);

  const descEl = getDescEl(doc);
  const description = readCleanText(descEl) || String(ldProduct?.description || '').trim();

  const specs = {};
  if (ldProduct?.brand?.name) specs['Marque'] = ldProduct.brand.name;
  if (ldProduct?.color) specs['Couleur'] = ldProduct.color;

  doc.querySelectorAll('.details-list__item, [data-testid^="item-attributes-"]').forEach((row) => {
    if (row.querySelector('a[href*="/messages"], [data-testid*="buy"], [data-testid*="offer"], [data-testid*="message"]')) {
      return;
    }
    const texts = Array.from(row.querySelectorAll('.details-list__item-title, .details-list__item-value, span, p, a'))
      .filter((el) => !el.closest('button, [role="button"]'))
      .map((el) => el.textContent.trim())
      .filter(Boolean);
    const unique = [...new Set(texts)];
    if (unique.length >= 2) {
      const k = unique[0].replace(/:$/, '').trim();
      const v = unique[unique.length - 1].trim();
      if (
        k &&
        v &&
        k !== v &&
        k.length < 40 &&
        v.length < 80 &&
        !IGNORED_SPEC_KEYS_RE.test(k) &&
        !IGNORED_SPEC_VALS_RE.test(v) &&
        !specs[k]
      ) {
        specs[k] = v;
      }
    }
  });

  const breadcrumbs = Array.from(doc.querySelectorAll('nav[aria-label*="breadcrumb"] a, ul.breadcrumbs a, [data-testid="breadcrumbs"] a'))
    .map((a) => a.textContent.trim())
    .filter((t) => t && !/^accueil$/i.test(t));
  const categoryName = breadcrumbs.slice(-2).join('_') || specs['Marque'] || 'Articles';

  const sellerName =
    doc.querySelector('[data-testid="item-owner-username"]')?.textContent?.trim() ||
    doc.querySelector('a[href^="/member/"] h4, a[href^="/member/"] span')?.textContent?.trim() ||
    null;

  const photoSet = new Set();
  if (ldProduct?.image) {
    const ldImgs = Array.isArray(ldProduct.image) ? ldProduct.image : [ldProduct.image];
    ldImgs.forEach((u) => {
      const clean = normalizeVintedPhotoUrl(u);
      if (clean) photoSet.add(clean);
    });
  }

  const galleryImgs = doc.querySelectorAll(
    '[data-testid^="item-photo"] img[src*="vinted.net"], .item-photos img[src*="vinted.net"], figure img[src*="vinted.net"]'
  );
  galleryImgs.forEach((img) => {
    if (img.closest('[data-testid="grid-item"], .feed-grid__item')) return;
    const clean = normalizeVintedPhotoUrl(img.currentSrc || img.src);
    if (clean) photoSet.add(clean);
  });

  if (!title && !description && photoSet.size === 0) return null;

  const priceInsights = {};
  if (totalPrice != null && totalPrice !== price) {
    priceInsights.prix_protection_incluse_eur = totalPrice;
  }

  return {
    plateforme: {
      nom: 'VINTED',
      dossier: 'Vinted',
      prefixe: 'VINTED',
      couleur_rgb: [0, 119, 130]
    },
    id: String(itemId),
    url: cleanUrl,
    exporte_le: new Date().toISOString(),
    source_extraction: 'vinted_dom_fallback',
    categorie: {
      id: null,
      nom: categoryName,
      slug: null
    },
    titre: title || 'Article Vinted',
    prix_eur: price,
    indicateurs_prix: priceInsights,
    date_publication: null,
    derniere_maj: null,
    localisation: {
      ville: specs['Emplacement'] || null,
      code_postal: null,
      departement: null,
      region: null
    },
    vendeur: {
      nom: sellerName,
      type: 'Particulier',
      note: null,
      nb_avis: null
    },
    caracteristiques: specs,
    liens_utiles: {},
    historique_autoviza: null,
    textes: {
      langue_source: null,
      est_traduit: false,
      titre_original: null,
      titre_traduit: null,
      description_originale: description || null,
      description_traduite: null,
      source_traduction: 'dom_unique'
    },
    description,
    photos: {
      nombre: photoSet.size,
      urls_hd: Array.from(photoSet)
    }
  };
}

export const vintedAdapter = {
  id: 'vinted',
  matchHost: (host) => /(^|\.)vinted\.fr$/i.test(host),
  theme: {
    primary: '#007782',
    primaryHover: '#005f68',
    bg: '#f0f9fa',
    border: '#b3dfe3',
    label: '#005f68',
    secondaryHover: '#dff2f4'
  },

  parseUrl: parseVintedUrl,

  async loadAdData(adUrl, onStatus) {
    const cleanUrl = cleanVintedUrl(adUrl);
    const parsed = parseVintedUrl(cleanUrl);
    if (!parsed) throw new Error('URL Vinted non reconnue.');

    const currentParsed = parseVintedUrl(location.href);
    const isCurrentItemPage = currentParsed && currentParsed.id === parsed.id;

    let ad = null;
    if (onStatus) onStatus('API Vinted...');
    const apiItem = await fetchVintedApiItem(parsed.id);
    if (apiItem) {
      ad = normalizeVintedFromApi(apiItem, cleanUrl);
    }

    if (!ad && isCurrentItemPage) {
      ad = extractVintedFromDoc(document, cleanUrl, parsed.id);
    }

    if (!ad) {
      const html = await fetchVintedHtml(cleanUrl);
      const doc = new DOMParser().parseFromString(html, 'text/html');
      ad = extractVintedFromDoc(doc, cleanUrl, parsed.id);
    }

    if (!ad) {
      throw new Error("Impossible de lire l'article Vinted (ouvre la fiche puis réessaie).");
    }

    const alreadyBilingual = hasDistinctPair(
      ad.textes?.description_originale,
      ad.textes?.description_traduite
    );

    if (isCurrentItemPage && !alreadyBilingual) {
      const live = await captureLiveBilingualTexts(onStatus);
      const sourceLang = live.sourceLang || ad.textes?.langue_source || null;

      if (live.hasBoth) {
        ad.textes = {
          langue_source: sourceLang,
          est_traduit: true,
          titre_original: live.original.title || ad.textes?.titre_original || ad.titre,
          titre_traduit: live.translated.title || ad.textes?.titre_traduit || ad.titre,
          description_originale: live.original.desc,
          description_traduite: live.translated.desc,
          source_traduction: 'dom_toggle'
        };
        ad.titre = ad.textes.titre_traduit || ad.textes.titre_original || ad.titre;
        ad.description = ad.textes.description_traduite || ad.textes.description_originale || ad.description;
      } else if (hasDistinctPair(ad.description, live.before?.desc)) {
        const viewingTrad = live.mode === 'viewing_translated';
        ad.textes = {
          langue_source: sourceLang,
          est_traduit: true,
          titre_original: viewingTrad ? ad.titre : live.before.title,
          titre_traduit: viewingTrad ? live.before.title : ad.titre,
          description_originale: viewingTrad ? ad.description : live.before.desc,
          description_traduite: viewingTrad ? live.before.desc : ad.description,
          source_traduction: 'api_plus_dom'
        };
        ad.titre = ad.textes.titre_traduit || ad.titre;
        ad.description = ad.textes.description_traduite || ad.description;
      } else if (live.hasToggle) {
        const viewingTrad = live.mode === 'viewing_translated';
        const keptDesc = live.before?.desc || ad.description || null;
        const keptTitle = live.before?.title || ad.titre || null;
        ad.textes = {
          langue_source: sourceLang,
          est_traduit: viewingTrad,
          titre_original: viewingTrad ? null : keptTitle,
          titre_traduit: viewingTrad ? keptTitle : null,
          description_originale: viewingTrad ? null : keptDesc,
          description_traduite: viewingTrad ? keptDesc : null,
          source_traduction: 'toggle_sans_changement'
        };
      } else if (sourceLang) {
        ad.textes.langue_source = sourceLang;
        ad.textes.est_traduit = true;
      }
    } else if (!isCurrentItemPage && !alreadyBilingual && ad.textes) {
      ad.textes.source_traduction = 'hors_fiche';
    }

    return ad;
  },

  findListCards(currentPageAdId) {
    const results = [];
    const seenIds = new Set();
    const links = document.querySelectorAll('a[href*="/items/"]');

    links.forEach((link) => {
      if (link.closest('header, nav, footer')) return;
      const parsed = parseVintedUrl(link.href);
      if (!parsed || parsed.id === currentPageAdId || seenIds.has(parsed.id)) return;

      const card =
        link.closest('[data-testid="grid-item"], .feed-grid__item, .new-item-box__container, article') ||
        link.parentElement;

      if (!card || card.offsetHeight < 80) return;

      seenIds.add(parsed.id);
      results.push({ id: parsed.id, url: cleanVintedUrl(link.href), container: card, mountTarget: card });
    });

    return results;
  },

  findFullPageMount() {
    const summary = document.querySelector('[data-testid="item-page-summary-plugin"]');
    if (summary) return { anchor: summary, position: 'afterend' };

    const h1 = document.querySelector('h1');
    if (h1 && h1.parentElement) return { anchor: h1, position: 'afterend' };

    return null;
  }
};