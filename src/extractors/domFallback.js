export function extractAdFromCurrentDom(adUrl, parsedUrl) {
  const title =
    document.querySelector('h1')?.textContent?.trim() ||
    document.title.split(' - ')[0].trim();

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
    list_id: Number(parsedUrl.id) || parsedUrl.id,
    url: adUrl,
    category_name: parsedUrl.categorySlug,
    subject: title,
    price: price != null ? [price] : [],
    body: description,
    attributes: attrs,
    images: { urls_large: Array.from(imgSet) },
    _source: 'dom_fallback'
  };
}
