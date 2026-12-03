import { ROOT_FOLDER, AD_URL_REGEX, LEGACY_AD_REGEX } from '../config.js';

export function parseAdUrl(url) {
  if (!url) return null;
  const m = url.match(AD_URL_REGEX) || url.match(LEGACY_AD_REGEX);
  if (!m) return null;
  const categorySlug = m[1];
  const id = m[2];
  if (['recherche', 'compte', 'messages', 'favoris', 'boutique'].includes(categorySlug.toLowerCase())) {
    return null;
  }
  return { categorySlug, id };
}

export function sanitizePathSegment(str, maxLen = 65) {
  return (
    String(str || 'divers')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, maxLen) || 'divers'
  );
}

export function sanitizeForPdf(text) {
  return String(text ?? '')
    .replace(/€/g, 'EUR')
    .replace(/œ/g, 'oe')
    .replace(/Œ/g, 'OE')
    .replace(/[’‘]/g, "'")
    .replace(/[“”«»]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/[\u00a0\u202f\u2009]/g, ' ')
    .replace(/•/g, '-')
    .replace(/…/g, '...')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

function getLocalDateFolder() {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function buildRelativePath(ad, ext) {
  const categoryFolder = sanitizePathSegment(
    ad.categorie?.nom || ad.categorie?.slug || 'Autres',
    40
  );
  const dateFolder = getLocalDateFolder();

  const k = ad.attributs_bruts || {};
  let nameParts;

  if (k.brand || k.u_car_brand) {
    nameParts = [
      'LBC',
      k.brand || k.u_car_brand,
      k.model || k.u_car_model,
      k.regdate,
      ad.prix_eur != null ? `${ad.prix_eur}eur` : null,
      ad.id
    ];
  } else {
    nameParts = [
      'LBC',
      (ad.titre || 'annonce').split(/\s+/).slice(0, 6).join('_'),
      ad.prix_eur != null ? `${ad.prix_eur}eur` : null,
      ad.id
    ];
  }

  const baseName = sanitizePathSegment(nameParts.filter(Boolean).join('_'), 75);
  return `${ROOT_FOLDER}/${categoryFolder}/${dateFolder}/${baseName}.${ext}`;
}
