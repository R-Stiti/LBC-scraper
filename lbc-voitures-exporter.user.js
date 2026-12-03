// ==UserScript==
// @name         LBC Voitures Exporter (PDF + JSON pour IA)
// @namespace    https://www.leboncoin.fr/
// @version      1.0.0
// @description  Exporte les annonces de voitures Leboncoin en PDF (fiche + description + photos HD) et/ou JSON depuis la liste ou la page d'annonce.
// @author       You
// @match        https://www.leboncoin.fr/*
// @require      https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js
// @grant        GM_xmlhttpRequest
// @grant        GM_addStyle
// @connect      www.leboncoin.fr
// @connect      img.leboncoin.fr
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const CAR_AD_REGEX = /\/(?:ad\/)?voitures\/(\d+)(?:\.htm)?(?:[/?#]|$)/i;
  const MAX_IMG_DIM = 1280; // Garde un PDF léger (~1-3 Mo) mais lisible pour l'inspection visuelle
  const JPEG_QUALITY = 0.82;
  const IMG_CONCURRENCY = 3;

  // ---------------------------------------------------------------------------
  // 1. Styles UI
  // ---------------------------------------------------------------------------
  GM_addStyle(`
    .lbc-ai-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      padding: 6px 10px;
      margin-top: 6px;
      background: #fff7f3;
      border: 1px solid #f5c6ae;
      border-radius: 8px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 12px;
      z-index: 20;
      position: relative;
      box-sizing: border-box;
    }
    .lbc-ai-bar--fullpage {
      padding: 10px 14px;
      margin: 12px 0;
      gap: 8px;
      font-size: 13px;
    }
    .lbc-ai-bar--floating {
      position: fixed;
      bottom: 18px;
      right: 18px;
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);
      z-index: 99999;
    }
    .lbc-ai-label {
      font-weight: 700;
      color: #c2410c;
      margin-right: 4px;
      user-select: none;
    }
    .lbc-ai-btn {
      appearance: none;
      border: 1px solid #ec5a13;
      background: #ec5a13;
      color: #ffffff;
      border-radius: 6px;
      padding: 4px 10px;
      font-size: inherit;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.15s ease, opacity 0.15s ease;
      line-height: 1.3;
    }
    .lbc-ai-btn:hover:not(:disabled) {
      background: #c94709;
    }
    .lbc-ai-btn--secondary {
      background: #ffffff;
      color: #ec5a13;
    }
    .lbc-ai-btn--secondary:hover:not(:disabled) {
      background: #ffede4;
    }
    .lbc-ai-btn:disabled {
      opacity: 0.65;
      cursor: wait;
    }
    .lbc-ai-toast {
      position: fixed;
      bottom: 20px;
      left: 50%;
      transform: translateX(-50%);
      background: #1f2937;
      color: #ffffff;
      padding: 10px 16px;
      border-radius: 8px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 13px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);
      z-index: 100000;
      max-width: 90vw;
    }
    .lbc-ai-toast--error {
      background: #b91c1c;
    }
  `);

  // ---------------------------------------------------------------------------
  // 2. Utilitaires généraux
  // ---------------------------------------------------------------------------
  function getCarAdId(url) {
    if (!url) return null;
    const match = url.match(CAR_AD_REGEX);
    return match ? match[1] : null;
  }

  function showToast(message, isError = false, duration = 4000) {
    const existing = document.querySelector('.lbc-ai-toast');
    if (existing) existing.remove();
    const el = document.createElement('div');
    el.className = `lbc-ai-toast ${isError ? 'lbc-ai-toast--error' : ''}`;
    el.textContent = message;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), duration);
  }

  function sanitizeFilename(str) {
    return String(str || 'annonce')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 70);
  }

  // jsPDF Helvetica gère le Latin-1 mais casse sur €, œ, espaces insécables fines et emojis
  function sanitizeForPdf(text) {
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
      // Supprime emojis et caractères hors Latin-1 étendu
      .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '')
      .replace(/[ \t]+\n/g, '\n')
      .trim();
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  function buildBaseFilename(ad) {
    const c = ad.caracteristiques_cles || {};
    const parts = [
      'LBC',
      c.marque || ad.titre?.split(' ').slice(0, 2).join('_'),
      c.modele,
      c.annee_modele,
      ad.prix_eur != null ? `${ad.prix_eur}eur` : null,
      ad.id
    ].filter(Boolean);
    return sanitizeFilename(parts.join('_'));
  }

  // ---------------------------------------------------------------------------
  // 3. Extraction des données (Next.js __NEXT_DATA__ + fallback fetch / DOM)
  // ---------------------------------------------------------------------------
  function extractAdFromNextDataDoc(doc, expectedAdId) {
    const script = doc.getElementById('__NEXT_DATA__');
    if (!script || !script.textContent) return null;
    try {
      const parsed = JSON.parse(script.textContent);
      const ad =
        parsed?.props?.pageProps?.ad ||
        parsed?.props?.initialProps?.ad ||
        null;
      if (!ad) return null;
      if (expectedAdId && String(ad.list_id) !== String(expectedAdId)) {
        return null; // État périmé après navigation SPA Next.js
      }
      return ad;
    } catch {
      return null;
    }
  }

  function extractAdFromCurrentDom(adUrl, adId) {
    const title =
      document.querySelector('h1')?.textContent?.trim() ||
      document.title.replace(/\s*-\s*Voitures.*$/i, '').trim();

    const priceText =
      document.querySelector('[data-qa-id="adview_price"]')?.textContent || '';
    const priceMatch = priceText.replace(/\s/g, '').match(/(\d+)/);
    const price = priceMatch ? Number(priceMatch[1]) : null;

    const description =
      document.querySelector('[data-qa-id="adview_description_container"]')?.innerText?.trim() ||
      '';

    const attrs = [];
    document.querySelectorAll('[data-qa-id^="criteria_item_"]').forEach((node) => {
      const key = node.getAttribute('data-qa-id').replace('criteria_item_', '');
      const texts = Array.from(node.querySelectorAll('p, span, div'))
        .map((el) => el.textContent.trim())
        .filter(Boolean);
      const unique = [...new Set(texts)];
      if (unique.length >= 2) {
        attrs.push({ key, key_label: unique[0], value_label: unique[unique.length - 1] });
      }
    });

    const imgSet = new Set();
    document.querySelectorAll('img[src*="img.leboncoin.fr"]').forEach((img) => {
      if (img.src.includes('rule=ad-')) {
        imgSet.add(img.src.replace(/rule=ad-[a-z]+/i, 'rule=ad-large'));
      }
    });

    if (!title && !description && imgSet.size === 0) return null;

    return {
      list_id: Number(adId) || adId,
      url: adUrl,
      subject: title,
      price: price != null ? [price] : [],
      body: description,
      attributes: attrs,
      images: { urls_large: Array.from(imgSet) },
      _source: 'dom_fallback'
    };
  }

  async function fetchHtmlViaSession(url) {
    // 1. Essai fetch natif same-origin (partage directement les cookies / session active)
    try {
      const res = await fetch(url, {
        credentials: 'include',
        headers: { Accept: 'text/html,application/xhtml+xml' }
      });
      if (res.ok) {
        const html = await res.text();
        if (html.includes('__NEXT_DATA__')) return html;
      }
    } catch {
      // Fallback GM_xmlhttpRequest ci-dessous
    }

    // 2. Fallback GM_xmlhttpRequest
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET',
        url,
        timeout: 15000,
        onload: (resp) => {
          if (resp.status >= 200 && resp.status < 400 && resp.responseText.includes('__NEXT_DATA__')) {
            resolve(resp.responseText);
          } else {
            reject(new Error(`HTTP ${resp.status} (possible protection anti-bot DataDome)`));
          }
        },
        onerror: () => reject(new Error('Erreur réseau lors du fetch de l\'annonce')),
        ontimeout: () => reject(new Error('Timeout lors du chargement de l\'annonce'))
      });
    });
  }

  function normalizeVehicleAd(raw, adUrl) {
    const attrMap = {};
    const allAttributes = {};

    (raw.attributes || []).forEach((a) => {
      if (!a) return;
      const label = a.key_label || a.key;
      const val = a.value_label || a.value;
      if (a.key && val != null && val !== '') {
        attrMap[a.key] = val;
      }
      if (label && val != null && val !== '') {
        allAttributes[label] = val;
      }
    });

    const priceVal = Array.isArray(raw.price) ? raw.price[0] : raw.price;
    const rawImages =
      raw.images?.urls_large ||
      raw.images?.urls ||
      [];

    // Déduplique et force la résolution HD quand possible
    const photos = [...new Set(rawImages)].map((u) =>
      u.replace(/rule=ad-(thumb|small|image)/i, 'rule=ad-large')
    );

    return {
      id: String(raw.list_id || getCarAdId(adUrl) || ''),
      url: raw.url || adUrl,
      exporte_le: new Date().toISOString(),
      source_extraction: raw._source || 'next_data',
      titre: raw.subject || '',
      prix_eur: priceVal != null ? Number(priceVal) : null,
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
      caracteristiques_cles: {
        marque: attrMap.brand || attrMap.u_car_brand || null,
        modele: attrMap.model || attrMap.u_car_model || null,
        annee_modele: attrMap.regdate || null,
        mise_en_circulation: attrMap.issuance_date || null,
        kilometrage: attrMap.mileage || null,
        carburant: attrMap.fuel || null,
        boite_vitesse: attrMap.gearbox || null,
        puissance_fiscale: attrMap.horsepower || null,
        puissance_din: attrMap.horse_power_din || null,
        critair: attrMap.critair || null,
        permis: attrMap.vehicle_type || attrMap.driving_license || null,
        nb_portes: attrMap.doors || null,
        nb_places: attrMap.seats || null,
        couleur: attrMap.vehicule_color || null,
        etat_vehicule: attrMap.vehicle_damage || null
      },
      toutes_caracteristiques: allAttributes,
      description: raw.body || '',
      photos: {
        nombre: photos.length,
        urls_hd: photos
      }
    };
  }

  async function loadVehicleAdData(adUrl) {
    const adId = getCarAdId(adUrl);
    const isCurrentAdPage = getCarAdId(location.href) === adId;

    // 1. Si déjà sur la page de l'annonce, tente __NEXT_DATA__ directement
    if (isCurrentAdPage) {
      const localAd = extractAdFromNextDataDoc(document, adId);
      if (localAd) return normalizeVehicleAd(localAd, adUrl);
    }

    // 2. Fetch la page HTML complète de l'annonce
    try {
      const html = await fetchHtmlViaSession(adUrl);
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const fetchedAd = extractAdFromNextDataDoc(doc, adId);
      if (fetchedAd) return normalizeVehicleAd(fetchedAd, adUrl);
    } catch (err) {
      // Si on est sur la page de l'annonce, on tente le fallback DOM avant d'abandonner
      if (isCurrentAdPage) {
        const domAd = extractAdFromCurrentDom(adUrl, adId);
        if (domAd) return normalizeVehicleAd(domAd, adUrl);
      }
      throw err;
    }

    if (isCurrentAdPage) {
      const domAd = extractAdFromCurrentDom(adUrl, adId);
      if (domAd) return normalizeVehicleAd(domAd, adUrl);
    }

    throw new Error('Impossible de lire les données de l\'annonce (ouvre la page de l\'annonce puis réessaie).');
  }

  // ---------------------------------------------------------------------------
  // 4. Téléchargement & compression des photos (bypass CORS via GM_xmlhttpRequest)
  // ---------------------------------------------------------------------------
  function fetchImageAsJpegDataUrl(url) {
    return new Promise((resolve) => {
      GM_xmlhttpRequest({
        method: 'GET',
        url,
        responseType: 'blob',
        timeout: 15000,
        onload: (resp) => {
          if (resp.status < 200 || resp.status >= 400 || !resp.response) {
            resolve(null);
            return;
          }
          const blobUrl = URL.createObjectURL(resp.response);
          const img = new Image();
          img.onload = () => {
            try {
              let { width, height } = img;
              if (width > MAX_IMG_DIM || height > MAX_IMG_DIM) {
                const ratio = Math.min(MAX_IMG_DIM / width, MAX_IMG_DIM / height);
                width = Math.round(width * ratio);
                height = Math.round(height * ratio);
              }
              const canvas = document.createElement('canvas');
              canvas.width = width;
              canvas.height = height;
              const ctx = canvas.getContext('2d');
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, width, height);
              ctx.drawImage(img, 0, 0, width, height);
              const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
              resolve({ dataUrl, width, height });
            } catch {
              resolve(null);
            } finally {
              URL.revokeObjectURL(blobUrl);
            }
          };
          img.onerror = () => {
            URL.revokeObjectURL(blobUrl);
            resolve(null);
          };
          img.src = blobUrl;
        },
        onerror: () => resolve(null),
        ontimeout: () => resolve(null)
      });
    });
  }

  async function downloadAllPhotos(urls, onProgress) {
    const results = new Array(urls.length).fill(null);
    let completed = 0;
    let cursor = 0;

    async function worker() {
      while (cursor < urls.length) {
        const idx = cursor++;
        results[idx] = await fetchImageAsJpegDataUrl(urls[idx]);
        completed++;
        if (onProgress) onProgress(completed, urls.length);
      }
    }

    const workers = Array.from(
      { length: Math.min(IMG_CONCURRENCY, urls.length) },
      () => worker()
    );
    await Promise.all(workers);
    return results.filter(Boolean);
  }

  // ---------------------------------------------------------------------------
  // 5. Génération JSON & PDF
  // ---------------------------------------------------------------------------
  function exportJson(ad) {
    const blob = new Blob([JSON.stringify(ad, null, 2)], {
      type: 'application/json;charset=utf-8'
    });
    triggerDownload(blob, `${buildBaseFilename(ad)}.json`);
  }

  async function exportPdf(ad, onStatus) {
    const JsPDFCtor =
      (window.jspdf && window.jspdf.jsPDF) ||
      (typeof jspdf !== 'undefined' && jspdf.jsPDF);

    if (!JsPDFCtor) {
      throw new Error('Librairie jsPDF introuvable (vérifie le @require Tampermonkey).');
    }

    const doc = new JsPDFCtor({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 14;
    const contentW = pageW - margin * 2;
    let y = margin;

    const ensureSpace = (neededHeight) => {
      if (y + neededHeight > pageH - margin) {
        doc.addPage();
        y = margin;
      }
    };

    // --- Bandeau Titre + Prix ---
    doc.setFillColor(236, 90, 19);
    doc.rect(0, 0, pageW, 12, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('FICHE ANNONCE LEBONCOIN - VOITURE', margin, 8);
    doc.setFont('helvetica', 'normal');
    doc.text(`ID ${sanitizeForPdf(ad.id)}`, pageW - margin, 8, { align: 'right' });

    y = 20;
    doc.setTextColor(20, 20, 20);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    const titleLines = doc.splitTextToSize(sanitizeForPdf(ad.titre || 'Annonce vehicule'), contentW - 35);
    doc.text(titleLines, margin, y);

    if (ad.prix_eur != null) {
      doc.setTextColor(236, 90, 19);
      doc.setFontSize(16);
      const priceStr = `${ad.prix_eur.toLocaleString('fr-FR').replace(/\s/g, ' ')} EUR`;
      doc.text(sanitizeForPdf(priceStr), pageW - margin, y, { align: 'right' });
    }
    y += Math.max(titleLines.length * 6.5, 8) + 2;

    // --- Sous-infos (Lieu, Vendeur, Date, URL) ---
    doc.setTextColor(80, 80, 80);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    const locParts = [
      ad.localisation.ville,
      ad.localisation.code_postal,
      ad.localisation.departement
    ].filter(Boolean);
    const metaLine = [
      locParts.length ? `Lieu : ${locParts.join(' ')}` : null,
      `Vendeur : ${ad.vendeur.type}${ad.vendeur.nom ? ` (${ad.vendeur.nom})` : ''}`,
      ad.date_publication ? `Publiee : ${ad.date_publication.slice(0, 16).replace('T', ' ')}` : null
    ].filter(Boolean).join('  |  ');

    const metaLines = doc.splitTextToSize(sanitizeForPdf(metaLine), contentW);
    doc.text(metaLines, margin, y);
    y += metaLines.length * 4.5 + 1;

    doc.setTextColor(37, 99, 235);
    doc.setFontSize(8.5);
    doc.text(sanitizeForPdf(ad.url), margin, y);
    y += 6;

    // --- Caractéristiques en grille 2 colonnes ---
    const specsEntries = Object.entries(ad.toutes_caracteristiques || {});
    if (specsEntries.length > 0) {
      doc.setTextColor(20, 20, 20);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11.5);
      doc.text('Caracteristiques du vehicule', margin, y);
      y += 4;

      const colW = (contentW - 4) / 2;
      doc.setFontSize(9);

      for (let i = 0; i < specsEntries.length; i += 2) {
        const left = specsEntries[i];
        const right = specsEntries[i + 1];
        const rowH = 6.5;
        ensureSpace(rowH + 2);

        if ((i / 2) % 2 === 0) {
          doc.setFillColor(246, 246, 248);
          doc.rect(margin, y, contentW, rowH, 'F');
        }

        const drawCell = (entry, xStart) => {
          if (!entry) return;
          const [k, v] = entry;
          doc.setFont('helvetica', 'bold');
          doc.setTextColor(70, 70, 70);
          const kText = sanitizeForPdf(`${k} :`).slice(0, 28);
          doc.text(kText, xStart + 2, y + 4.5);

          doc.setFont('helvetica', 'normal');
          doc.setTextColor(20, 20, 20);
          const vText = sanitizeForPdf(String(v)).slice(0, 34);
          doc.text(vText, xStart + colW - 2, y + 4.5, { align: 'right' });
        };

        drawCell(left, margin);
        drawCell(right, margin + colW + 4);
        y += rowH;
      }
      y += 6;
    }

    // --- Description complète ---
    ensureSpace(16);
    doc.setTextColor(20, 20, 20);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.text('Description du vendeur', margin, y);
    y += 5.5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(35, 35, 35);
    const cleanDesc = sanitizeForPdf(ad.description || 'Aucune description.');
    const descLines = doc.splitTextToSize(cleanDesc, contentW);
    const lineH = 4.6;

    for (const line of descLines) {
      ensureSpace(lineH);
      doc.text(line, margin, y);
      y += lineH;
    }

    // --- Photos HD (2 par page A4) ---
    const photoUrls = ad.photos?.urls_hd || [];
    if (photoUrls.length > 0) {
      if (onStatus) onStatus(`Photos 0/${photoUrls.length}...`);
      const images = await downloadAllPhotos(photoUrls, (done, total) => {
        if (onStatus) onStatus(`Photos ${done}/${total}...`);
      });

      const slotH = (pageH - margin * 2 - 14) / 2; // 2 grands emplacements par page
      const maxImgW = contentW;
      const maxImgH = slotH - 6;

      images.forEach((img, index) => {
        const slotIndex = index % 2;
        if (slotIndex === 0) {
          doc.addPage();
        }
        const slotTop = margin + slotIndex * (slotH + 10);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(100, 100, 100);
        doc.text(`Photo ${index + 1} / ${images.length}`, margin, slotTop + 3);

        const scale = Math.min(maxImgW / img.width, maxImgH / img.height);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        const xCentered = margin + (maxImgW - drawW) / 2;
        const yImg = slotTop + 5;

        doc.addImage(img.dataUrl, 'JPEG', xCentered, yImg, drawW, drawH, undefined, 'FAST');
      });
    }

    doc.save(`${buildBaseFilename(ad)}.pdf`);
  }

  // ---------------------------------------------------------------------------
  // 6. Création & gestion des boutons
  // ---------------------------------------------------------------------------
  function createActionBar(adUrl, isFullPage = false) {
    const bar = document.createElement('div');
    bar.className = `lbc-ai-bar ${isFullPage ? 'lbc-ai-bar--fullpage' : ''}`;
    bar.dataset.lbcAiBar = '1';

    // Empêche le clic sur la barre d'ouvrir le lien de la carte annonce
    const stopNav = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };
    bar.addEventListener('click', stopNav);
    bar.addEventListener('mousedown', (e) => e.stopPropagation());

    const label = document.createElement('span');
    label.className = 'lbc-ai-label';
    label.textContent = isFullPage ? 'Export IA Voiture :' : 'Export IA :';
    bar.appendChild(label);

    const makeBtn = (text, secondary, mode) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `lbc-ai-btn ${secondary ? 'lbc-ai-btn--secondary' : ''}`;
      btn.textContent = text;

      btn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (btn.disabled) return;

        const allBtns = bar.querySelectorAll('button');
        allBtns.forEach((b) => (b.disabled = true));
        const originalText = btn.textContent;

        try {
          btn.textContent = 'Chargement...';
          const adData = await loadVehicleAdData(adUrl);

          if (mode === 'json' || mode === 'both') {
            exportJson(adData);
          }
          if (mode === 'pdf' || mode === 'both') {
            await exportPdf(adData, (status) => {
              btn.textContent = status;
            });
          }

          btn.textContent = 'Telecharge !';
          setTimeout(() => {
            btn.textContent = originalText;
          }, 2000);
        } catch (err) {
          console.error('[LBC Voitures Exporter]', err);
          showToast(
            `Echec export : ${err.message || err}. Astuce : ouvre l'annonce et clique sur le bouton en haut.`,
            true,
            5500
          );
          btn.textContent = 'Erreur';
          setTimeout(() => {
            btn.textContent = originalText;
          }, 2500);
        } finally {
          allBtns.forEach((b) => (b.disabled = false));
        }
      });

      return btn;
    };

    bar.appendChild(makeBtn('PDF (Texte + Photos)', false, 'pdf'));
    bar.appendChild(makeBtn('JSON', true, 'json'));
    if (isFullPage) {
      bar.appendChild(makeBtn('PDF + JSON', true, 'both'));
    }

    return bar;
  }

  // ---------------------------------------------------------------------------
  // 7. Injection dynamique (liste d'annonces + page grand format + navigation SPA)
  // ---------------------------------------------------------------------------
  function injectListCardButtons() {
    const currentPageAdId = getCarAdId(location.href);
    const links = document.querySelectorAll('a[href*="/voitures/"]');

    links.forEach((link) => {
      if (link.closest('header, nav, footer')) return;
      const adId = getCarAdId(link.href);
      if (!adId || adId === currentPageAdId) return;

      const card =
        link.closest('article, [data-qa-id="aditem_container"], [data-test-id="ad"]') ||
        link;

      if (card.dataset.lbcAiInjected === adId) return;
      if (card.querySelector('[data-lbc-ai-bar="1"]')) return;

      // Évite les petits liens textes ou vignettes sans structure de carte
      if (card.offsetHeight < 80) return;

      card.dataset.lbcAiInjected = adId;
      const bar = createActionBar(link.href, false);

      // Si la carte est une balise <a> seule dans un wrapper dédié, on place la barre juste dessous
      if (
        card.tagName === 'A' &&
        card.parentElement &&
        card.parentElement.children.length === 1 &&
        !card.parentElement.querySelector('[data-lbc-ai-bar="1"]')
      ) {
        card.parentElement.appendChild(bar);
      } else {
        card.appendChild(bar);
      }
    });
  }

  function injectFullAdButton() {
    const adId = getCarAdId(location.href);
    const existing = document.getElementById('lbc-ai-fullpage-bar');

    if (!adId) {
      if (existing) existing.remove();
      return;
    }

    if (existing && existing.dataset.adId === adId) return;
    if (existing) existing.remove();

    const bar = createActionBar(location.href, true);
    bar.id = 'lbc-ai-fullpage-bar';
    bar.dataset.adId = adId;

    const h1 = document.querySelector('h1');
    if (h1 && h1.parentElement) {
      h1.insertAdjacentElement('afterend', bar);
    } else {
      bar.classList.add('lbc-ai-bar--floating');
      document.body.appendChild(bar);
    }
  }

  let debounceTimer = null;
  function scanPage() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      injectFullAdButton();
      injectListCardButtons();
    }, 250);
  }

  // Observe le DOM (scroll infini, pagination, navigation SPA Next.js)
  const observer = new MutationObserver(scanPage);
  observer.observe(document.body, { childList: true, subtree: true });

  // Détecte aussi les changements d'URL SPA
  let lastUrl = location.href;
  setInterval(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      scanPage();
    }
  }, 500);

  scanPage();
})();