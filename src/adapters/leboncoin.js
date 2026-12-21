import { parseAdUrl } from '../utils/format.js';
import { loadAdData } from '../extractors/normalize.js';

export const leboncoinAdapter = {
  id: 'leboncoin',
  matchHost: (host) => /(^|\.)leboncoin\.fr$/i.test(host),
  theme: {
    primary: '#ec5a13',
    primaryHover: '#c94709',
    bg: '#fff7f3',
    border: '#f5c6ae',
    label: '#c2410c',
    secondaryHover: '#ffede4'
  },

  parseUrl: parseAdUrl,
  loadAdData,

  findListCards(currentPageAdId) {
    const results = [];
    const links = document.querySelectorAll('a[href*="/ad/"], a[href$=".htm"]');

    links.forEach((link) => {
      if (link.closest('header, nav, footer')) return;
      const parsed = parseAdUrl(link.href);
      if (!parsed || parsed.id === currentPageAdId) return;

      const card =
        link.closest('article, [data-qa-id="aditem_container"], [data-test-id="ad"]') ||
        link;

      if (card.offsetHeight < 80) return;

      let mountTarget = card;
      if (card.tagName === 'A' && card.parentElement && card.parentElement.children.length === 1) {
        mountTarget = card.parentElement;
      }

      results.push({ id: parsed.id, url: link.href, container: card, mountTarget });
    });

    return results;
  },

  findFullPageMount() {
    const h1 = document.querySelector('h1');
    if (h1 && h1.parentElement) {
      return { anchor: h1, position: 'afterend' };
    }
    return null;
  }
};