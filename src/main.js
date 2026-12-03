import styles from './ui/styles.css';
import { parseAdUrl } from './utils/format.js';
import { createActionBar } from './ui/actionBar.js';

GM_addStyle(styles);

function injectListCardButtons() {
  const currentParsed = parseAdUrl(location.href);
  const currentPageAdId = currentParsed ? currentParsed.id : null;
  const links = document.querySelectorAll('a[href*="/ad/"], a[href$=".htm"]');

  links.forEach((link) => {
    if (link.closest('header, nav, footer')) return;
    const parsed = parseAdUrl(link.href);
    if (!parsed || parsed.id === currentPageAdId) return;

    const card =
      link.closest('article, [data-qa-id="aditem_container"], [data-test-id="ad"]') ||
      link;

    if (card.dataset.lbcAiInjected === parsed.id) return;
    if (card.querySelector('[data-lbc-ai-bar="1"]')) return;
    if (card.offsetHeight < 80) return;

    card.dataset.lbcAiInjected = parsed.id;
    const bar = createActionBar(link.href, false);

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
  const parsed = parseAdUrl(location.href);
  const existing = document.getElementById('lbc-ai-fullpage-bar');

  if (!parsed) {
    if (existing) existing.remove();
    return;
  }

  if (existing && existing.dataset.adId === parsed.id) return;
  if (existing) existing.remove();

  const bar = createActionBar(location.href, true);
  bar.id = 'lbc-ai-fullpage-bar';
  bar.dataset.adId = parsed.id;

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
