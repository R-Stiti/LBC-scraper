const IGNORED_SPEC_KEYS_RE = /^(?:acheter|message|envoyer un message|faire une offre|favoris|partager|signaler|protection acheteurs|frais de port|en savoir plus|paiement|livraison|suivre|contacter|voir le profil)$/i;
const IGNORED_SPEC_VALS_RE = /^(?:acheter|message|faire une offre|suivre|voir plus|plus|moins)$/i;

const LANG_STOPWORDS = {
  it: /\b(?:con|per|del|della|delle|degli|tutti|tutte|anche|molto|usato|nuovo|spedizione|prezzo|trattabile|senza|pacco|buon|perfetto|ottimo|taglia|colore|condizioni|mai|indossato|scrivimi|funzionante|regalo|inclusi)\b/gi,
  es: /\b(?:con|para|del|muy|usado|nuevo|envio|precio|negociable|sin|buen|estado|perfecto|talla|color|nunca|puesto|escribeme|funciona|regalo|incluye|gracias)\b/gi,
  de: /\b(?:und|mit|fur|der|die|das|sehr|gebraucht|neu|versand|preis|ohne|guter|zustand|perfekt|grosse|farbe|nie|getragen|funktioniert|inklusive|gerne)\b/gi,
  nl: /\b(?:met|voor|van|een|zeer|gebruikt|nieuw|verzending|prijs|zonder|goede|staat|maat|kleur|nooit|gedragen|werkt|inclusief|stuur|bericht)\b/gi,
  pl: /\b(?:oraz|dla|bardzo|uzywany|nowy|wysylka|cena|bez|dobry|stan|rozmiar|kolor|nigdy|noszony|dziala|gratis|zapraszam|pytania)\b/gi,
  pt: /\b(?:com|para|muito|usado|novo|envio|preco|negociavel|sem|bom|estado|perfeito|tamanho|cor|nunca|funciona|oferta|inclui|obrigado)\b/gi,
  en: /\b(?:with|for|the|very|used|brand|new|shipping|price|without|good|condition|perfect|size|colour|color|never|worn|works|included|message)\b/gi,
  fr: /\b(?:avec|pour|les|des|une|tres|occasion|neuf|envoi|prix|negociable|sans|bon|etat|parfait|taille|couleur|jamais|porte|fonctionne|offert|merci)\b/gi
};

export function cleanVintedUrl(url) {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`;
  } catch {
    return String(url || '').split('?')[0];
  }
}

export function normalizeCmp(str) {
  return String(str || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

export function hasDistinctPair(a, b) {
  const na = normalizeCmp(a);
  const nb = normalizeCmp(b);
  return Boolean(na && nb && na !== nb);
}

export function parseMoney(val) {
  if (val == null) return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'object') {
    return parseMoney(val.amount ?? val.numeric ?? val.value ?? val.price);
  }
  const cleaned = String(val).replace(/[\u00a0\u202f\s]/g, '').replace(',', '.');
  const m = cleaned.match(/(\d+(?:\.\d{1,2})?)/);
  return m ? Number(m[1]) : null;
}

export function formatDateIso(ts) {
  if (!ts) return null;
  if (typeof ts === 'number') {
    const ms = ts < 1e12 ? ts * 1000 : ts;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? String(ts) : d.toISOString();
}

export function normalizeVintedPhotoUrl(url) {
  if (!url || typeof url !== 'string') return null;
  if (/avatar|50x50|100x100|icon/i.test(url)) return null;
  return url;
}

export function pick(obj, ...keys) {
  if (!obj || typeof obj !== 'object') return undefined;
  for (const k of keys) {
    const v = obj[k];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
}

export function detectLanguageHint(text) {
  const clean = String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (clean.length < 15) return null;

  let bestLang = null;
  let bestScore = 0;
  let secondScore = 0;

  for (const [lang, re] of Object.entries(LANG_STOPWORDS)) {
    const hits = clean.match(re);
    const score = hits ? hits.length : 0;
    if (score > bestScore) {
      secondScore = bestScore;
      bestScore = score;
      bestLang = lang;
    } else if (score > secondScore) {
      secondScore = score;
    }
  }

  return bestScore >= 2 && bestScore > secondScore ? bestLang : null;
}

export function readCleanText(el) {
  if (!el) return '';
  const clone = el.cloneNode(true);
  clone
    .querySelectorAll('button, [role="button"], [data-testid="translation-control"], script, style, svg')
    .forEach((n) => n.remove());
  clone.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  clone.querySelectorAll('p, div, li').forEach((blk) => blk.append('\n'));
  return (clone.textContent || '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\n\s*(?:plus|moins|voir plus|voir moins|read more|show less)\s*$/i, '')
    .trim();
}

export function getDescEl(doc) {
  return (
    doc.querySelector('[itemprop="description"]') ||
    doc.querySelector('[data-testid="item-description"]')
  );
}

export function readTitle(doc) {
  return (
    doc.querySelector('[data-testid="item-page-summary-plugin"] h1')?.textContent?.trim() ||
    doc.querySelector('h1')?.textContent?.trim() ||
    ''
  );
}

// --- Scanner linéaire Next.js App Router (__next_f.push) ---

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
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') break;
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

function findEnclosingObjects(str, pos, maxLevels = 2) {
  const results = [];
  let searchFrom = pos;
  const minPos = Math.max(0, pos - 24000);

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

function scanAnchorObjects(fullText, anchors, maxHitsPerAnchor = 6) {
  const found = [];
  const seenOffsets = new Set();

  for (const anchor of anchors) {
    let pos = 0;
    let hits = 0;
    while (hits < maxHitsPerAnchor && (pos = fullText.indexOf(anchor, pos)) !== -1) {
      const braceIdx = fullText.lastIndexOf('{', pos);
      if (braceIdx !== -1 && !seenOffsets.has(braceIdx)) {
        seenOffsets.add(braceIdx);
        found.push(...findEnclosingObjects(fullText, pos, 2));
      }
      pos += anchor.length;
      hits++;
    }
  }
  return found;
}

function mergeInto(target, src) {
  if (!src || typeof src !== 'object') return;
  for (const [k, v] of Object.entries(src)) {
    if (v === undefined || v === null || v === '') continue;
    if (
      target[k] === undefined ||
      (Array.isArray(v) && (!Array.isArray(target[k]) || v.length > target[k].length))
    ) {
      target[k] = v;
    }
  }
}

export function extractSsrSignals(doc, itemId, domHints = {}) {
  const chunks = [];
  doc.querySelectorAll('script').forEach((s) => {
    if (s.type === 'application/ld+json') return;
    const raw = s.textContent || '';
    if (!raw) return;
    if (raw.includes('__next_f.push')) {
      chunks.push(...extractFlightStrings(raw));
    } else if (raw.includes(String(itemId)) || raw.includes('feedback_reputation') || raw.includes('feedbackReputation')) {
      chunks.push(raw);
    }
  });

  if (chunks.length === 0) return null;
  const fullText = chunks.join('\n');

  const item = {};
  const itemAnchors = [
    `"id":${itemId}`,
    `"id":"${itemId}"`,
    `"item_id":${itemId}`,
    `"item_id":"${itemId}"`,
    `"itemId":${itemId}`,
    `"itemId":"${itemId}"`
  ];
  for (const obj of scanAnchorObjects(fullText, itemAnchors, 8)) {
    const candidate =
      obj.item && String(pick(obj.item, 'id', 'item_id', 'itemId')) === String(itemId)
        ? obj.item
        : obj.productItem && String(obj.productItem.id) === String(itemId)
          ? obj.productItem
          : String(pick(obj, 'id', 'item_id', 'itemId')) === String(itemId)
            ? obj
            : null;
    if (candidate && Object.keys(candidate).length >= 3) {
      mergeInto(item, candidate);
    }
  }

  // Pricing / protection / shipping / bundles (plugins souvent séparés de l'objet item)
  const pricing = {};
  for (const obj of scanAnchorObjects(fullText, [
    '"total_item_price"',
    '"totalItemPrice"',
    '"service_fee"',
    '"serviceFee"',
    '"price_with_discount"',
    '"priceWithDiscount"',
    '"shipping_price"',
    '"shippingPrice"',
    '"lowest_shipping_price"',
    '"lowestShippingPrice"',
    '"bundle_discounts"',
    '"bundleDiscounts"'
  ], 5)) {
    // Ignore les tuiles d'autres articles (recommandations) si un autre id est présent
    const objId = pick(obj, 'id', 'item_id', 'itemId');
    if (objId != null && String(objId) !== String(itemId)) continue;
    mergeInto(pricing, obj);
  }

  // Vendeur : ciblé par ID ou username DOM en priorité pour éviter le compte connecté
  const sellerId = domHints.sellerId || pick(item, 'user_id', 'userId', 'seller_id', 'sellerId') || item.user?.id || item.seller?.id;
  const sellerNameHint = domHints.sellerName ? normalizeCmp(domHints.sellerName) : null;
  const user = {};
  if (item.user && typeof item.user === 'object') mergeInto(user, item.user);
  if (item.seller && typeof item.seller === 'object') mergeInto(user, item.seller);

  const userAnchors = [];
  if (sellerId) {
    userAnchors.push(`"id":${sellerId}`, `"id":"${sellerId}"`, `"user_id":${sellerId}`, `"seller_id":${sellerId}`);
  }
  if (domHints.sellerName) {
    userAnchors.push(`"login":"${domHints.sellerName}"`, `"username":"${domHints.sellerName}"`);
  }
  userAnchors.push('"feedback_reputation"', '"feedbackReputation"', '"feedback_count"', '"feedbackCount"');

  for (const obj of scanAnchorObjects(fullText, userAnchors, 6)) {
    const cand = obj.user || obj.seller || obj;
    if (!cand || typeof cand !== 'object') continue;
    const candId = pick(cand, 'id', 'user_id', 'userId');
    const candName = pick(cand, 'login', 'username');
    const hasRatingFields =
      pick(cand, 'feedback_reputation', 'feedbackReputation', 'feedback_count', 'feedbackCount', 'rating', 'reviews') !== undefined;

    const idMatches = sellerId && candId != null && String(candId) === String(sellerId);
    const nameMatches = sellerNameHint && candName && normalizeCmp(candName) === sellerNameHint;

    if (idMatches || nameMatches || (!sellerId && !sellerNameHint && candName && hasRatingFields)) {
      mergeInto(user, cand);
    }
  }

  if (Object.keys(item).length === 0 && Object.keys(user).length === 0 && Object.keys(pricing).length === 0) {
    return null;
  }
  return { item, user, pricing };
}

// --- Extraction DOM 2026 (vendeur, note, protection acheteur, livraison, lots) ---

function splitLocation(rawLoc) {
  if (!rawLoc) return { ville: null, pays: null };
  const cleaned = String(rawLoc).replace(/\s+/g, ' ').trim();
  if (!cleaned) return { ville: null, pays: null };
  const parts = cleaned.split(',').map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 2) {
    return { ville: parts[0], pays: parts[parts.length - 1] };
  }
  return { ville: cleaned, pays: null };
}

function findSellerCard(doc, usernameEl, sellerLink) {
  let node = usernameEl || sellerLink;
  let best = node?.parentElement || null;
  for (let i = 0; i < 6 && node && node !== doc.body; i++) {
    const parent = node.parentElement;
    if (!parent || parent === doc.body) break;
    if (parent.querySelector('[data-testid="grid-item"], .feed-grid__item, h1')) break;
    const h = parent.offsetHeight || 0;
    if (h > 650) break;
    best = parent;
    if (parent.querySelector('.web_ui__Rating__rating, [data-testid="seller-location"]') || parent.tagName === 'SECTION') {
      if (parent.innerText && parent.innerText.length > 40) break;
    }
    node = parent;
  }
  return best;
}

export function extractDomSignals(doc) {
  const sidebar =
    doc.querySelector('[data-testid="item-page-summary-plugin"]')?.closest('aside, section, [class*="sidebar"]') ||
    doc.querySelector('aside') ||
    doc.body;

  // 1. Vendeur : username + lien /member/<id>
  const usernameEl =
    doc.querySelector('[data-testid="profile-username"]') ||
    doc.querySelector('[data-testid="item-owner-username"]');

  let sellerLink = usernameEl?.closest('a[href*="/member/"]') || null;
  if (!sellerLink && usernameEl?.parentElement) {
    sellerLink = usernameEl.parentElement.closest('div')?.querySelector('a[href*="/member/"]') || null;
  }
  if (!sellerLink) {
    const links = Array.from(doc.querySelectorAll('a[href*="/member/"]')).filter(
      (a) => !a.closest('header, nav, footer, [data-testid="grid-item"], .feed-grid__item')
    );
    sellerLink = links[0] || null;
  }

  const sellerProfileUrl = sellerLink?.href ? cleanVintedUrl(sellerLink.href) : null;
  const sellerId = sellerProfileUrl?.match(/\/member\/(\d+)/)?.[1] || null;
  const sellerName =
    usernameEl?.textContent?.trim() ||
    sellerLink?.querySelector('h4, span')?.textContent?.trim() ||
    null;

  const sellerCard = findSellerCard(doc, usernameEl, sellerLink);
  const sellerCardText = (sellerCard?.innerText || sellerCard?.textContent || '').trim();

  // 2. Note + nombre d'avis vendeur
  let sellerNote = null;
  let sellerReviews = null;
  const ratingRoot =
    sellerCard?.querySelector('.web_ui__Rating__rating, [data-testid*="rating"], [aria-label*="sur 5"], [aria-label*="out of 5"]') ||
    null;

  if (ratingRoot) {
    const aria = ratingRoot.getAttribute('aria-label') || ratingRoot.textContent || '';
    const mScore = aria.match(/(\d(?:[.,]\d)?)\s*(?:sur|out of|\/)\s*5/i);
    if (mScore) {
      sellerNote = `${Number(mScore[1].replace(',', '.')).toFixed(1)}/5`;
    } else {
      const fullStars = ratingRoot.querySelectorAll('.web_ui__Rating__full').length;
      const halfStars = ratingRoot.querySelectorAll('.web_ui__Rating__half').length;
      if (fullStars > 0 || halfStars > 0) {
        sellerNote = `${(fullStars + halfStars * 0.5).toFixed(1)}/5`;
      }
    }
    const labelEl = ratingRoot.querySelector('.web_ui__Rating__label') || ratingRoot.nextElementSibling;
    const mCount = (labelEl?.textContent || '').match(/(\d+)/);
    if (mCount) sellerReviews = Number(mCount[1]);
  }
  if (sellerReviews == null && sellerCardText) {
    const mRev = sellerCardText.match(/(\d+)\s*(?:avis|évaluations|evaluations|reviews)/i);
    if (mRev) sellerReviews = Number(mRev[1]);
  }

  // 3. Localisation, statut Pro, dernière connexion, badges
  const locRaw =
    doc.querySelector('[data-testid="seller-location"]')?.textContent?.trim() ||
    doc.querySelector('[data-testid="item-attributes-location"]')?.textContent?.trim() ||
    null;
  let { ville, pays } = splitLocation(locRaw);
  if (!ville && sellerCardText) {
    const mLoc = sellerCardText.match(
      /([A-ZÀ-Ÿ][A-Za-zÀ-ÿ' -]{1,35}),\s*(France|Italie|Italia|Espagne|España|Allemagne|Deutschland|Belgique|België|Pays-Bas|Nederland|Portugal|Pologne|Polska|Autriche|Luxembourg|Irlande|Royaume-Uni|Suède|Danemark|Finlande|Grèce|Roumanie|Croatie|Hongrie|Slovaquie|Tchéquie|Lituanie)/i
    );
    if (mLoc) {
      ville = mLoc[1].trim();
      pays = mLoc[2].trim();
    }
  }

  const isPro = /\b(?:Pro|Professionnel|Vendeur professionnel|Business)\b/i.test(sellerCardText);
  const lastSeenMatch = sellerCardText.match(/(?:Vu(?:e)?|Connecté(?:e)?|Dernière connexion|Last seen)\s*[^\n·|•]{2,40}/i);
  const lastSeen = lastSeenMatch ? lastSeenMatch[0].trim() : null;

  const badgePatterns = [
    { re: /envoi rapide|speedy shipping/i, label: 'Envoi rapide' },
    { re: /vendeur fr[eé]quent|frequent uploads/i, label: 'Vendeur frequent' },
    { re: /r[eé]ponse rapide|fast responder/i, label: 'Reponse rapide' },
    { re: /membre v[eé]rifi[eé]|verified/i, label: 'Verifie' }
  ];
  const badges = badgePatterns.filter((b) => b.re.test(sellerCardText)).map((b) => b.label);

  // 4. Prix, protection acheteurs, livraison, réductions lots, favoris
  const priceEl = doc.querySelector('[data-testid="item-price"]');
  const price = parseMoney(priceEl?.textContent);

  const sidebarText = (sidebar?.innerText || sidebar?.textContent || '').trim();
  const totalPriceEl = doc.querySelector(
    '[data-testid="item-total-price"], [aria-label*="Protection acheteurs"], [aria-label*="Buyer Protection"]'
  );
  let totalPrice = parseMoney(totalPriceEl?.textContent);
  if (totalPrice == null && sidebarText) {
    const mProt =
      sidebarText.match(/(\d+[.,]\d{2})\s*€[^\n]{0,35}(?:Protection acheteurs|Buyer Protection|incl)/i) ||
      sidebarText.match(/(?:Protection acheteurs|Buyer Protection)[^\n]{0,35}(\d+[.,]\d{2})\s*€/i);
    if (mProt) totalPrice = parseMoney(mProt[1]);
  }

  let shippingMin = null;
  const shipEl = doc.querySelector('[data-testid*="shipping-price"], [data-testid="item-shipping-banner-price"], [data-testid*="shipping"]');
  if (shipEl) {
    const mShip = (shipEl.textContent || '').match(/(\d+[.,]\d{2})\s*€/);
    if (mShip) shippingMin = parseMoney(mShip[1]);
  }
  if (shippingMin == null && sidebarText) {
    const mShipTxt = sidebarText.match(/(?:Envoi|Livraison|Frais de port|Shipping)[^\n€]{0,45}?(\d+[.,]\d{2})\s*€/i);
    if (mShipTxt) shippingMin = parseMoney(mShipTxt[1]);
  }

  let bundleDiscount = null;
  const bundleEl = doc.querySelector('[data-testid*="bundle"]');
  const bundleTxt = (bundleEl?.innerText || bundleEl?.textContent || sidebarText).replace(/\s+/g, ' ');
  const mBundle = bundleTxt.match(/(?:R[eé]ductions?\s+sur\s+les\s+lots|Acheter\s+un\s+lot|Bundle\s+discounts?)[^.]{0,50}?(?:jusqu'[aà]\s*-?\d+\s*%|-?\d+\s*%)/i);
  if (mBundle) bundleDiscount = mBundle[0].trim();

  let favouritesCount = null;
  const favEl = doc.querySelector('[data-testid="favourite-count"], [data-testid*="favourite-button"], button[aria-label*="favori"]');
  const mFav = (favEl?.textContent || '').match(/(\d+)/);
  if (mFav) favouritesCount = Number(mFav[1]);

  // 5. Caractéristiques DOM (data-testid="item-attributes-*" + .details-list__item)
  const specs = {};
  doc.querySelectorAll('[data-testid^="item-attributes-"], .details-list__item').forEach((row) => {
    if (row.querySelector('a[href*="/messages"], [data-testid*="buy"], [data-testid*="offer"], [data-testid*="message"]')) {
      return;
    }
    const texts = Array.from(row.querySelectorAll('.details-list__item-title, .details-list__item-value, [itemprop], span, p, a'))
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

  // 6. Breadcrumbs & JSON-LD
  const breadcrumbs = Array.from(
    doc.querySelectorAll('nav[aria-label*="breadcrumb"] a, ul.breadcrumbs a, [data-testid="breadcrumbs"] a')
  )
    .map((a) => a.textContent.trim())
    .filter((t) => t && !/^accueil$/i.test(t));

  let ldProduct = null;
  doc.querySelectorAll('script[type="application/ld+json"]').forEach((s) => {
    try {
      const data = JSON.parse(s.textContent);
      const list = Array.isArray(data) ? data : [data];
      list.forEach((entry) => {
        if (entry?.['@type'] === 'Product') ldProduct = entry;
      });
    } catch {
      // ignore
    }
  });

  const photoUrls = [];
  doc
    .querySelectorAll('[data-testid^="item-photo"] img[src*="vinted.net"], .item-photos img[src*="vinted.net"], figure img[src*="vinted.net"]')
    .forEach((img) => {
      if (img.closest('[data-testid="grid-item"], .feed-grid__item')) return;
      const clean = normalizeVintedPhotoUrl(img.currentSrc || img.src);
      if (clean) photoUrls.push(clean);
    });

  return {
    sellerId,
    sellerName,
    sellerProfileUrl,
    sellerNote,
    sellerReviews,
    isPro,
    lastSeen,
    badges,
    ville,
    pays,
    price,
    totalPrice,
    shippingMin,
    bundleDiscount,
    favouritesCount,
    specs,
    breadcrumbs,
    ldProduct,
    photoUrls
  };
}