import { ROOT_FOLDER, AD_URL_REGEX, LEGACY_AD_REGEX, VINTED_ITEM_REGEX } from '../config.js';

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

export function parseVintedUrl(url) {
  if (!url) return null;
  const m = url.match(VINTED_ITEM_REGEX);
  if (!m) return null;
  return { id: m[1] };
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
    .replace(/\u20AC/g, 'EUR')
    .replace(/\u0153/g, 'oe')
    .replace(/\u0152/g, 'OE')
    .replace(/[\u2019\u2018]/g, "'")
    .replace(/[\u201C\u201D\u00AB\u00BB]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u00a0\u202f\u2009]/g, ' ')
    .replace(/\u2022/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

export function formatEur(val) {
  const num = Number(val);
  if (Number.isNaN(num)) return String(val);
  const formatted = Number.isInteger(num)
    ? num.toLocaleString('fr-FR')
    : num.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${formatted.replace(/\s/g, ' ')} EUR`;
}

function getLocalDateFolder() {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function buildRelativePath(ad, ext) {
  const siteFolder = sanitizePathSegment(ad.plateforme?.dossier || 'Leboncoin', 25);
  const prefix = sanitizePathSegment(ad.plateforme?.prefixe || 'LBC', 12);
  const categoryFolder = sanitizePathSegment(
    ad.categorie?.nom || ad.categorie?.slug || 'Autres',
    40
  );
  const dateFolder = getLocalDateFolder();

  const k = ad.attributs_bruts || {};
  let nameParts;

  if (k.brand || k.u_car_brand) {
    nameParts = [
      prefix,
      k.brand || k.u_car_brand,
      k.model || k.u_car_model,
      k.regdate,
      ad.prix_eur != null ? `${Math.round(ad.prix_eur)}eur` : null,
      ad.id
    ];
  } else if (ad.caracteristiques?.Marque) {
    nameParts = [
      prefix,
      ad.caracteristiques.Marque,
      (ad.titre || 'article').split(/\s+/).slice(0, 5).join('_'),
      ad.prix_eur != null ? `${Math.round(ad.prix_eur)}eur` : null,
      ad.id
    ];
  } else {
    nameParts = [
      prefix,
      (ad.titre || 'annonce').split(/\s+/).slice(0, 6).join('_'),
      ad.prix_eur != null ? `${Math.round(ad.prix_eur)}eur` : null,
      ad.id
    ];
  }

  const baseName = sanitizePathSegment(nameParts.filter(Boolean).join('_'), 75);
  return `${ROOT_FOLDER}/${siteFolder}/${categoryFolder}/${dateFolder}/${baseName}.${ext}`;
}