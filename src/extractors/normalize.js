import { IGNORED_ATTR_KEYS } from '../config.js';
import { parseAdUrl } from '../utils/format.js';
import { extractAdFromNextDataDoc, fetchHtmlViaSession } from './nextData.js';
import { extractAdFromCurrentDom } from './domFallback.js';

export function normalizeAd(raw, adUrl, parsedUrl) {
  const rawAttrMap = {};
  const cleanAttributes = {};
  const usefulLinks = {};
  const priceInsights = {};

  (raw.attributes || []).forEach((a) => {
    if (!a) return;
    const key = a.key || '';
    const label = a.key_label || key;
    const val = a.value_label ?? a.value;
    if (val == null || val === '') return;

    const strVal = Array.isArray(val) ? val.join(', ') : String(val);
    if (key) rawAttrMap[key] = strVal;

    if (key === 'vehicle_history_report_public_url') {
      usefulLinks['Rapport historique (Autoviza)'] = strVal;
      return;
    }
    if (key === 'virtual_tour') {
      usefulLinks['Visite virtuelle / Video'] = strVal;
      return;
    }

    if (key === 'old_price') {
      priceInsights.ancien_prix_eur = Number(strVal) || strVal;
      return;
    }
    if (key === 'car_price_min') {
      priceInsights.estimation_min_eur = Number(strVal) || strVal;
      return;
    }
    if (key === 'car_price_max') {
      priceInsights.estimation_max_eur = Number(strVal) || strVal;
      return;
    }
    if (key === 'car_price_positioning') {
      priceInsights.positionnement_prix = strVal;
      return;
    }

    if (IGNORED_ATTR_KEYS.has(key)) return;
    if (/^https?:\/\//i.test(strVal)) return;

    if (label) {
      cleanAttributes[label] = strVal;
    }
  });

  const priceVal = Array.isArray(raw.price) ? raw.price[0] : raw.price;
  const rawImages = raw.images?.urls_large || raw.images?.urls || [];
  const photos = [...new Set(rawImages)].map((u) =>
    u.replace(/rule=ad-(thumb|small|image)/i, 'rule=ad-large')
  );

  return {
    id: String(raw.list_id || parsedUrl.id || ''),
    url: raw.url || adUrl,
    exporte_le: new Date().toISOString(),
    source_extraction: raw._source || 'next_data',
    categorie: {
      id: raw.category_id || null,
      nom: raw.category_name || parsedUrl.categorySlug || 'Autres',
      slug: parsedUrl.categorySlug || null
    },
    titre: raw.subject || '',
    prix_eur: priceVal != null ? Number(priceVal) : null,
    indicateurs_prix: priceInsights,
    date_publication: raw.first_publication_date || null,
    derniere_maj: raw.index_date || null,
    localisation: {
      ville: raw.location?.city || null,
      code_postal: raw.location?.zipcode || null,
      departement: raw.location?.department_name || null,
      region: raw.location?.region_name || null
    },
    vendeur: {
      nom: raw.owner?.name || null,
      type: raw.owner?.type === 'pro' ? 'Professionnel' : 'Particulier',
      siren: raw.owner?.siren || null
    },
    caracteristiques: cleanAttributes,
    liens_utiles: usefulLinks,
    description: raw.body || '',
    photos: {
      nombre: photos.length,
      urls_hd: photos
    },
    attributs_bruts: rawAttrMap
  };
}

export async function loadAdData(adUrl) {
  const parsedUrl = parseAdUrl(adUrl);
  if (!parsedUrl) throw new Error("URL d'annonce non reconnue.");

  const currentParsed = parseAdUrl(location.href);
  const isCurrentAdPage = currentParsed && currentParsed.id === parsedUrl.id;

  if (isCurrentAdPage) {
    const localAd = extractAdFromNextDataDoc(document, parsedUrl.id);
    if (localAd) return normalizeAd(localAd, adUrl, parsedUrl);
  }

  try {
    const html = await fetchHtmlViaSession(adUrl);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const fetchedAd = extractAdFromNextDataDoc(doc, parsedUrl.id);
    if (fetchedAd) return normalizeAd(fetchedAd, adUrl, parsedUrl);
  } catch (err) {
    if (isCurrentAdPage) {
      const domAd = extractAdFromCurrentDom(adUrl, parsedUrl);
      if (domAd) return normalizeAd(domAd, adUrl, parsedUrl);
    }
    throw err;
  }

  if (isCurrentAdPage) {
    const domAd = extractAdFromCurrentDom(adUrl, parsedUrl);
    if (domAd) return normalizeAd(domAd, adUrl, parsedUrl);
  }

  throw new Error("Impossible de lire les données (ouvre l'annonce puis réessaie).");
}
