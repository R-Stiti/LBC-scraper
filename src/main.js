import styles from './ui/styles.css';
import { getActiveAdapter } from './adapters/index.js';
import { createActionBar } from './ui/actionBar.js';

const adapter = getActiveAdapter();

if (adapter) {
  GM_addStyle(styles);

  const root = document.documentElement;
  root.style.setProperty('--ads-primary', adapter.theme.primary);
  root.style.setProperty('--ads-primary-hover', adapter.theme.primaryHover);
  root.style.setProperty('--ads-bg', adapter.theme.bg);
  root.style.setProperty('--ads-border', adapter.theme.border);
  root.style.setProperty('--ads-label', adapter.theme.label);
  root.style.setProperty('--ads-secondary-hover', adapter.theme.secondaryHover);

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
    const existing = document.getElementById('lbc-ai-fullpage-bar');

    if (!parsed) {
      if (existing) existing.remove();
      return;
    }

    if (existing && existing.dataset.adId === parsed.id) return;
    if (existing) existing.remove();

    const bar = createActionBar(location.href, adapter, true);
    bar.id = 'lbc-ai-fullpage-bar';
    bar.dataset.adId = parsed.id;

    const mount = adapter.findFullPageMount();
    if (mount && mount.anchor) {
      mount.anchor.insertAdjacentElement(mount.position, bar);
    } else {
      bar.classList.add('lbc-ai-bar--floating');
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