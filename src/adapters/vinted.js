import { parseVintedUrl } from '../utils/format.js';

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

async function fetchVintedApiItem(itemId) {
  const apiUrl = `https://www.vinted.fr/api/v2/items/${itemId}`;

  try {
    const res = await fetch(apiUrl, {
      credentials: 'include',
      headers: { Accept: 'application/json, text/plain, */*' }
    });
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
      headers: { Accept: 'application/json' },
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

  return {
    plateforme: {
      nom: 'VINTED',
      dossier: 'Vinted',
      prefixe: 'VINTED',
      couleur_rgb: [0, 119, 130]
    },
    id: String(item.id),
    url: item.url || adUrl,
    exporte_le: new Date().toISOString(),
    source_extraction: 'vinted_api_v2',
    categorie: {
      id: item.catalog_id || null,
      nom: categoryName,
      slug: null
    },
    titre: item.title || 'Article Vinted',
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
    description: item.description || '',
    photos: {
      nombre: photos.length,
      urls_hd: photos
    }
  };
}

function extractVintedFromDoc(doc, adUrl, itemId) {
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

  const title =
    doc.querySelector('[data-testid="item-page-summary-plugin"] h1')?.textContent?.trim() ||
    doc.querySelector('h1')?.textContent?.trim() ||
    ldProduct?.name ||
    doc.title.split('|')[0].trim();

  const priceEl = doc.querySelector('[data-testid="item-price"]');
  const price =
    parseMoney(priceEl?.textContent) ??
    parseMoney(ldProduct?.offers?.price);

  const totalPriceEl = doc.querySelector('[data-testid="item-total-price"], [aria-label*="Protection acheteurs"]');
  const totalPrice = parseMoney(totalPriceEl?.textContent);

  const descEl =
    doc.querySelector('[itemprop="description"]') ||
    doc.querySelector('[data-testid="item-description"]');
  const description = (descEl?.innerText || descEl?.textContent || '').trim() || ldProduct?.description || '';

  const specs = {};
  if (ldProduct?.brand?.name) specs['Marque'] = ldProduct.brand.name;
  if (ldProduct?.color) specs['Couleur'] = ldProduct.color;

  doc.querySelectorAll('.details-list__item, [data-testid^="item-attributes-"]').forEach((row) => {
    const texts = Array.from(row.querySelectorAll('.details-list__item-title, .details-list__item-value, span, p, a'))
      .map((el) => el.textContent.trim())
      .filter(Boolean);
    const unique = [...new Set(texts)];
    if (unique.length >= 2) {
      const k = unique[0].replace(/:$/, '').trim();
      const v = unique[unique.length - 1].trim();
      if (k && v && k.length < 40 && v.length < 80 && !specs[k]) {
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
    url: adUrl,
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
    const parsed = parseVintedUrl(adUrl);
    if (!parsed) throw new Error('URL Vinted non reconnue.');

    const currentParsed = parseVintedUrl(location.href);
    const isCurrentItemPage = currentParsed && currentParsed.id === parsed.id;

    if (onStatus) onStatus('API Vinted...');
    const apiItem = await fetchVintedApiItem(parsed.id);
    if (apiItem) return normalizeVintedFromApi(apiItem, adUrl);

    if (isCurrentItemPage) {
      const domAd = extractVintedFromDoc(document, adUrl, parsed.id);
      if (domAd) return domAd;
    }

    const html = await fetchVintedHtml(adUrl);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const htmlAd = extractVintedFromDoc(doc, adUrl, parsed.id);
    if (htmlAd) return htmlAd;

    throw new Error("Impossible de lire l'article Vinted (ouvre la fiche puis réessaie).");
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
      results.push({ id: parsed.id, url: link.href, container: card, mountTarget: card });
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