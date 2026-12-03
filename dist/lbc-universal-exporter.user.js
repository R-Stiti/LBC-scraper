// ==UserScript==
// @name         LBC Universal Exporter (PDF + JSON par catégorie)
// @namespace    https://www.leboncoin.fr/
// @version      1.2.1
// @description  Exporte n'importe quelle annonce Leboncoin en PDF (fiche + Autoviza + description + photos HD) et/ou JSON, rangés dans LBC_Exporter/<Catégorie>/.
// @updateURL    https://raw.githubusercontent.com/R-Stiti/LBC-scraper/main/dist/lbc-universal-exporter.user.js
// @downloadURL  https://raw.githubusercontent.com/R-Stiti/LBC-scraper/main/dist/lbc-universal-exporter.user.js
// @match        https://www.leboncoin.fr/*
// @require      https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js
// @grant        GM_xmlhttpRequest
// @grant        GM_addStyle
// @grant        GM_download
// @connect      www.leboncoin.fr
// @connect      img.leboncoin.fr
// @connect      autoviza.fr
// @run-at       document-idle
// ==/UserScript==

(() => {
  // src/ui/styles.css
  var styles_default = '.lbc-ai-bar {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: 6px;\n  padding: 6px 10px;\n  margin-top: 6px;\n  background: #fff7f3;\n  border: 1px solid #f5c6ae;\n  border-radius: 8px;\n  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;\n  font-size: 12px;\n  z-index: 20;\n  position: relative;\n  box-sizing: border-box;\n}\n.lbc-ai-bar--fullpage {\n  padding: 10px 14px;\n  margin: 12px 0;\n  gap: 8px;\n  font-size: 13px;\n}\n.lbc-ai-bar--floating {\n  position: fixed;\n  bottom: 18px;\n  right: 18px;\n  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);\n  z-index: 99999;\n}\n.lbc-ai-label {\n  font-weight: 700;\n  color: #c2410c;\n  margin-right: 4px;\n  user-select: none;\n}\n.lbc-ai-btn {\n  appearance: none;\n  border: 1px solid #ec5a13;\n  background: #ec5a13;\n  color: #ffffff;\n  border-radius: 6px;\n  padding: 4px 10px;\n  font-size: inherit;\n  font-weight: 600;\n  cursor: pointer;\n  transition: background 0.15s ease, opacity 0.15s ease;\n  line-height: 1.3;\n}\n.lbc-ai-btn:hover:not(:disabled) {\n  background: #c94709;\n}\n.lbc-ai-btn--secondary {\n  background: #ffffff;\n  color: #ec5a13;\n}\n.lbc-ai-btn--secondary:hover:not(:disabled) {\n  background: #ffede4;\n}\n.lbc-ai-btn:disabled {\n  opacity: 0.65;\n  cursor: wait;\n}\n.lbc-ai-toast {\n  position: fixed;\n  bottom: 20px;\n  left: 50%;\n  transform: translateX(-50%);\n  background: #1f2937;\n  color: #ffffff;\n  padding: 10px 16px;\n  border-radius: 8px;\n  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;\n  font-size: 13px;\n  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);\n  z-index: 100000;\n  max-width: 90vw;\n  word-break: break-word;\n}\n.lbc-ai-toast--error {\n  background: #b91c1c;\n}\n';

  // src/config.js
  var ROOT_FOLDER = "LBC_Exporter";
  var AD_URL_REGEX = /\/ad\/([a-z0-9_-]+)\/(\d+)(?:[/?#]|$)/i;
  var LEGACY_AD_REGEX = /\/([a-z0-9_-]+)\/(\d+)\.htm(?:[/?#]|$)/i;
  var MAX_IMG_DIM = 1280;
  var JPEG_QUALITY = 0.82;
  var IMG_CONCURRENCY = 3;
  var IGNORED_ATTR_KEYS = /* @__PURE__ */ new Set([
    "activity_sector",
    "recent_used_vehicle",
    "has_visibility_option",
    "store_logo",
    "store_name",
    "online_store_id",
    "is_import",
    "argus_object_id",
    "licence_plate_available",
    "vehicle_history_report_status",
    "rating_score",
    "rating_count",
    "custom_ref",
    "old_price",
    "car_price_min",
    "car_price_max",
    "car_price_positioning",
    "vehicle_history_report_public_url",
    "virtual_tour",
    "ad_warranty_type",
    "vehicle_available_payment_methods",
    "vehicle_is_eligible_p2p"
  ]);

  // src/utils/format.js
  function parseAdUrl(url) {
    if (!url) return null;
    const m = url.match(AD_URL_REGEX) || url.match(LEGACY_AD_REGEX);
    if (!m) return null;
    const categorySlug = m[1];
    const id = m[2];
    if (["recherche", "compte", "messages", "favoris", "boutique"].includes(categorySlug.toLowerCase())) {
      return null;
    }
    return { categorySlug, id };
  }
  function sanitizePathSegment(str, maxLen = 65) {
    return String(str || "divers").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, maxLen) || "divers";
  }
  function sanitizeForPdf(text) {
    return String(text ?? "").replace(/€/g, "EUR").replace(/œ/g, "oe").replace(/Œ/g, "OE").replace(/[’‘]/g, "'").replace(/[“”«»]/g, '"').replace(/[–—]/g, "-").replace(/[\u00a0\u202f\u2009]/g, " ").replace(/•/g, "-").replace(/…/g, "...").replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "").replace(/[ \t]+\n/g, "\n").trim();
  }
  function getLocalDateFolder() {
    const now = /* @__PURE__ */ new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }
  function buildRelativePath(ad, ext) {
    const categoryFolder = sanitizePathSegment(
      ad.categorie?.nom || ad.categorie?.slug || "Autres",
      40
    );
    const dateFolder = getLocalDateFolder();
    const k = ad.attributs_bruts || {};
    let nameParts;
    if (k.brand || k.u_car_brand) {
      nameParts = [
        "LBC",
        k.brand || k.u_car_brand,
        k.model || k.u_car_model,
        k.regdate,
        ad.prix_eur != null ? `${ad.prix_eur}eur` : null,
        ad.id
      ];
    } else {
      nameParts = [
        "LBC",
        (ad.titre || "annonce").split(/\s+/).slice(0, 6).join("_"),
        ad.prix_eur != null ? `${ad.prix_eur}eur` : null,
        ad.id
      ];
    }
    const baseName = sanitizePathSegment(nameParts.filter(Boolean).join("_"), 75);
    return `${ROOT_FOLDER}/${categoryFolder}/${dateFolder}/${baseName}.${ext}`;
  }

  // src/extractors/nextData.js
  function extractAdFromNextDataDoc(doc, expectedAdId) {
    const script = doc.getElementById("__NEXT_DATA__");
    if (!script || !script.textContent) return null;
    try {
      const parsed = JSON.parse(script.textContent);
      const ad = parsed?.props?.pageProps?.ad || parsed?.props?.initialProps?.ad || null;
      if (!ad) return null;
      if (expectedAdId && String(ad.list_id) !== String(expectedAdId)) {
        return null;
      }
      return ad;
    } catch {
      return null;
    }
  }
  async function fetchHtmlViaSession(url) {
    try {
      const res = await fetch(url, {
        credentials: "include",
        headers: { Accept: "text/html,application/xhtml+xml" }
      });
      if (res.ok) {
        const html = await res.text();
        if (html.includes("__NEXT_DATA__")) return html;
      }
    } catch {
    }
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: "GET",
        url,
        timeout: 15e3,
        onload: (resp) => {
          if (resp.status >= 200 && resp.status < 400 && resp.responseText.includes("__NEXT_DATA__")) {
            resolve(resp.responseText);
          } else {
            reject(new Error(`HTTP ${resp.status} (possible protection anti-bot DataDome)`));
          }
        },
        onerror: () => reject(new Error("Erreur réseau lors du fetch de l'annonce")),
        ontimeout: () => reject(new Error("Timeout lors du chargement de l'annonce"))
      });
    });
  }

  // src/extractors/domFallback.js
  function extractAdFromCurrentDom(adUrl, parsedUrl) {
    const title = document.querySelector("h1")?.textContent?.trim() || document.title.split(" - ")[0].trim();
    const priceText = document.querySelector('[data-qa-id="adview_price"]')?.textContent || "";
    const priceMatch = priceText.replace(/\s/g, "").match(/(\d+)/);
    const price = priceMatch ? Number(priceMatch[1]) : null;
    const description = document.querySelector('[data-qa-id="adview_description_container"]')?.innerText?.trim() || "";
    const attrs = [];
    document.querySelectorAll('[data-qa-id^="criteria_item_"]').forEach((node) => {
      const key = node.getAttribute("data-qa-id").replace("criteria_item_", "");
      const texts = Array.from(node.querySelectorAll("p, span, div")).map((el) => el.textContent.trim()).filter(Boolean);
      const unique = [...new Set(texts)];
      if (unique.length >= 2) {
        attrs.push({ key, key_label: unique[0], value_label: unique[unique.length - 1] });
      }
    });
    const imgSet = /* @__PURE__ */ new Set();
    document.querySelectorAll('img[src*="img.leboncoin.fr"]').forEach((img) => {
      if (img.src.includes("rule=ad-")) {
        imgSet.add(img.src.replace(/rule=ad-[a-z]+/i, "rule=ad-large"));
      }
    });
    if (!title && !description && imgSet.size === 0) return null;
    return {
      list_id: Number(parsedUrl.id) || parsedUrl.id,
      url: adUrl,
      category_name: parsedUrl.categorySlug,
      subject: title,
      price: price != null ? [price] : [],
      body: description,
      attributes: attrs,
      images: { urls_large: Array.from(imgSet) },
      _source: "dom_fallback"
    };
  }

  // src/extractors/autoviza.js
  var USAGE_LABELS = [
    "Location courte-durée",
    "Démonstration",
    "Auto-école",
    "Taxi/VTC",
    "Administratif"
  ];
  var DATE_LINE_REGEX = /^(?:19|20)\d{2}\s*,\s*[a-zà-ÿ]+$/i;
  var KM_LINE_REGEX = /^(\d[\d\s\u00a0\u202f]*)\s*km$/i;
  function fetchUrlText(url) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: "GET",
        url,
        timeout: 12e3,
        onload: (resp) => {
          if (resp.status >= 200 && resp.status < 400 && resp.responseText) {
            resolve(resp.responseText);
          } else {
            reject(new Error(`Autoviza HTTP ${resp.status}`));
          }
        },
        onerror: () => reject(new Error("Erreur reseau Autoviza")),
        ontimeout: () => reject(new Error("Timeout Autoviza"))
      });
    });
  }
  function cleanLines(rootEl) {
    return (rootEl.innerText || rootEl.textContent || "").split("\n").map((l) => l.replace(/[\u00a0\u202f]/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
  }
  function parseAutovizaHtml(html, url) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const fullText = (doc.body?.textContent || "").replace(/[\u00a0\u202f]/g, " ");
    const usages = {};
    const usagesDetectes = [];
    USAGE_LABELS.forEach((label) => {
      const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`${escaped}\\s*(Non d[eé]tect[eé]|D[eé]tect[eé])`, "i");
      const m = fullText.match(re);
      if (m) {
        const val = m[1].trim();
        usages[label] = val;
        if (!/^non\s/i.test(val)) {
          usagesDetectes.push(label);
        }
      }
    });
    const evenements = [];
    const listItems = Array.from(doc.querySelectorAll("ol li"));
    listItems.forEach((li) => {
      const lines = cleanLines(li);
      if (lines.length === 0) return;
      const joined = lines.join(" | ");
      const looksLikeEvent = lines.some((l) => DATE_LINE_REGEX.test(l)) || /importation|mise en circulation|changement de titulaire|kilom[eé]trage|sans informations|contr[oô]le technique|sinistre|expertise/i.test(joined);
      if (!looksLikeEvent) return;
      let proprietaire = null;
      let date = null;
      let km = null;
      const rest = [];
      lines.forEach((line) => {
        if (proprietaire === null && /^(\d{1,2}|\?)$/.test(line)) {
          proprietaire = line === "?" ? "?" : Number(line);
          return;
        }
        if (!date && DATE_LINE_REGEX.test(line)) {
          date = line;
          return;
        }
        const kmMatch = line.match(KM_LINE_REGEX);
        if (km === null && kmMatch) {
          km = Number(kmMatch[1].replace(/\s/g, ""));
          return;
        }
        if (/^d[eé]partement$/i.test(line)) {
          return;
        }
        rest.push(line);
      });
      const evenement = rest[0] || "";
      const detail = rest.slice(1).join(" - ") || null;
      evenements.push({
        date,
        km,
        proprietaire,
        evenement,
        detail
      });
    });
    const alertes = [];
    let maxOwners = 0;
    evenements.forEach((ev) => {
      if (typeof ev.proprietaire === "number" && ev.proprietaire > maxOwners) {
        maxOwners = ev.proprietaire;
      }
      const text = `${ev.evenement} ${ev.detail || ""}`;
      if (/importation/i.test(text)) {
        alertes.push(`Vehicule importe (${ev.date || "date inconnue"})`);
      }
      if (/sans informations/i.test(text)) {
        alertes.push(ev.detail || ev.evenement);
      }
      if (/sinistre|accident|vge|vei/i.test(text)) {
        alertes.push(`Evenement sinistre/expertise detecte (${ev.date || ""})`);
      }
    });
    if (usagesDetectes.length > 0) {
      alertes.push(`Usage special detecte : ${usagesDetectes.join(", ")}`);
    }
    const kmChrono = evenements.filter((ev) => typeof ev.km === "number" && ev.km > 0).slice().reverse();
    for (let i = 1; i < kmChrono.length; i++) {
      const prev = kmChrono[i - 1];
      const curr = kmChrono[i];
      if (curr.km < prev.km - 500) {
        alertes.push(
          `Baisse de kilometrage relevee : ${prev.km} km (${prev.date || "?"}) -> ${curr.km} km (${curr.date || "?"})`
        );
      }
    }
    return {
      statut: evenements.length > 0 ? "ok" : "partiel",
      url,
      nb_proprietaires_detectes: maxOwners || null,
      usages_speciaux: usages,
      alertes: [...new Set(alertes)],
      evenements
    };
  }
  async function fetchAutovizaReport(url) {
    if (!url) return null;
    try {
      const html = await fetchUrlText(url);
      return parseAutovizaHtml(html, url);
    } catch (err) {
      console.warn("[LBC Universal Exporter] Autoviza indisponible:", err);
      return {
        statut: "indisponible",
        url,
        erreur: err.message || String(err),
        alertes: [],
        evenements: []
      };
    }
  }

  // src/extractors/normalize.js
  function normalizeAd(raw, adUrl, parsedUrl) {
    const rawAttrMap = {};
    const cleanAttributes = {};
    const usefulLinks = {};
    const priceInsights = {};
    const teaserHistory = {};
    (raw.attributes || []).forEach((a) => {
      if (!a) return;
      const key = a.key || "";
      const label = a.key_label || key;
      const val = a.value_label ?? a.value;
      if (val == null || val === "") return;
      const strVal = Array.isArray(val) ? val.join(", ") : String(val);
      if (key) rawAttrMap[key] = strVal;
      if (key === "vehicle_history_report_public_url") {
        usefulLinks["Rapport historique (Autoviza)"] = strVal;
        return;
      }
      if (key === "virtual_tour") {
        usefulLinks["Visite virtuelle / Video"] = strVal;
        return;
      }
      if (key === "old_price") {
        priceInsights.ancien_prix_eur = Number(strVal) || strVal;
        return;
      }
      if (key === "car_price_min") {
        priceInsights.estimation_min_eur = Number(strVal) || strVal;
        return;
      }
      if (key === "car_price_max") {
        priceInsights.estimation_max_eur = Number(strVal) || strVal;
        return;
      }
      if (key === "car_price_positioning") {
        priceInsights.positionnement_prix = strVal;
        return;
      }
      if (key.startsWith("vehicle_history_teaser_")) {
        const shortKey = key.replace("vehicle_history_teaser_", "");
        teaserHistory[shortKey] = strVal;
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
    const photos = [...new Set(rawImages)].map(
      (u) => u.replace(/rule=ad-(thumb|small|image)/i, "rule=ad-large")
    );
    return {
      id: String(raw.list_id || parsedUrl.id || ""),
      url: raw.url || adUrl,
      exporte_le: (/* @__PURE__ */ new Date()).toISOString(),
      source_extraction: raw._source || "next_data",
      categorie: {
        id: raw.category_id || null,
        nom: raw.category_name || parsedUrl.categorySlug || "Autres",
        slug: parsedUrl.categorySlug || null
      },
      titre: raw.subject || "",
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
        type: raw.owner?.type === "pro" ? "Professionnel" : "Particulier",
        siren: raw.owner?.siren || null
      },
      caracteristiques: cleanAttributes,
      liens_utiles: usefulLinks,
      resume_historique_lbc: Object.keys(teaserHistory).length ? teaserHistory : null,
      historique_autoviza: null,
      description: raw.body || "",
      photos: {
        nombre: photos.length,
        urls_hd: photos
      },
      attributs_bruts: rawAttrMap
    };
  }
  async function enrichWithAutoviza(ad, onStatus) {
    const autovizaUrl = ad.liens_utiles?.["Rapport historique (Autoviza)"];
    if (!autovizaUrl) return ad;
    if (onStatus) onStatus("Autoviza...");
    ad.historique_autoviza = await fetchAutovizaReport(autovizaUrl);
    return ad;
  }
  async function loadAdData(adUrl, onStatus) {
    const parsedUrl = parseAdUrl(adUrl);
    if (!parsedUrl) throw new Error("URL d'annonce non reconnue.");
    const currentParsed = parseAdUrl(location.href);
    const isCurrentAdPage = currentParsed && currentParsed.id === parsedUrl.id;
    if (isCurrentAdPage) {
      const localAd = extractAdFromNextDataDoc(document, parsedUrl.id);
      if (localAd) return enrichWithAutoviza(normalizeAd(localAd, adUrl, parsedUrl), onStatus);
    }
    try {
      const html = await fetchHtmlViaSession(adUrl);
      const doc = new DOMParser().parseFromString(html, "text/html");
      const fetchedAd = extractAdFromNextDataDoc(doc, parsedUrl.id);
      if (fetchedAd) return enrichWithAutoviza(normalizeAd(fetchedAd, adUrl, parsedUrl), onStatus);
    } catch (err) {
      if (isCurrentAdPage) {
        const domAd = extractAdFromCurrentDom(adUrl, parsedUrl);
        if (domAd) return enrichWithAutoviza(normalizeAd(domAd, adUrl, parsedUrl), onStatus);
      }
      throw err;
    }
    if (isCurrentAdPage) {
      const domAd = extractAdFromCurrentDom(adUrl, parsedUrl);
      if (domAd) return enrichWithAutoviza(normalizeAd(domAd, adUrl, parsedUrl), onStatus);
    }
    throw new Error("Impossible de lire les données (ouvre l'annonce puis réessaie).");
  }

  // src/utils/download.js
  function downloadBlobToPath(blob, relativePath) {
    const blobUrl = URL.createObjectURL(blob);
    const fallbackDownload = () => {
      const flatName = relativePath.replace(/\//g, "__");
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = flatName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 8e3);
    };
    if (typeof GM_download !== "function") {
      fallbackDownload();
      return Promise.resolve({ usedFolders: false, path: relativePath });
    }
    return new Promise((resolve) => {
      try {
        GM_download({
          url: blobUrl,
          name: relativePath,
          saveAs: false,
          onload: () => {
            setTimeout(() => URL.revokeObjectURL(blobUrl), 3e3);
            resolve({ usedFolders: true, path: relativePath });
          },
          onerror: (err) => {
            console.warn("[LBC Universal Exporter] GM_download fallback:", err);
            fallbackDownload();
            resolve({ usedFolders: false, path: relativePath });
          },
          ontimeout: () => {
            fallbackDownload();
            resolve({ usedFolders: false, path: relativePath });
          }
        });
      } catch (err) {
        console.warn("[LBC Universal Exporter] GM_download exception:", err);
        fallbackDownload();
        resolve({ usedFolders: false, path: relativePath });
      }
    });
  }

  // src/exporters/json.js
  async function exportJson(ad) {
    const { attributs_bruts, ...cleanExport } = ad;
    const blob = new Blob([JSON.stringify(cleanExport, null, 2)], {
      type: "application/json;charset=utf-8"
    });
    const relPath = buildRelativePath(ad, "json");
    return downloadBlobToPath(blob, relPath);
  }

  // src/exporters/images.js
  function fetchImageAsJpegDataUrl(url) {
    return new Promise((resolve) => {
      GM_xmlhttpRequest({
        method: "GET",
        url,
        responseType: "blob",
        timeout: 15e3,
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
              const canvas = document.createElement("canvas");
              canvas.width = width;
              canvas.height = height;
              const ctx = canvas.getContext("2d");
              ctx.fillStyle = "#ffffff";
              ctx.fillRect(0, 0, width, height);
              ctx.drawImage(img, 0, 0, width, height);
              resolve({
                dataUrl: canvas.toDataURL("image/jpeg", JPEG_QUALITY),
                width,
                height
              });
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

  // src/exporters/pdf.js
  async function exportPdf(ad, onStatus) {
    const JsPDFCtor = window.jspdf && window.jspdf.jsPDF || typeof jspdf !== "undefined" && jspdf.jsPDF;
    if (!JsPDFCtor) {
      throw new Error("Librairie jsPDF introuvable.");
    }
    const doc = new JsPDFCtor({ orientation: "portrait", unit: "mm", format: "a4" });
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
    const catHeader = sanitizeForPdf((ad.categorie?.nom || "ANNONCE").toUpperCase());
    doc.setFillColor(236, 90, 19);
    doc.rect(0, 0, pageW, 12, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text(`LEBONCOIN - ${catHeader}`, margin, 8);
    doc.setFont("helvetica", "normal");
    doc.text(`ID ${sanitizeForPdf(ad.id)}`, pageW - margin, 8, { align: "right" });
    y = 20;
    doc.setTextColor(20, 20, 20);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(15);
    const titleLines = doc.splitTextToSize(sanitizeForPdf(ad.titre || "Annonce"), contentW - 38);
    doc.text(titleLines, margin, y);
    if (ad.prix_eur != null) {
      doc.setTextColor(236, 90, 19);
      doc.setFontSize(16);
      const priceStr = `${ad.prix_eur.toLocaleString("fr-FR").replace(/\s/g, " ")} EUR`;
      doc.text(sanitizeForPdf(priceStr), pageW - margin, y, { align: "right" });
    }
    y += Math.max(titleLines.length * 6, 8) + 2;
    doc.setTextColor(80, 80, 80);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    const locParts = [
      ad.localisation.ville,
      ad.localisation.code_postal,
      ad.localisation.departement
    ].filter(Boolean);
    const metaLine = [
      locParts.length ? `Lieu : ${locParts.join(" ")}` : null,
      `Vendeur : ${ad.vendeur.type}${ad.vendeur.nom ? ` (${ad.vendeur.nom})` : ""}`,
      ad.date_publication ? `Publiee : ${ad.date_publication.slice(0, 16).replace("T", " ")}` : null
    ].filter(Boolean).join("  |  ");
    const metaLines = doc.splitTextToSize(sanitizeForPdf(metaLine), contentW);
    doc.text(metaLines, margin, y);
    y += metaLines.length * 4.5 + 1;
    const pi = ad.indicateurs_prix || {};
    const priceInsightParts = [
      pi.ancien_prix_eur ? `Ancien prix : ${pi.ancien_prix_eur} EUR` : null,
      pi.estimation_min_eur && pi.estimation_max_eur ? `Estimation LBC : ${pi.estimation_min_eur} - ${pi.estimation_max_eur} EUR` : null,
      pi.positionnement_prix ? `Positionnement : ${pi.positionnement_prix}` : null
    ].filter(Boolean);
    if (priceInsightParts.length > 0) {
      doc.setTextColor(180, 83, 9);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.text(sanitizeForPdf(priceInsightParts.join("  |  ")), margin, y);
      y += 4.5;
    }
    doc.setTextColor(37, 99, 235);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.text(sanitizeForPdf(ad.url), margin, y);
    y += 6;
    const allSpecs = Object.entries(ad.caracteristiques || {});
    const shortSpecs = allSpecs.filter(([, v]) => String(v).length <= 32);
    const longSpecs = allSpecs.filter(([, v]) => String(v).length > 32);
    if (allSpecs.length > 0) {
      doc.setTextColor(20, 20, 20);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11.5);
      doc.text("Caracteristiques", margin, y);
      y += 4;
      const colW = (contentW - 4) / 2;
      doc.setFontSize(9);
      for (let i = 0; i < shortSpecs.length; i += 2) {
        const left = shortSpecs[i];
        const right = shortSpecs[i + 1];
        const rowH = 6.5;
        ensureSpace(rowH + 2);
        if (i / 2 % 2 === 0) {
          doc.setFillColor(246, 246, 248);
          doc.rect(margin, y, contentW, rowH, "F");
        }
        const drawCell = (entry, xStart) => {
          if (!entry) return;
          const [k, v] = entry;
          doc.setFont("helvetica", "bold");
          doc.setTextColor(70, 70, 70);
          doc.text(sanitizeForPdf(`${k} :`).slice(0, 30), xStart + 2, y + 4.5);
          doc.setFont("helvetica", "normal");
          doc.setTextColor(20, 20, 20);
          doc.text(sanitizeForPdf(String(v)).slice(0, 34), xStart + colW - 2, y + 4.5, {
            align: "right"
          });
        };
        drawCell(left, margin);
        drawCell(right, margin + colW + 4);
        y += rowH;
      }
      if (longSpecs.length > 0) {
        y += 3;
        longSpecs.forEach(([k, v]) => {
          const text = sanitizeForPdf(`${k} : ${v}`);
          const lines = doc.splitTextToSize(text, contentW - 4);
          ensureSpace(lines.length * 4.5 + 3);
          doc.setFont("helvetica", "normal");
          doc.setFontSize(8.8);
          doc.setTextColor(40, 40, 40);
          doc.text(lines, margin + 2, y);
          y += lines.length * 4.3 + 2;
        });
      }
      y += 4;
    }
    const av = ad.historique_autoviza;
    if (av) {
      ensureSpace(18);
      doc.setTextColor(20, 20, 20);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11.5);
      const ownerCount = av.nb_proprietaires_detectes || ad.resume_historique_lbc?.owners;
      const avTitle = ownerCount ? `Historique Autoviza (${ownerCount} proprietaire(s) detecte(s))` : "Historique Autoviza";
      doc.text(sanitizeForPdf(avTitle), margin, y);
      y += 5;
      if (av.statut === "indisponible") {
        doc.setFont("helvetica", "italic");
        doc.setFontSize(8.8);
        doc.setTextColor(120, 120, 120);
        doc.text(sanitizeForPdf(`Rapport non recupere automatiquement (${av.erreur || "voir lien"}).`), margin, y);
        y += 5;
      } else {
        if (av.alertes && av.alertes.length > 0) {
          const alertLines = av.alertes.flatMap(
            (a) => doc.splitTextToSize(sanitizeForPdf(`! ${a}`), contentW - 6)
          );
          const boxH = alertLines.length * 4.2 + 4;
          ensureSpace(boxH + 3);
          doc.setFillColor(254, 242, 242);
          doc.setDrawColor(220, 38, 38);
          doc.rect(margin, y, contentW, boxH, "FD");
          doc.setFont("helvetica", "bold");
          doc.setFontSize(8.8);
          doc.setTextColor(185, 28, 28);
          doc.text(alertLines, margin + 3, y + 4.5);
          y += boxH + 3;
        }
        if (av.evenements && av.evenements.length > 0) {
          doc.setFontSize(8.5);
          av.evenements.forEach((ev, idx) => {
            const parts = [
              ev.date || "Date ?",
              ev.km != null ? `${ev.km.toLocaleString("fr-FR").replace(/\s/g, " ")} km` : null,
              ev.proprietaire != null ? `Prop. #${ev.proprietaire}` : null,
              ev.evenement,
              ev.detail
            ].filter(Boolean);
            const lineText = sanitizeForPdf(parts.join("  |  "));
            const wrapped = doc.splitTextToSize(lineText, contentW - 4);
            const rowH = wrapped.length * 4 + 2;
            ensureSpace(rowH + 1);
            if (idx % 2 === 0) {
              doc.setFillColor(248, 250, 252);
              doc.rect(margin, y, contentW, rowH, "F");
            }
            doc.setFont("helvetica", "normal");
            doc.setTextColor(35, 35, 35);
            doc.text(wrapped, margin + 2, y + 3.6);
            y += rowH;
          });
          y += 3;
        }
      }
    }
    const linkEntries = Object.entries(ad.liens_utiles || {});
    if (linkEntries.length > 0) {
      ensureSpace(12);
      doc.setTextColor(20, 20, 20);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10.5);
      doc.text("Liens utiles", margin, y);
      y += 4.5;
      linkEntries.forEach(([k, url]) => {
        const lines = doc.splitTextToSize(sanitizeForPdf(`${k} : ${url}`), contentW);
        ensureSpace(lines.length * 4.2 + 2);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.5);
        doc.setTextColor(37, 99, 235);
        doc.text(lines, margin, y);
        y += lines.length * 4.2 + 1.5;
      });
      y += 3;
    }
    ensureSpace(16);
    doc.setTextColor(20, 20, 20);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11.5);
    doc.text("Description du vendeur", margin, y);
    y += 5.5;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(35, 35, 35);
    const descLines = doc.splitTextToSize(
      sanitizeForPdf(ad.description || "Aucune description."),
      contentW
    );
    const lineH = 4.6;
    for (const line of descLines) {
      ensureSpace(lineH);
      doc.text(line, margin, y);
      y += lineH;
    }
    const photoUrls = ad.photos?.urls_hd || [];
    if (photoUrls.length > 0) {
      if (onStatus) onStatus(`Photos 0/${photoUrls.length}...`);
      const images = await downloadAllPhotos(photoUrls, (done, total) => {
        if (onStatus) onStatus(`Photos ${done}/${total}...`);
      });
      const slotH = (pageH - margin * 2 - 14) / 2;
      const maxImgW = contentW;
      const maxImgH = slotH - 6;
      images.forEach((img, index) => {
        const slotIndex = index % 2;
        if (slotIndex === 0) doc.addPage();
        const slotTop = margin + slotIndex * (slotH + 10);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9);
        doc.setTextColor(100, 100, 100);
        doc.text(`Photo ${index + 1} / ${images.length}`, margin, slotTop + 3);
        const scale = Math.min(maxImgW / img.width, maxImgH / img.height);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        const xCentered = margin + (maxImgW - drawW) / 2;
        doc.addImage(img.dataUrl, "JPEG", xCentered, slotTop + 5, drawW, drawH, void 0, "FAST");
      });
    }
    const pdfBlob = doc.output("blob");
    const relPath = buildRelativePath(ad, "pdf");
    return downloadBlobToPath(pdfBlob, relPath);
  }

  // src/ui/toast.js
  function showToast(message, isError = false, duration = 4500) {
    const existing = document.querySelector(".lbc-ai-toast");
    if (existing) existing.remove();
    const el = document.createElement("div");
    el.className = `lbc-ai-toast ${isError ? "lbc-ai-toast--error" : ""}`;
    el.textContent = message;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), duration);
  }

  // src/ui/actionBar.js
  function createActionBar(adUrl, isFullPage = false) {
    const bar = document.createElement("div");
    bar.className = `lbc-ai-bar ${isFullPage ? "lbc-ai-bar--fullpage" : ""}`;
    bar.dataset.lbcAiBar = "1";
    const stopNav = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };
    bar.addEventListener("click", stopNav);
    bar.addEventListener("mousedown", (e) => e.stopPropagation());
    const label = document.createElement("span");
    label.className = "lbc-ai-label";
    label.textContent = "Export IA :";
    bar.appendChild(label);
    const makeBtn = (text, secondary, mode) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `lbc-ai-btn ${secondary ? "lbc-ai-btn--secondary" : ""}`;
      btn.textContent = text;
      btn.addEventListener("click", async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (btn.disabled) return;
        const allBtns = bar.querySelectorAll("button");
        allBtns.forEach((b) => b.disabled = true);
        const originalText = btn.textContent;
        try {
          btn.textContent = "Chargement...";
          const adData = await loadAdData(adUrl, (status) => {
            btn.textContent = status;
          });
          let lastResult = null;
          if (mode === "json" || mode === "both") {
            lastResult = await exportJson(adData);
          }
          if (mode === "pdf" || mode === "both") {
            lastResult = await exportPdf(adData, (status) => {
              btn.textContent = status;
            });
          }
          if (lastResult) {
            const folderHint = lastResult.usedFolders ? `Enregistre dans Telechargements/${lastResult.path}` : 'Telecharge a plat (active "API du navigateur" dans Tampermonkey > Parametres > Telechargements).';
            showToast(folderHint, false, 4500);
          }
          btn.textContent = "OK !";
          setTimeout(() => {
            btn.textContent = originalText;
          }, 2e3);
        } catch (err) {
          console.error("[LBC Universal Exporter]", err);
          showToast(
            `Echec export : ${err.message || err}. Astuce : ouvre l'annonce puis clique sur le bouton en haut.`,
            true,
            5500
          );
          btn.textContent = "Erreur";
          setTimeout(() => {
            btn.textContent = originalText;
          }, 2500);
        } finally {
          allBtns.forEach((b) => b.disabled = false);
        }
      });
      return btn;
    };
    bar.appendChild(makeBtn("PDF (Texte + Photos)", false, "pdf"));
    bar.appendChild(makeBtn("JSON", true, "json"));
    if (isFullPage) {
      bar.appendChild(makeBtn("PDF + JSON", true, "both"));
    }
    return bar;
  }

  // src/main.js
  GM_addStyle(styles_default);
  function injectListCardButtons() {
    const currentParsed = parseAdUrl(location.href);
    const currentPageAdId = currentParsed ? currentParsed.id : null;
    const links = document.querySelectorAll('a[href*="/ad/"], a[href$=".htm"]');
    links.forEach((link) => {
      if (link.closest("header, nav, footer")) return;
      const parsed = parseAdUrl(link.href);
      if (!parsed || parsed.id === currentPageAdId) return;
      const card = link.closest('article, [data-qa-id="aditem_container"], [data-test-id="ad"]') || link;
      if (card.dataset.lbcAiInjected === parsed.id) return;
      if (card.querySelector('[data-lbc-ai-bar="1"]')) return;
      if (card.offsetHeight < 80) return;
      card.dataset.lbcAiInjected = parsed.id;
      const bar = createActionBar(link.href, false);
      if (card.tagName === "A" && card.parentElement && card.parentElement.children.length === 1 && !card.parentElement.querySelector('[data-lbc-ai-bar="1"]')) {
        card.parentElement.appendChild(bar);
      } else {
        card.appendChild(bar);
      }
    });
  }
  function injectFullAdButton() {
    const parsed = parseAdUrl(location.href);
    const existing = document.getElementById("lbc-ai-fullpage-bar");
    if (!parsed) {
      if (existing) existing.remove();
      return;
    }
    if (existing && existing.dataset.adId === parsed.id) return;
    if (existing) existing.remove();
    const bar = createActionBar(location.href, true);
    bar.id = "lbc-ai-fullpage-bar";
    bar.dataset.adId = parsed.id;
    const h1 = document.querySelector("h1");
    if (h1 && h1.parentElement) {
      h1.insertAdjacentElement("afterend", bar);
    } else {
      bar.classList.add("lbc-ai-bar--floating");
      document.body.appendChild(bar);
    }
  }
  var debounceTimer = null;
  function scanPage() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      injectFullAdButton();
      injectListCardButtons();
    }, 250);
  }
  var observer = new MutationObserver(scanPage);
  observer.observe(document.body, { childList: true, subtree: true });
  var lastUrl = location.href;
  setInterval(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      scanPage();
    }
  }, 500);
  scanPage();
})();
