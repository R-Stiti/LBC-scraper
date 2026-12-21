import { parseVintedUrl } from '../utils/format.js';

const SHOW_ORIGINAL_RE = /(?:montrer|voir|afficher)\s+(?:le\s+texte\s+|la\s+version\s+|l['’])?original|texte\s+original|version\s+originale|d['’]origine|(?:see|show|view)\s+original/i;
const SHOW_TRANSLATION_RE = /(?:montrer|voir|afficher)\s+la\s+traduction|\b(?:traduire|translate)\b|(?:see|show|view)\s+translation/i;
const TRANSLATED_BY_RE = /traduit(?:e)?\s+par|translated\s+by/i;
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
  clone.querySelectorAll('button, [role="button"], [data-testid="translation-control"], script, style, svg').forEach((n) => n.remove());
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
    if (el.closest('[data-testid="translation-control"]')) continue;
    const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (EXPAND_DESC_RE.test(txt)) {
      el.click();
      await sleep(180);
      return true;
    }
  }
  return false;
}

// --- Décodage Next.js SSR (__next_f.push) ---

function extractFlightStrings(raw) {
  const out = [];
  const marker = '__next_f.push([';
  let idx = 0;

  while ((idx = raw.indexOf(marker, idx)) !== -1) {
    const comma = raw.indexOf(',', idx + marker.length);
    if (comma === -1) break;
    let q = comma + 1;
    while (q < raw.length && /\s/.test(raw[q])) q++;
    if (raw[q] !== '"') {
      idx = comma + 1;
      continue;
    }

    let i = q + 1;
    let escaped = false;
    while (i < raw.length) {
      const ch = raw[i];
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        break;
      }
      i++;
    }

    if (i < raw.length && raw[i] === '"') {
      try {
        const decoded = JSON.parse(raw.slice(q, i + 1));
        if (typeof decoded === 'string') out.push(decoded);
      } catch {
        // ignore
      }
      idx = i + 1;
    } else {
      break;
    }
  }
  return out;
}

function extractBalancedObject(str, openIdx) {
  if (openIdx < 0 || str[openIdx] !== '{') return null;
  let depth = 0;
  let inStr = false;
  let escaped = false;
  const limit = Math.min(str.length, openIdx + 120000);

  for (let i = openIdx; i < limit; i++) {
    const ch = str[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return str.slice(openIdx, i + 1);
    }
  }
  return null;
}

function findEnclosingObjects(str, pos, maxLevels = 3) {
  const results = [];
  let searchFrom = pos;
  const minPos = Math.max(0, pos - 20000);

  for (let lvl = 0; lvl < maxLevels; lvl++) {
    const braceIdx = str.lastIndexOf('{', searchFrom);
    if (braceIdx === -1 || braceIdx < minPos) break;
    const rawObj = extractBalancedObject(str, braceIdx);
    if (rawObj) {
      try {
        const parsed = JSON.parse(rawObj);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          results.push(parsed);
        }
      } catch {
        // ignore
      }
    }
    searchFrom = braceIdx - 1;
  }
  return results;
}

function extractSsrItemPayload(doc, itemId) {
  const chunks = [];
  doc.querySelectorAll('script').forEach((s) => {
    if (s.type === 'application/ld+json') return;
    const raw = s.textContent || '';
    if (!raw) return;
    if (raw.includes('__next_f.push')) {
      chunks.push(...extractFlightStrings(raw));
    } else if (raw.includes(String(itemId)) || raw.includes('feedback_reputation')) {
      chunks.push(raw);
    }
  });

  if (chunks.length === 0) return null;

  const fullText = chunks.join('\n');
  const merged = {};
  const idRe = new RegExp(`"(?:id|item_id)"\\s*:\\s*"?${itemId}"?(?=[,\\s}])`, 'g');
  let m;

  while ((m = idRe.exec(fullText)) !== null) {
    const objs = findEnclosingObjects(fullText, m.index, 2);
    for (const obj of objs) {
      const candidate =
        obj.item && String(obj.item.id) === String(itemId)
          ? obj.item
          : String(obj.id) === String(itemId) || String(obj.item_id) === String(itemId)
            ? obj
            : null;
      if (!candidate) continue;

      const keys = Object.keys(candidate);
      if (keys.length < 3) continue;
      for (const k of keys) {
        const v = candidate[k];
        if (v !== undefined && v !== null && v !== '') {
          if (merged[k] === undefined || (Array.isArray(v) && (!Array.isArray(merged[k]) || v.length > merged[k].length))) {
            merged[k] = v;
          }
        }
      }
    }
  }

  // Complément éventuel : bloc vendeur sérialisé dans un composant voisin
  if (!merged.user || !merged.user.login) {
    const sellerId = merged.user_id || merged.seller_id || merged.user?.id;
    const userRe = sellerId
      ? new RegExp(`"id"\\s*:\\s*"?${sellerId}"?(?=[,\\s}])`, 'g')
      : /"feedback_reputation"\s*:/g;

    let um;
    while ((um = userRe.exec(fullText)) !== null) {
      const objs = findEnclosingObjects(fullText, um.index, 2);
      for (const obj of objs) {
        const u = obj.user?.login ? obj.user : obj.login ? obj : null;
        if (u && (u.feedback_reputation != null || u.feedback_count != null || (sellerId && String(u.id) === String(sellerId)))) {
          merged.user = { ...(merged.user || {}), ...u };
          break;
        }
      }
      if (merged.user?.login) break;
    }
  }

  return Object.keys(merged).length > 0 ? merged : null;
}

// --- Bascule Traduction / Original dans le DOM ---

function classifyToggleLabel(label) {
  if (SHOW_ORIGINAL_RE.test(label)) return 'viewing_translated';
  if (SHOW_TRANSLATION_RE.test(label)) return 'viewing_original';
  if (TRANSLATED_BY_RE.test(label)) return 'viewing_translated';
  return null;
}

function findTranslationToggle(descEl) {
  // 1. Sélecteur officiel Vinted repéré dans le DOM
  const direct = document.querySelector('[data-testid="translation-control"]');
  if (direct) {
    const label = [direct.textContent, direct.getAttribute('aria-label')]
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    const mode = classifyToggleLabel(label) || 'viewing_translated';
    return { el: direct, mode, label };
  }

  // 2. Fallback si Vinted renomme le data-testid
  const scopes = [];
  let node = descEl;
  for (let i = 0; i < 5 && node && node !== document.body; i++) {
    if (node.querySelector('[data-testid="grid-item"], .feed-grid__item')) break;
    scopes.push(node);
    node = node.parentElement;
  }
  const summary = document.querySelector('[data-testid="item-page-summary-plugin"]');
  if (summary && !scopes.includes(summary)) scopes.push(summary);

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
      if (!label || label.length > 90) continue;

      const mode = classifyToggleLabel(label);
      if (mode) return { el, mode, label };
    }
  }
  return null;
}

async function waitForPairChange(before, timeoutMs = 3500) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    await sleep(100);
    await expandTruncatedDescription(getDescEl(document));
    const curr = readCurrentPair(document);
    if (hasDistinctPair(curr.desc, before.desc) || hasDistinctPair(curr.title, before.title)) {
      await sleep(180);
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
  const toggle = findTranslationToggle(descEl);

  if (!toggle) {
    return { hasToggle: false, hasBoth: false, mode: null, before };
  }

  if (onStatus) {
    onStatus(toggle.mode === 'viewing_translated' ? 'Texte original...' : 'Traduction...');
  }

  toggle.el.click();
  const { changed, pair: after } = await waitForPairChange(before, 3500);

  // Remet la page dans son état d'affichage initial
  try {
    const restoreToggle = findTranslationToggle(getDescEl(document));
    if (restoreToggle && restoreToggle.mode !== toggle.mode) {
      restoreToggle.el.click();
    }
  } catch {
    // ignore
  }

  if (!changed) {
    return { hasToggle: true, hasBoth: false, mode: toggle.mode, before };
  }

  const original = toggle.mode === 'viewing_translated' ? after : before;
  const translated = toggle.mode === 'viewing_translated' ? before : after;

  return {
    hasToggle: true,
    hasBoth: true,
    mode: toggle.mode,
    before,
    original,
    translated
  };
}

// --- Fetch HTML (pour export depuis la grille catalogue) ---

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

// --- Extraction combinée SSR + JSON-LD + DOM ---

function extractVintedFromDoc(doc, adUrl, itemId) {
  const cleanUrl = cleanVintedUrl(adUrl);
  const ssr = extractSsrItemPayload(doc, itemId);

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

  const domTitle = readTitle(doc);
  const ssrTitle = ssr?.title || '';
  const title = domTitle || ssrTitle || ldProduct?.name || doc.title.split('|')[0].trim();

  const priceEl = doc.querySelector('[data-testid="item-price"]');
  const price =
    parseMoney(ssr?.price ?? ssr?.price_numeric) ??
    parseMoney(priceEl?.textContent) ??
    parseMoney(ldProduct?.offers?.price);

  const totalPriceEl = doc.querySelector('[data-testid="item-total-price"], [aria-label*="Protection acheteurs"]');
  const totalPrice =
    parseMoney(ssr?.total_item_price) ??
    parseMoney(totalPriceEl?.textContent);
  const serviceFee = parseMoney(ssr?.service_fee);

  const descEl = getDescEl(doc);
  const domDesc = readCleanText(descEl);
  const ssrDesc = String(ssr?.description || '').trim();
  const description = domDesc || ssrDesc || String(ldProduct?.description || '').trim();

  const specs = {};
  const ssrBrand = typeof ssr?.brand === 'object' ? ssr.brand?.title : ssr?.brand_title || ssr?.brand;
  const ssrSize = typeof ssr?.size === 'object' ? ssr.size?.title : ssr?.size_title || ssr?.size;
  const ssrColors = [ssr?.color1, ssr?.color2].filter(Boolean).join(', ');

  if (ssrBrand || ldProduct?.brand?.name) specs['Marque'] = ssrBrand || ldProduct.brand.name;
  if (ssrSize) specs['Taille'] = ssrSize;
  if (ssr?.status) specs['Etat'] = ssr.status;
  if (ssrColors || ldProduct?.color) specs['Couleur'] = ssrColors || ldProduct.color;
  if (ssr?.view_count != null) specs['Vues'] = String(ssr.view_count);
  if (ssr?.favourite_count != null) specs['Favoris'] = String(ssr.favourite_count);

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
  const categoryName =
    ssr?.catalog_title ||
    ssr?.catalog?.title ||
    breadcrumbs.slice(-2).join('_') ||
    specs['Marque'] ||
    'Articles';

  // Vendeur (SSR puis fallback DOM)
  const user = ssr?.user || {};
  const sellerName =
    user.login ||
    doc.querySelector('[data-testid="item-owner-username"]')?.textContent?.trim() ||
    doc.querySelector('a[href^="/member/"] h4, a[href^="/member/"] span')?.textContent?.trim() ||
    null;

  let sellerNote = null;
  if (typeof user.feedback_reputation === 'number') {
    const score = user.feedback_reputation <= 1 ? user.feedback_reputation * 5 : user.feedback_reputation;
    sellerNote = `${score.toFixed(1)}/5`;
  }

  // Photos HD (SSR puis JSON-LD puis galerie DOM)
  const photoSet = new Set();
  if (Array.isArray(ssr?.photos)) {
    ssr.photos.forEach((p) => {
      const clean = normalizeVintedPhotoUrl(p?.full_size_url || p?.high_resolution?.url || p?.url);
      if (clean) photoSet.add(clean);
    });
  }
  if (ldProduct?.image) {
    const ldImgs = Array.isArray(ldProduct.image) ? ldProduct.image : [ldProduct.image];
    ldImgs.forEach((u) => {
      const clean = normalizeVintedPhotoUrl(u);
      if (clean) photoSet.add(clean);
    });
  }
  doc
    .querySelectorAll('[data-testid^="item-photo"] img[src*="vinted.net"], .item-photos img[src*="vinted.net"], figure img[src*="vinted.net"]')
    .forEach((img) => {
      if (img.closest('[data-testid="grid-item"], .feed-grid__item')) return;
      const clean = normalizeVintedPhotoUrl(img.currentSrc || img.src);
      if (clean) photoSet.add(clean);
    });

  if (!title && !description && photoSet.size === 0) return null;

  const priceInsights = {};
  if (totalPrice != null && totalPrice !== price) {
    priceInsights.prix_protection_incluse_eur = totalPrice;
  }
  if (serviceFee != null) {
    priceInsights.frais_protection_eur = serviceFee;
  }

  // Pré-remplissage bilingue si SSR et DOM diffèrent déjà
  const ssrOrigDesc = ssr?.original_description || ssr?.description_original || null;
  const ssrOrigTitle = ssr?.original_title || ssr?.title_original || null;
  let textes = {
    langue_source: ssr?.original_language || ssr?.source_language || ssr?.language || null,
    est_traduit: false,
    titre_original: ssrOrigTitle,
    titre_traduit: null,
    description_originale: ssrOrigDesc || description || null,
    description_traduite: null,
    source_traduction: ssr ? 'ssr_unique' : 'dom_unique'
  };

  if (hasDistinctPair(ssrOrigDesc, domDesc)) {
    textes = {
      langue_source: textes.langue_source,
      est_traduit: true,
      titre_original: ssrOrigTitle || ssrTitle || null,
      titre_traduit: domTitle || null,
      description_originale: ssrOrigDesc,
      description_traduite: domDesc,
      source_traduction: 'ssr_plus_dom'
    };
  } else if (hasDistinctPair(ssrDesc, domDesc)) {
    textes = {
      langue_source: textes.langue_source,
      est_traduit: true,
      titre_original: ssrTitle || null,
      titre_traduit: domTitle || null,
      description_originale: ssrDesc,
      description_traduite: domDesc,
      source_traduction: 'ssr_plus_dom'
    };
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
    source_extraction: ssr ? 'vinted_ssr_plus_dom' : 'vinted_dom_fallback',
    categorie: {
      id: ssr?.catalog_id || null,
      nom: categoryName,
      slug: null
    },
    titre: title || 'Article Vinted',
    prix_eur: price,
    indicateurs_prix: priceInsights,
    date_publication: formatDateIso(ssr?.created_at_ts || ssr?.created_at),
    derniere_maj: formatDateIso(ssr?.updated_at_ts || ssr?.updated_at),
    localisation: {
      ville: user.city || ssr?.city || specs['Emplacement'] || null,
      code_postal: null,
      departement: user.country_title || ssr?.country || null,
      region: null
    },
    vendeur: {
      nom: sellerName,
      type: user.business ? 'Professionnel' : 'Particulier',
      note: sellerNote,
      nb_avis: user.feedback_count ?? null
    },
    caracteristiques: specs,
    liens_utiles: {},
    historique_autoviza: null,
    textes,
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

    if (onStatus) onStatus('Lecture Vinted...');
    let ad = null;

    if (isCurrentItemPage) {
      ad = extractVintedFromDoc(document, cleanUrl, parsed.id);
    } else {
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
      const sourceLang = ad.textes?.langue_source || null;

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