export function extractAdFromNextDataDoc(doc, expectedAdId) {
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
      return null;
    }
    return ad;
  } catch {
    return null;
  }
}

export async function fetchHtmlViaSession(url) {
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
    // Fallback GM_xmlhttpRequest
  }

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
      onerror: () => reject(new Error("Erreur réseau lors du fetch de l'annonce")),
      ontimeout: () => reject(new Error("Timeout lors du chargement de l'annonce"))
    });
  });
}
