// ==UserScript==
// @name         LBC Universal Exporter (PDF + JSON par catégorie)
// @namespace    https://www.leboncoin.fr/
// @version      2.1.0
// @description  Exporte les annonces Leboncoin et Vinted en PDF (fiche + historique + description + photos HD) et/ou JSON, rangés par site, catégorie et date.
// @updateURL    https://raw.githubusercontent.com/R-Stiti/LBC-scraper/main/dist/lbc-universal-exporter.user.js
// @downloadURL  https://raw.githubusercontent.com/R-Stiti/LBC-scraper/main/dist/lbc-universal-exporter.user.js
// @match        https://www.leboncoin.fr/*
// @match        https://www.vinted.fr/*
// @require      https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js
// @grant        GM_xmlhttpRequest
// @grant        GM_addStyle
// @grant        GM_download
// @connect      www.leboncoin.fr
// @connect      img.leboncoin.fr
// @connect      autoviza.fr
// @connect      www.vinted.fr
// @connect      vinted.net
// @connect      images1.vinted.net
// @connect      images.vinted.net
// @run-at       document-idle
// ==/UserScript==

(() => {
  // src/ui/styles.css
  var styles_default = ':root {\n  --ads-primary: #ec5a13;\n  --ads-primary-hover: #c94709;\n  --ads-bg: #fff7f3;\n  --ads-border: #f5c6ae;\n  --ads-label: #c2410c;\n  --ads-secondary-hover: #ffede4;\n}\n\n.lbc-ai-bar {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: 6px;\n  padding: 6px 10px;\n  margin-top: 6px;\n  background: var(--ads-bg);\n  border: 1px solid var(--ads-border);\n  border-radius: 8px;\n  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;\n  font-size: 12px;\n  z-index: 30;\n  position: relative;\n  box-sizing: border-box;\n}\n.lbc-ai-bar--fullpage {\n  padding: 10px 14px;\n  margin: 12px 0;\n  gap: 8px;\n  font-size: 13px;\n}\n.lbc-ai-bar--floating {\n  position: fixed;\n  bottom: 18px;\n  right: 18px;\n  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);\n  z-index: 99999;\n}\n.lbc-ai-label {\n  font-weight: 700;\n  color: var(--ads-label);\n  margin-right: 4px;\n  user-select: none;\n}\n.lbc-ai-btn {\n  appearance: none;\n  border: 1px solid var(--ads-primary);\n  background: var(--ads-primary);\n  color: #ffffff;\n  border-radius: 6px;\n  padding: 4px 10px;\n  font-size: inherit;\n  font-weight: 600;\n  cursor: pointer;\n  transition: background 0.15s ease, opacity 0.15s ease;\n  line-height: 1.3;\n}\n.lbc-ai-btn:hover:not(:disabled) {\n  background: var(--ads-primary-hover);\n}\n.lbc-ai-btn--secondary {\n  background: #ffffff;\n  color: var(--ads-primary);\n}\n.lbc-ai-btn--secondary:hover:not(:disabled) {\n  background: var(--ads-secondary-hover);\n}\n.lbc-ai-btn:disabled {\n  opacity: 0.65;\n  cursor: wait;\n}\n.lbc-ai-toast {\n  position: fixed;\n  bottom: 20px;\n  left: 50%;\n  transform: translateX(-50%);\n  background: #1f2937;\n  color: #ffffff;\n  padding: 10px 16px;\n  border-radius: 8px;\n  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;\n  font-size: 13px;\n  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);\n  z-index: 100000;\n  max-width: 90vw;\n  word-break: break-word;\n}\n.lbc-ai-toast--error {\n  background: #b91c1c;\n}';

  // src/config.js
  var ROOT_FOLDER = "Ads_Exporter";
  var AD_URL_REGEX = /\/ad\/([a-z0-9_-]+)\/(\d+)(?:[/?#]|$)/i;
  var LEGACY_AD_REGEX = /\/([a-z0-9_-]+)\/(\d+)\.htm(?:[/?#]|$)/i;
  var VINTED_ITEM_REGEX = /\/items\/(\d+)(?:-[^/?#]*)?(?:[/?#]|$)/i;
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
  function parseVintedUrl(url) {
    if (!url) return null;
    const m = url.match(VINTED_ITEM_REGEX);
    if (!m) return null;
    return { id: m[1] };
  }
  function sanitizePathSegment(str, maxLen = 65) {
    return String(str || "divers").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, maxLen) || "divers";
  }
  function sanitizeForPdf(text) {
    return String(text ?? "").replace(/\u20AC/g, "EUR").replace(/\u0153/g, "oe").replace(/\u0152/g, "OE").replace(/[\u2019\u2018]/g, "'").replace(/[\u201C\u201D\u00AB\u00BB]/g, '"').replace(/[\u2013\u2014]/g, "-").replace(/[\u00a0\u202f\u2009]/g, " ").replace(/\u2022/g, "-").replace(/\u2026/g, "...").replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "").replace(/[ \t]+\n/g, "\n").trim();
  }
  function formatEur(val) {
    const num = Number(val);
    if (Number.isNaN(num)) return String(val);
    const formatted = Number.isInteger(num) ? num.toLocaleString("fr-FR") : num.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return `${formatted.replace(/\s/g, " ")} EUR`;
  }
  function getLocalDateFolder() {
    const now = /* @__PURE__ */ new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }
  function buildRelativePath(ad, ext) {
    const siteFolder = sanitizePathSegment(ad.plateforme?.dossier || "Leboncoin", 25);
    const prefix = sanitizePathSegment(ad.plateforme?.prefixe || "LBC", 12);
    const categoryFolder = sanitizePathSegment(
      ad.categorie?.nom || ad.categorie?.slug || "Autres",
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
        (ad.titre || "article").split(/\s+/).slice(0, 5).join("_"),
        ad.prix_eur != null ? `${Math.round(ad.prix_eur)}eur` : null,
        ad.id
      ];
    } else {
      nameParts = [
        prefix,
        (ad.titre || "annonce").split(/\s+/).slice(0, 6).join("_"),
        ad.prix_eur != null ? `${Math.round(ad.prix_eur)}eur` : null,
        ad.id
      ];
    }
    const baseName = sanitizePathSegment(nameParts.filter(Boolean).join("_"), 75);
    return `${ROOT_FOLDER}/${siteFolder}/${categoryFolder}/${dateFolder}/${baseName}.${ext}`;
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
      plateforme: {
        nom: "LEBONCOIN",
        dossier: "Leboncoin",
        prefixe: "LBC",
        couleur_rgb: [236, 90, 19]
      },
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

  // src/adapters/leboncoin.js
  var leboncoinAdapter = {
    id: "leboncoin",
    matchHost: (host) => /(^|\.)leboncoin\.fr$/i.test(host),
    theme: {
      primary: "#ec5a13",
      primaryHover: "#c94709",
      bg: "#fff7f3",
      border: "#f5c6ae",
      label: "#c2410c",
      secondaryHover: "#ffede4"
    },
    parseUrl: parseAdUrl,
    loadAdData,
    findListCards(currentPageAdId) {
      const results = [];
      const links = document.querySelectorAll('a[href*="/ad/"], a[href$=".htm"]');
      links.forEach((link) => {
        if (link.closest("header, nav, footer")) return;
        const parsed = parseAdUrl(link.href);
        if (!parsed || parsed.id === currentPageAdId) return;
        const card = link.closest('article, [data-qa-id="aditem_container"], [data-test-id="ad"]') || link;
        if (card.offsetHeight < 80) return;
        let mountTarget = card;
        if (card.tagName === "A" && card.parentElement && card.parentElement.children.length === 1) {
          mountTarget = card.parentElement;
        }
        results.push({ id: parsed.id, url: link.href, container: card, mountTarget });
      });
      return results;
    },
    findFullPageMount() {
      const h1 = document.querySelector("h1");
      if (h1 && h1.parentElement) {
        return { anchor: h1, position: "afterend" };
      }
      return null;
    }
  };

  // src/adapters/vinted.js
  var SHOW_ORIGINAL_RE = /(?:voir|afficher)\s+(?:le\s+texte\s+|l['’])?original|texte\s+original|(?:see|show|view)\s+original/i;
  var SHOW_TRANSLATION_RE = /^(?:traduire|translate)(?:\b|$)|voir\s+la\s+traduction|afficher\s+la\s+traduction|(?:see|show|view)\s+translation/i;
  var EXPAND_DESC_RE = /^(?:plus|voir plus|lire la suite|afficher plus|more|read more|\.{3}\s*plus)$/i;
  var IGNORED_SPEC_KEYS_RE = /^(?:acheter|message|envoyer un message|faire une offre|favoris|partager|signaler|protection acheteurs|frais de port|en savoir plus|paiement|livraison|suivre|contacter|voir le profil)$/i;
  var IGNORED_SPEC_VALS_RE = /^(?:acheter|message|faire une offre|suivre|voir plus|plus|moins)$/i;
  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }
  function cleanVintedUrl(url) {
    try {
      const u = new URL(url);
      return `${u.origin}${u.pathname}`;
    } catch {
      return String(url || "").split("?")[0];
    }
  }
  function normalizeCmp(str) {
    return String(str || "").replace(/\s+/g, " ").trim().toLowerCase();
  }
  function hasDistinctPair(a, b) {
    const na = normalizeCmp(a);
    const nb = normalizeCmp(b);
    return Boolean(na && nb && na !== nb);
  }
  function parseMoney(val) {
    if (val == null) return null;
    if (typeof val === "number") return Number.isFinite(val) ? val : null;
    if (typeof val === "object") {
      return parseMoney(val.amount ?? val.numeric ?? val.value);
    }
    const cleaned = String(val).replace(/\s/g, "").replace(",", ".");
    const m = cleaned.match(/(\d+(?:\.\d+)?)/);
    return m ? Number(m[1]) : null;
  }
  function formatDateIso(ts) {
    if (!ts) return null;
    if (typeof ts === "number") {
      const ms = ts < 1e12 ? ts * 1e3 : ts;
      const d2 = new Date(ms);
      return Number.isNaN(d2.getTime()) ? null : d2.toISOString();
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
    if (!el) return "";
    const clone = el.cloneNode(true);
    clone.querySelectorAll('button, [role="button"], script, style, svg').forEach((n) => n.remove());
    clone.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
    clone.querySelectorAll("p, div, li").forEach((blk) => blk.append("\n"));
    return (clone.textContent || "").replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/\n\s*(?:plus|moins|voir plus|voir moins|read more|show less)\s*$/i, "").trim();
  }
  function getDescEl(doc) {
    return doc.querySelector('[itemprop="description"]') || doc.querySelector('[data-testid="item-description"]');
  }
  function readTitle(doc) {
    return doc.querySelector('[data-testid="item-page-summary-plugin"] h1')?.textContent?.trim() || doc.querySelector("h1")?.textContent?.trim() || "";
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
      const txt = (el.textContent || "").replace(/\s+/g, " ").trim();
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
    const aside = descEl?.closest("aside, section");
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
        if (el.tagName === "A") {
          const href = el.getAttribute("href") || "";
          if (href && href !== "#" && !href.startsWith("javascript:")) continue;
        }
        const label = [el.textContent, el.getAttribute("aria-label")].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
        if (!label || label.length > 80) continue;
        if (SHOW_ORIGINAL_RE.test(label)) {
          return { el, mode: "viewing_translated", scope };
        }
        if (SHOW_TRANSLATION_RE.test(label)) {
          return { el, mode: "viewing_original", scope };
        }
      }
    }
    return null;
  }
  function detectSourceLanguage(scopes, descEl) {
    const langAttr = descEl?.getAttribute("lang") || descEl?.closest("[lang]")?.getAttribute("lang");
    if (langAttr && !/^fr(-|$)/i.test(langAttr) && langAttr !== document.documentElement.lang) {
      return langAttr;
    }
    for (const scope of scopes) {
      const nodes = scope.querySelectorAll("span, p, div, small");
      for (const n of nodes) {
        if (n.children.length > 2) continue;
        const t = (n.textContent || "").replace(/\s+/g, " ").trim();
        if (!t || t.length > 120) continue;
        const m = t.match(/traduit(?:e)?\s+(?:de\s+l['’]|du\s+|de\s+|depuis\s+(?:l['’]|le\s+|la\s+)?)(.+?)(?:\s+par\s+|\s*[·|•]|$)/i) || t.match(/langue\s+d['’]origine\s*:\s*([^\n·|•]+)/i) || t.match(/translated\s+from\s+([^\n·|•]+?)(?:\s+by\s+|\s*[·|•]|$)/i);
        if (m && m[1]) return m[1].trim();
      }
    }
    return null;
  }
  async function waitForPairChange(before, timeoutMs = 3e3) {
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
      onStatus(toggle.mode === "viewing_translated" ? "Texte original..." : "Traduction...");
    }
    toggle.el.click();
    const { changed, pair: after } = await waitForPairChange(before, 3e3);
    if (!sourceLang) {
      const newDescEl = getDescEl(document);
      sourceLang = detectSourceLanguage(getToggleScopes(newDescEl), newDescEl);
    }
    try {
      const restoreToggle = findTranslationToggle(getDescEl(document));
      if (restoreToggle && restoreToggle.mode !== toggle.mode) {
        restoreToggle.el.click();
      }
    } catch {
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
    const original = toggle.mode === "viewing_translated" ? after : before;
    const translated = toggle.mode === "viewing_translated" ? before : after;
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
      Accept: "application/json, text/plain, */*",
      "X-Requested-With": "XMLHttpRequest"
    };
    const csrf = document.querySelector('meta[name="csrf-token"]')?.getAttribute("content");
    if (csrf) headers["X-CSRF-Token"] = csrf;
    return headers;
  }
  async function fetchVintedApiItem(itemId) {
    const apiUrl = `https://www.vinted.fr/api/v2/items/${itemId}`;
    const headers = getApiHeaders();
    try {
      const res = await fetch(apiUrl, { credentials: "include", headers });
      if (res.ok) {
        const json = await res.json();
        if (json?.item) return json.item;
      }
    } catch {
    }
    return new Promise((resolve) => {
      GM_xmlhttpRequest({
        method: "GET",
        url: apiUrl,
        timeout: 12e3,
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
        credentials: "include",
        headers: { Accept: "text/html,application/xhtml+xml" }
      });
      if (res.ok) return await res.text();
    } catch {
    }
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: "GET",
        url,
        timeout: 15e3,
        onload: (resp) => {
          if (resp.status >= 200 && resp.status < 400 && resp.responseText) {
            resolve(resp.responseText);
          } else {
            reject(new Error(`Vinted HTTP ${resp.status}`));
          }
        },
        onerror: () => reject(new Error("Erreur reseau Vinted")),
        ontimeout: () => reject(new Error("Timeout Vinted"))
      });
    });
  }
  function normalizeVintedFromApi(item, adUrl) {
    const cleanUrl = cleanVintedUrl(item.url || adUrl);
    const price = parseMoney(item.price ?? item.price_numeric);
    const totalPrice = parseMoney(item.total_item_price);
    const serviceFee = parseMoney(item.service_fee);
    const brand = typeof item.brand === "object" ? item.brand?.title : item.brand_title || item.brand;
    const size = typeof item.size === "object" ? item.size?.title : item.size_title || item.size;
    const colors = [item.color1, item.color2].filter(Boolean).join(", ") || null;
    const specs = {};
    if (brand) specs["Marque"] = brand;
    if (size) specs["Taille"] = size;
    if (item.status) specs["Etat"] = item.status;
    if (colors) specs["Couleur"] = colors;
    if (item.package_size_id || item.package_size) {
      specs["Format colis"] = typeof item.package_size === "object" ? item.package_size?.title : String(item.package_size);
    }
    if (item.material || item.composition) {
      specs["Matiere"] = item.material || item.composition;
    }
    if (item.view_count != null) specs["Vues"] = String(item.view_count);
    if (item.favourite_count != null) specs["Favoris"] = String(item.favourite_count);
    if (item.is_reserved) specs["Statut"] = "Reserve";
    if (item.is_closed) specs["Statut"] = "Vendu / Cloture";
    if (Array.isArray(item.item_attributes)) {
      item.item_attributes.forEach((attr) => {
        const k = attr?.title || attr?.code;
        const v = Array.isArray(attr?.values) ? attr.values.map((x) => x.title || x).join(", ") : attr?.value;
        if (k && v && !specs[k]) specs[k] = String(v);
      });
    }
    const photos = [
      ...new Set(
        (item.photos || []).map((p) => normalizeVintedPhotoUrl(p?.full_size_url || p?.high_resolution?.url || p?.url)).filter(Boolean)
      )
    ];
    const user = item.user || {};
    let sellerNote = null;
    if (typeof user.feedback_reputation === "number") {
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
    const categoryName = item.catalog_title || item.catalog?.title || item.category || (brand ? `Articles_${brand}` : "Articles");
    const rawTitle = item.title || "";
    const rawDesc = item.description || "";
    const origTitle = item.original_title || item.title_original || rawTitle || null;
    const origDesc = item.original_description || item.description_original || rawDesc || null;
    const transTitle = item.translated_title || item.title_translated || (item.original_title ? rawTitle : null);
    const transDesc = item.translated_description || item.description_translated || (item.original_description ? rawDesc : null);
    const apiHasBoth = hasDistinctPair(origDesc, transDesc);
    return {
      plateforme: {
        nom: "VINTED",
        dossier: "Vinted",
        prefixe: "VINTED",
        couleur_rgb: [0, 119, 130]
      },
      id: String(item.id),
      url: cleanUrl,
      exporte_le: (/* @__PURE__ */ new Date()).toISOString(),
      source_extraction: "vinted_api_v2",
      categorie: {
        id: item.catalog_id || null,
        nom: categoryName,
        slug: null
      },
      titre: transTitle || origTitle || "Article Vinted",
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
        type: user.business ? "Professionnel" : "Particulier",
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
        source_traduction: apiHasBoth ? "api" : "api_unique"
      },
      description: transDesc || origDesc || "",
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
          if (entry?.["@type"] === "Product") ldProduct = entry;
        });
      } catch {
      }
    });
    const title = readTitle(doc) || ldProduct?.name || doc.title.split("|")[0].trim();
    const priceEl = doc.querySelector('[data-testid="item-price"]');
    const price = parseMoney(priceEl?.textContent) ?? parseMoney(ldProduct?.offers?.price);
    const totalPriceEl = doc.querySelector('[data-testid="item-total-price"], [aria-label*="Protection acheteurs"]');
    const totalPrice = parseMoney(totalPriceEl?.textContent);
    const descEl = getDescEl(doc);
    const description = readCleanText(descEl) || String(ldProduct?.description || "").trim();
    const specs = {};
    if (ldProduct?.brand?.name) specs["Marque"] = ldProduct.brand.name;
    if (ldProduct?.color) specs["Couleur"] = ldProduct.color;
    doc.querySelectorAll('.details-list__item, [data-testid^="item-attributes-"]').forEach((row) => {
      if (row.querySelector('a[href*="/messages"], [data-testid*="buy"], [data-testid*="offer"], [data-testid*="message"]')) {
        return;
      }
      const texts = Array.from(row.querySelectorAll(".details-list__item-title, .details-list__item-value, span, p, a")).filter((el) => !el.closest('button, [role="button"]')).map((el) => el.textContent.trim()).filter(Boolean);
      const unique = [...new Set(texts)];
      if (unique.length >= 2) {
        const k = unique[0].replace(/:$/, "").trim();
        const v = unique[unique.length - 1].trim();
        if (k && v && k !== v && k.length < 40 && v.length < 80 && !IGNORED_SPEC_KEYS_RE.test(k) && !IGNORED_SPEC_VALS_RE.test(v) && !specs[k]) {
          specs[k] = v;
        }
      }
    });
    const breadcrumbs = Array.from(doc.querySelectorAll('nav[aria-label*="breadcrumb"] a, ul.breadcrumbs a, [data-testid="breadcrumbs"] a')).map((a) => a.textContent.trim()).filter((t) => t && !/^accueil$/i.test(t));
    const categoryName = breadcrumbs.slice(-2).join("_") || specs["Marque"] || "Articles";
    const sellerName = doc.querySelector('[data-testid="item-owner-username"]')?.textContent?.trim() || doc.querySelector('a[href^="/member/"] h4, a[href^="/member/"] span')?.textContent?.trim() || null;
    const photoSet = /* @__PURE__ */ new Set();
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
        nom: "VINTED",
        dossier: "Vinted",
        prefixe: "VINTED",
        couleur_rgb: [0, 119, 130]
      },
      id: String(itemId),
      url: cleanUrl,
      exporte_le: (/* @__PURE__ */ new Date()).toISOString(),
      source_extraction: "vinted_dom_fallback",
      categorie: {
        id: null,
        nom: categoryName,
        slug: null
      },
      titre: title || "Article Vinted",
      prix_eur: price,
      indicateurs_prix: priceInsights,
      date_publication: null,
      derniere_maj: null,
      localisation: {
        ville: specs["Emplacement"] || null,
        code_postal: null,
        departement: null,
        region: null
      },
      vendeur: {
        nom: sellerName,
        type: "Particulier",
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
        source_traduction: "dom_unique"
      },
      description,
      photos: {
        nombre: photoSet.size,
        urls_hd: Array.from(photoSet)
      }
    };
  }
  var vintedAdapter = {
    id: "vinted",
    matchHost: (host) => /(^|\.)vinted\.fr$/i.test(host),
    theme: {
      primary: "#007782",
      primaryHover: "#005f68",
      bg: "#f0f9fa",
      border: "#b3dfe3",
      label: "#005f68",
      secondaryHover: "#dff2f4"
    },
    parseUrl: parseVintedUrl,
    async loadAdData(adUrl, onStatus) {
      const cleanUrl = cleanVintedUrl(adUrl);
      const parsed = parseVintedUrl(cleanUrl);
      if (!parsed) throw new Error("URL Vinted non reconnue.");
      const currentParsed = parseVintedUrl(location.href);
      const isCurrentItemPage = currentParsed && currentParsed.id === parsed.id;
      let ad = null;
      if (onStatus) onStatus("API Vinted...");
      const apiItem = await fetchVintedApiItem(parsed.id);
      if (apiItem) {
        ad = normalizeVintedFromApi(apiItem, cleanUrl);
      }
      if (!ad && isCurrentItemPage) {
        ad = extractVintedFromDoc(document, cleanUrl, parsed.id);
      }
      if (!ad) {
        const html = await fetchVintedHtml(cleanUrl);
        const doc = new DOMParser().parseFromString(html, "text/html");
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
            source_traduction: "dom_toggle"
          };
          ad.titre = ad.textes.titre_traduit || ad.textes.titre_original || ad.titre;
          ad.description = ad.textes.description_traduite || ad.textes.description_originale || ad.description;
        } else if (hasDistinctPair(ad.description, live.before?.desc)) {
          const viewingTrad = live.mode === "viewing_translated";
          ad.textes = {
            langue_source: sourceLang,
            est_traduit: true,
            titre_original: viewingTrad ? ad.titre : live.before.title,
            titre_traduit: viewingTrad ? live.before.title : ad.titre,
            description_originale: viewingTrad ? ad.description : live.before.desc,
            description_traduite: viewingTrad ? live.before.desc : ad.description,
            source_traduction: "api_plus_dom"
          };
          ad.titre = ad.textes.titre_traduit || ad.titre;
          ad.description = ad.textes.description_traduite || ad.description;
        } else if (live.hasToggle) {
          const viewingTrad = live.mode === "viewing_translated";
          const keptDesc = live.before?.desc || ad.description || null;
          const keptTitle = live.before?.title || ad.titre || null;
          ad.textes = {
            langue_source: sourceLang,
            est_traduit: viewingTrad,
            titre_original: viewingTrad ? null : keptTitle,
            titre_traduit: viewingTrad ? keptTitle : null,
            description_originale: viewingTrad ? null : keptDesc,
            description_traduite: viewingTrad ? keptDesc : null,
            source_traduction: "toggle_sans_changement"
          };
        } else if (sourceLang) {
          ad.textes.langue_source = sourceLang;
          ad.textes.est_traduit = true;
        }
      } else if (!isCurrentItemPage && !alreadyBilingual && ad.textes) {
        ad.textes.source_traduction = "hors_fiche";
      }
      return ad;
    },
    findListCards(currentPageAdId) {
      const results = [];
      const seenIds = /* @__PURE__ */ new Set();
      const links = document.querySelectorAll('a[href*="/items/"]');
      links.forEach((link) => {
        if (link.closest("header, nav, footer")) return;
        const parsed = parseVintedUrl(link.href);
        if (!parsed || parsed.id === currentPageAdId || seenIds.has(parsed.id)) return;
        const card = link.closest('[data-testid="grid-item"], .feed-grid__item, .new-item-box__container, article') || link.parentElement;
        if (!card || card.offsetHeight < 80) return;
        seenIds.add(parsed.id);
        results.push({ id: parsed.id, url: cleanVintedUrl(link.href), container: card, mountTarget: card });
      });
      return results;
    },
    findFullPageMount() {
      const summary = document.querySelector('[data-testid="item-page-summary-plugin"]');
      if (summary) return { anchor: summary, position: "afterend" };
      const h1 = document.querySelector("h1");
      if (h1 && h1.parentElement) return { anchor: h1, position: "afterend" };
      return null;
    }
  };

  // src/adapters/index.js
  var ADAPTERS = [leboncoinAdapter, vintedAdapter];
  function getActiveAdapter(hostname = location.hostname) {
    return ADAPTERS.find((a) => a.matchHost(hostname)) || null;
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
    const [r, g, b] = ad.plateforme?.couleur_rgb || [236, 90, 19];
    const siteName = sanitizeForPdf(ad.plateforme?.nom || "LEBONCOIN");
    const ensureSpace = (neededHeight) => {
      if (y + neededHeight > pageH - margin) {
        doc.addPage();
        y = margin;
      }
    };
    const catHeader = sanitizeForPdf((ad.categorie?.nom || "ANNONCE").toUpperCase());
    doc.setFillColor(r, g, b);
    doc.rect(0, 0, pageW, 12, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text(`${siteName} - ${catHeader}`, margin, 8);
    doc.setFont("helvetica", "normal");
    doc.text(`ID ${sanitizeForPdf(ad.id)}`, pageW - margin, 8, { align: "right" });
    y = 20;
    doc.setTextColor(20, 20, 20);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(15);
    const titleLines = doc.splitTextToSize(sanitizeForPdf(ad.titre || "Annonce"), contentW - 40);
    doc.text(titleLines, margin, y);
    if (ad.prix_eur != null) {
      doc.setTextColor(r, g, b);
      doc.setFontSize(16);
      doc.text(sanitizeForPdf(formatEur(ad.prix_eur)), pageW - margin, y, { align: "right" });
    }
    y += Math.max(titleLines.length * 6, 8) + 1;
    const origTitle = (ad.textes?.titre_original || "").trim();
    const tradTitle = (ad.textes?.titre_traduit || "").trim();
    if (origTitle && tradTitle && origTitle.replace(/\s+/g, " ").toLowerCase() !== tradTitle.replace(/\s+/g, " ").toLowerCase()) {
      const showingTrad = (ad.titre || "").trim() === tradTitle;
      const altLabel = showingTrad ? `Titre original : ${origTitle}` : `Titre traduit : ${tradTitle}`;
      doc.setTextColor(95, 95, 95);
      doc.setFont("helvetica", "italic");
      doc.setFontSize(9.5);
      const altLines = doc.splitTextToSize(sanitizeForPdf(altLabel), contentW);
      doc.text(altLines, margin, y);
      y += altLines.length * 4.4 + 1;
    } else {
      y += 1;
    }
    doc.setTextColor(80, 80, 80);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    const locParts = [
      ad.localisation?.ville,
      ad.localisation?.code_postal,
      ad.localisation?.departement
    ].filter(Boolean);
    const sellerExtra = [
      ad.vendeur?.nom,
      ad.vendeur?.note ? `Note ${ad.vendeur.note}` : null,
      ad.vendeur?.nb_avis != null ? `${ad.vendeur.nb_avis} avis` : null
    ].filter(Boolean).join(", ");
    const metaLine = [
      locParts.length ? `Lieu : ${locParts.join(" ")}` : null,
      `Vendeur : ${ad.vendeur?.type || "Particulier"}${sellerExtra ? ` (${sellerExtra})` : ""}`,
      ad.date_publication ? `Publiee : ${ad.date_publication.slice(0, 16).replace("T", " ")}` : null
    ].filter(Boolean).join("  |  ");
    const metaLines = doc.splitTextToSize(sanitizeForPdf(metaLine), contentW);
    doc.text(metaLines, margin, y);
    y += metaLines.length * 4.5 + 1;
    const pi = ad.indicateurs_prix || {};
    const priceInsightParts = [
      pi.prix_protection_incluse_eur != null ? `Total avec protection acheteur : ${formatEur(pi.prix_protection_incluse_eur)}` : null,
      pi.frais_protection_eur != null ? `Frais protection : ${formatEur(pi.frais_protection_eur)}` : null,
      pi.ancien_prix_eur ? `Ancien prix : ${formatEur(pi.ancien_prix_eur)}` : null,
      pi.estimation_min_eur && pi.estimation_max_eur ? `Estimation LBC : ${pi.estimation_min_eur} - ${pi.estimation_max_eur} EUR` : null,
      pi.positionnement_prix ? `Positionnement : ${pi.positionnement_prix}` : null
    ].filter(Boolean);
    if (priceInsightParts.length > 0) {
      doc.setTextColor(r, g, b);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      const piLines = doc.splitTextToSize(sanitizeForPdf(priceInsightParts.join("  |  ")), contentW);
      doc.text(piLines, margin, y);
      y += piLines.length * 4.5;
    }
    doc.setTextColor(37, 99, 235);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    const urlLines = doc.splitTextToSize(sanitizeForPdf(ad.url), contentW);
    doc.text(urlLines, margin, y);
    y += urlLines.length * 4 + 2;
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
    const drawTextSection = (heading, badge, bodyText, noteText, bgRgb, borderRgb) => {
      ensureSpace(20);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.setTextColor(borderRgb[0], borderRgb[1], borderRgb[2]);
      doc.text(sanitizeForPdf(badge ? `${heading} (${badge})` : heading), margin, y);
      y += 1.8;
      doc.setDrawColor(borderRgb[0], borderRgb[1], borderRgb[2]);
      doc.setLineWidth(0.5);
      doc.line(margin, y, margin + contentW, y);
      doc.setLineWidth(0.2);
      y += 4.5;
      const lines = doc.splitTextToSize(sanitizeForPdf(bodyText || "Aucune description."), contentW - 4);
      const lineH = 4.6;
      lines.forEach((line) => {
        ensureSpace(lineH + 1);
        if (bgRgb) {
          doc.setFillColor(bgRgb[0], bgRgb[1], bgRgb[2]);
          doc.rect(margin, y - 3.3, contentW, lineH, "F");
        }
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9.4);
        doc.setTextColor(30, 30, 30);
        doc.text(line, margin + 2, y);
        y += lineH;
      });
      if (noteText) {
        y += 1;
        const nLines = doc.splitTextToSize(sanitizeForPdf(noteText), contentW);
        ensureSpace(nLines.length * 4 + 1);
        doc.setFont("helvetica", "italic");
        doc.setFontSize(8.2);
        doc.setTextColor(120, 120, 120);
        doc.text(nLines, margin, y);
        y += nLines.length * 4;
      }
      y += 4;
    };
    const tx = ad.textes;
    const origDesc = (tx?.description_originale || "").trim();
    const tradDesc = (tx?.description_traduite || "").trim();
    const hasBothDesc = origDesc && tradDesc && origDesc.replace(/\s+/g, " ").toLowerCase() !== tradDesc.replace(/\s+/g, " ").toLowerCase();
    if (hasBothDesc) {
      drawTextSection(
        "Description originale",
        tx.langue_source || "texte source",
        origDesc,
        null,
        [240, 249, 250],
        [0, 119, 130]
      );
      drawTextSection(
        "Traduction automatique (Vinted)",
        tx.source_traduction || "auto",
        tradDesc,
        "Traduction fournie par Vinted - se fier au texte original ci-dessus pour les details techniques.",
        [248, 250, 252],
        [75, 85, 99]
      );
    } else if (tx && tradDesc && !origDesc) {
      drawTextSection(
        "Description (traduction Vinted)",
        tx.langue_source || "auto",
        tradDesc,
        "Texte original non recupere (ouvre la fiche produit ou verifie le bouton Voir l original).",
        [248, 250, 252],
        [75, 85, 99]
      );
    } else if (tx && origDesc) {
      const hint = tx.source_traduction === "hors_fiche" ? "Export depuis la grille : ouvre la fiche pour activer la bascule original/traduction." : "Aucune traduction distincte detectee (article deja en francais ou bascule absente).";
      drawTextSection("Description originale", tx.langue_source || null, origDesc, hint, null, [20, 20, 20]);
    } else {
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
  function createActionBar(adUrl, adapter2, isFullPage = false) {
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
          const adData = await adapter2.loadAdData(adUrl, (status) => {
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
          console.error(`[Ads Exporter - ${adapter2.id}]`, err);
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
  var adapter = getActiveAdapter();
  if (adapter) {
    GM_addStyle(styles_default);
    const root = document.documentElement;
    root.style.setProperty("--ads-primary", adapter.theme.primary);
    root.style.setProperty("--ads-primary-hover", adapter.theme.primaryHover);
    root.style.setProperty("--ads-bg", adapter.theme.bg);
    root.style.setProperty("--ads-border", adapter.theme.border);
    root.style.setProperty("--ads-label", adapter.theme.label);
    root.style.setProperty("--ads-secondary-hover", adapter.theme.secondaryHover);
    const injectListCardButtons = () => {
      const currentParsed = adapter.parseUrl(location.href);
      const currentPageAdId = currentParsed ? currentParsed.id : null;
      const cards = adapter.findListCards(currentPageAdId);
      cards.forEach(({ id, url, container, mountTarget }) => {
        if (container.dataset.lbcAiInjected === id) return;
        if (mountTarget.querySelector('[data-lbc-ai-bar="1"]')) return;
        container.dataset.lbcAiInjected = id;
        const bar = createActionBar(url, adapter, false);
        mountTarget.appendChild(bar);
      });
    };
    const injectFullAdButton = () => {
      const parsed = adapter.parseUrl(location.href);
      const existing = document.getElementById("lbc-ai-fullpage-bar");
      if (!parsed) {
        if (existing) existing.remove();
        return;
      }
      if (existing && existing.dataset.adId === parsed.id) return;
      if (existing) existing.remove();
      const bar = createActionBar(location.href, adapter, true);
      bar.id = "lbc-ai-fullpage-bar";
      bar.dataset.adId = parsed.id;
      const mount = adapter.findFullPageMount();
      if (mount && mount.anchor) {
        mount.anchor.insertAdjacentElement(mount.position, bar);
      } else {
        bar.classList.add("lbc-ai-bar--floating");
        document.body.appendChild(bar);
      }
    };
    let debounceTimer = null;
    const scanPage = () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        injectFullAdButton();
        injectListCardButtons();
      }, 250);
    };
    const observer = new MutationObserver(scanPage);
    observer.observe(document.body, { childList: true, subtree: true });
    let lastUrl = location.href;
    setInterval(() => {
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        scanPage();
      }
    }, 500);
    scanPage();
  }
})();
