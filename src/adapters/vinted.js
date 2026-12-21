import { parseVintedUrl } from '../utils/format.js';
import {
  cleanVintedUrl,
  hasDistinctPair,
  parseMoney,
  formatDateIso,
  normalizeVintedPhotoUrl,
  pick,
  detectLanguageHint,
  readCleanText,
  getDescEl,
  readTitle,
  extractSsrSignals,
  extractDomSignals
} from './vintedParsers.js';

const SHOW_ORIGINAL_RE = /(?:montrer|voir|afficher)\s+(?:le\s+texte\s+|la\s+version\s+|l['’])?original|texte\s+original|version\s+originale|d['’]origine|(?:see|show|view)\s+original/i;
const SHOW_TRANSLATION_RE = /(?:montrer|voir|afficher)\s+la\s+traduction|\b(?:traduire|translate)\b|(?:see|show|view)\s+translation/i;
const TRANSLATED_BY_RE = /traduit(?:e)?\s+par|translated\s+by/i;
const EXPAND_DESC_RE = /^(?:plus|voir plus|lire la suite|afficher plus|more|read more|\.{3}\s*plus)$/i;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function readCurrentPair(doc) {
  const descEl = getDescEl(doc);
  return {
    title: readTitle(doc),
    desc: readCleanText(descEl),
    lang: descEl?.getAttribute('lang') || descEl?.closest('[lang]')?.getAttribute('lang') || null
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

function classifyToggleLabel(label) {
  if (SHOW_ORIGINAL_RE.test(label)) return 'viewing_translated';
  if (SHOW_TRANSLATION_RE.test(label)) return 'viewing_original';
  if (TRANSLATED_BY_RE.test(label)) return 'viewing_translated';
  return null;
}

function findTranslationToggle(descEl) {
  const direct = document.querySelector('[data-testid="translation-control"]');
  if (direct) {
    const label = [direct.textContent, direct.getAttribute('aria-label')]
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    return { el: direct, mode: classifyToggleLabel(label) || 'viewing_translated', label };
  }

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

  return { hasToggle: true, hasBoth: true, mode: toggle.mode, before, original, translated };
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

function formatBundleDiscounts(rawBundles) {
  if (!Array.isArray(rawBundles) || rawBundles.length === 0) return null;
  const parts = rawBundles
    .map((b) => {
      const count = pick(b, 'minimal_item_count', 'minimalItemCount', 'count');
      const pct = pick(b, 'fraction', 'discount_percentage', 'discountPercentage', 'percentage');
      if (count != null && pct != null) {
        const val = Number(pct) <= 1 ? Math.round(Number(pct) * 100) : Math.round(Number(pct));
        return `${count}+ art. : -${val}%`;
      }
      return null;
    })
    .filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}

function extractVintedFromDoc(doc, adUrl, itemId) {
  const cleanUrl = cleanVintedUrl(adUrl);
  const dom = extractDomSignals(doc);
  const ssr = extractSsrSignals(doc, itemId, {
    sellerId: dom.sellerId,
    sellerName: dom.sellerName
  });

  const item = ssr?.item || {};
  const user = ssr?.user || {};
  const pricing = ssr?.pricing || {};
  const ld = dom.ldProduct;

  const domTitle = readTitle(doc);
  const ssrTitle = pick(item, 'title');
  const title = domTitle || ssrTitle || ld?.name || doc.title.split('|')[0].trim();

  const price =
    parseMoney(pick(item, 'price', 'price_numeric', 'priceNumeric')) ??
    dom.price ??
    parseMoney(ld?.offers?.price);

  const totalPrice =
    parseMoney(pick(item, 'total_item_price', 'totalItemPrice')) ??
    parseMoney(pick(pricing, 'total_item_price', 'totalItemPrice')) ??
    dom.totalPrice;

  let serviceFee =
    parseMoney(pick(item, 'service_fee', 'serviceFee')) ??
    parseMoney(pick(pricing, 'service_fee', 'serviceFee'));

  if (serviceFee == null && price != null && totalPrice != null && totalPrice > price) {
    serviceFee = Number((totalPrice - price).toFixed(2));
  }

  const shippingMin =
    parseMoney(pick(item, 'shipping_price', 'shippingPrice', 'lowest_shipping_price', 'lowestShippingPrice')) ??
    parseMoney(pick(pricing, 'shipping_price', 'shippingPrice', 'lowest_shipping_price', 'lowestShippingPrice')) ??
    dom.shippingMin;

  const discountedPrice =
    parseMoney(pick(item, 'price_with_discount', 'priceWithDiscount')) ??
    parseMoney(pick(pricing, 'price_with_discount', 'priceWithDiscount'));

  const bundleDiscount =
    formatBundleDiscounts(pick(item, 'bundle_discounts', 'bundleDiscounts') || pick(pricing, 'bundle_discounts', 'bundleDiscounts')) ||
    dom.bundleDiscount;

  const domDesc = readCleanText(getDescEl(doc));
  const ssrDesc = String(pick(item, 'description') || '').trim();
  const description = domDesc || ssrDesc || String(ld?.description || '').trim();

  // Caractéristiques fusionnées (SSR + JSON-LD + DOM)
  const specs = {};
  const ssrBrand = typeof item.brand === 'object' ? item.brand?.title : pick(item, 'brand_title', 'brandTitle', 'brand');
  const ssrSize = typeof item.size === 'object' ? item.size?.title : pick(item, 'size_title', 'sizeTitle', 'size');
  const ssrColors = [item.color1, item.color2].filter(Boolean).join(', ');
  const favCount = pick(item, 'favourite_count', 'favouriteCount') ?? dom.favouritesCount;
  const viewCount = pick(item, 'view_count', 'viewCount');

  if (ssrBrand || ld?.brand?.name) specs['Marque'] = ssrBrand || ld.brand.name;
  if (ssrSize) specs['Taille'] = ssrSize;
  if (item.status) specs['Etat'] = item.status;
  if (ssrColors || ld?.color) specs['Couleur'] = ssrColors || ld.color;
  if (favCount != null) specs['Favoris'] = String(favCount);
  if (viewCount != null) specs['Vues'] = String(viewCount);
  if (pick(item, 'is_promoted', 'isPromoted', 'promoted')) specs['Mise en avant'] = 'Booste';
  if (pick(item, 'is_reserved', 'isReserved')) specs['Disponibilite'] = 'Reserve';
  if (pick(item, 'is_closed', 'isClosed')) specs['Disponibilite'] = 'Vendu / Cloture';

  for (const [k, v] of Object.entries(dom.specs)) {
    if (!specs[k]) specs[k] = v;
  }

  const ldCondition = ld?.offers?.itemCondition?.split('/').pop() || null;
  const ldAvailability = ld?.offers?.availability?.split('/').pop() || null;
  if (ldCondition && !specs['Etat'] && !specs['État']) specs['Etat (schema)'] = ldCondition;
  if (ldAvailability === 'SoldOut' && !specs['Disponibilite']) specs['Disponibilite'] = 'Vendu';

  const categoryName =
    pick(item, 'catalog_title', 'catalogTitle') ||
    item.catalog?.title ||
    dom.breadcrumbs.slice(-2).join('_') ||
    specs['Marque'] ||
    'Articles';

  // Vendeur fusionné (SSR + DOM)
  const sellerName = pick(user, 'login', 'username') || dom.sellerName;
  const sellerId = pick(user, 'id', 'user_id', 'userId') || dom.sellerId;
  const sellerProfileUrl =
    cleanVintedUrl(pick(user, 'profile_url', 'profileUrl') || dom.sellerProfileUrl || (sellerId ? `https://www.vinted.fr/member/${sellerId}` : '')) ||
    null;

  let sellerNote = dom.sellerNote;
  const ssrRep = pick(user, 'feedback_reputation', 'feedbackReputation', 'rating');
  if (typeof ssrRep === 'number' && ssrRep > 0) {
    const score = ssrRep <= 1 ? ssrRep * 5 : ssrRep;
    sellerNote = `${score.toFixed(1)}/5`;
  }

  const sellerReviews = pick(user, 'feedback_count', 'feedbackCount', 'reviews') ?? dom.sellerReviews;
  const isPro = Boolean(pick(user, 'business', 'is_business', 'isBusiness')) || dom.isPro;
  const lastSeen =
    formatDateIso(pick(user, 'last_loged_on_ts', 'lastLogedOnTs', 'last_seen_at')) ||
    dom.lastSeen;

  const ssrBadges = Array.isArray(user.badges) ? user.badges.map((b) => (typeof b === 'string' ? b : b?.title || b?.code)).filter(Boolean) : [];
  const badges = [...new Set([...dom.badges, ...ssrBadges])];

  // Photos HD (SSR snake_case/camelCase + JSON-LD + galerie DOM)
  const photoSet = new Set();
  if (Array.isArray(item.photos)) {
    item.photos.forEach((p) => {
      const clean = normalizeVintedPhotoUrl(
        pick(p, 'full_size_url', 'fullSizeUrl', 'url') || p?.high_resolution?.url || p?.highResolution?.url
      );
      if (clean) photoSet.add(clean);
    });
  }
  if (ld?.image) {
    (Array.isArray(ld.image) ? ld.image : [ld.image]).forEach((u) => {
      const clean = normalizeVintedPhotoUrl(u);
      if (clean) photoSet.add(clean);
    });
  }
  dom.photoUrls.forEach((u) => photoSet.add(u));

  if (!title && !description && photoSet.size === 0) return null;

  const priceInsights = {};
  if (totalPrice != null && totalPrice !== price) priceInsights.prix_protection_incluse_eur = totalPrice;
  if (serviceFee != null && serviceFee > 0) priceInsights.frais_protection_eur = serviceFee;
  if (shippingMin != null) priceInsights.frais_port_min_eur = shippingMin;
  if (discountedPrice != null && discountedPrice !== price) priceInsights.prix_remise_eur = discountedPrice;
  if (bundleDiscount) priceInsights.reduction_lots = bundleDiscount;

  const usefulLinks = {};
  if (sellerProfileUrl) usefulLinks['Profil vendeur'] = sellerProfileUrl;

  const ssrOrigDesc = pick(item, 'original_description', 'originalDescription', 'description_original') || null;
  const ssrOrigTitle = pick(item, 'original_title', 'originalTitle', 'title_original') || null;
  const ssrLang = pick(item, 'original_language', 'originalLanguage', 'source_language', 'sourceLanguage', 'language') || null;

  let textes = {
    langue_source: ssrLang,
    est_traduit: false,
    titre_original: ssrOrigTitle,
    titre_traduit: null,
    description_originale: ssrOrigDesc || description || null,
    description_traduite: null,
    source_traduction: ssr ? 'ssr_unique' : 'dom_unique'
  };

  if (hasDistinctPair(ssrOrigDesc, domDesc)) {
    textes = {
      langue_source: ssrLang || detectLanguageHint(`${ssrOrigTitle || ''} ${ssrOrigDesc}`),
      est_traduit: true,
      titre_original: ssrOrigTitle || ssrTitle || null,
      titre_traduit: domTitle || null,
      description_originale: ssrOrigDesc,
      description_traduite: domDesc,
      source_traduction: 'ssr_plus_dom'
    };
  } else if (hasDistinctPair(ssrDesc, domDesc)) {
    textes = {
      langue_source: ssrLang || detectLanguageHint(`${ssrTitle || ''} ${ssrDesc}`),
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
      id: pick(item, 'catalog_id', 'catalogId') || null,
      nom: categoryName,
      slug: null
    },
    titre: title || 'Article Vinted',
    prix_eur: price,
    devise: ld?.offers?.priceCurrency || item.price?.currencyCode || item.price?.currency_code || 'EUR',
    indicateurs_prix: priceInsights,
    date_publication: formatDateIso(pick(item, 'created_at_ts', 'createdAtTs', 'created_at', 'createdAt')),
    derniere_maj: formatDateIso(pick(item, 'updated_at_ts', 'updatedAtTs', 'updated_at', 'updatedAt')),
    localisation: {
      ville: pick(user, 'city') || pick(item, 'city') || dom.ville || specs['Emplacement'] || null,
      code_postal: null,
      departement: null,
      pays: pick(user, 'country_title', 'countryTitle') || pick(item, 'country') || dom.pays || null
    },
    vendeur: {
      id: sellerId ? String(sellerId) : null,
      nom: sellerName,
      type: isPro ? 'Professionnel' : 'Particulier',
      note: sellerNote,
      nb_avis: sellerReviews != null ? Number(sellerReviews) : null,
      derniere_connexion: lastSeen,
      badges,
      profil_url: sellerProfileUrl
    },
    caracteristiques: specs,
    liens_utiles: usefulLinks,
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

      if (live.hasBoth) {
        const origFull = `${live.original.title || ''} ${live.original.desc || ''}`;
        const detectedLang =
          ad.textes?.langue_source ||
          (live.original.lang && !/^fr(-|$)/i.test(live.original.lang) ? live.original.lang : null) ||
          detectLanguageHint(origFull);

        ad.textes = {
          langue_source: detectedLang,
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
          langue_source: ad.textes?.langue_source || null,
          est_traduit: viewingTrad,
          titre_original: viewingTrad ? null : keptTitle,
          titre_traduit: viewingTrad ? keptTitle : null,
          description_originale: viewingTrad ? null : keptDesc,
          description_traduite: viewingTrad ? keptDesc : null,
          source_traduction: 'toggle_sans_changement'
        };
      } else if (!ad.textes.langue_source) {
        ad.textes.langue_source = detectLanguageHint(`${ad.titre} ${ad.description}`);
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