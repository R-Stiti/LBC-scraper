import { loadAdData } from '../extractors/normalize.js';
import { exportJson } from '../exporters/json.js';
import { exportPdf } from '../exporters/pdf.js';
import { showToast } from './toast.js';

export function createActionBar(adUrl, isFullPage = false) {
  const bar = document.createElement('div');
  bar.className = `lbc-ai-bar ${isFullPage ? 'lbc-ai-bar--fullpage' : ''}`;
  bar.dataset.lbcAiBar = '1';

  const stopNav = (e) => {
    e.preventDefault();
    e.stopPropagation();
  };
  bar.addEventListener('click', stopNav);
  bar.addEventListener('mousedown', (e) => e.stopPropagation());

  const label = document.createElement('span');
  label.className = 'lbc-ai-label';
  label.textContent = 'Export IA :';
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
        const adData = await loadAdData(adUrl, (status) => {
          btn.textContent = status;
        });
        let lastResult = null;

        if (mode === 'json' || mode === 'both') {
          lastResult = await exportJson(adData);
        }
        if (mode === 'pdf' || mode === 'both') {
          lastResult = await exportPdf(adData, (status) => {
            btn.textContent = status;
          });
        }

        if (lastResult) {
          const folderHint = lastResult.usedFolders
            ? `Enregistre dans Telechargements/${lastResult.path}`
            : 'Telecharge a plat (active "API du navigateur" dans Tampermonkey > Parametres > Telechargements).';
          showToast(folderHint, false, 4500);
        }

        btn.textContent = 'OK !';
        setTimeout(() => {
          btn.textContent = originalText;
        }, 2000);
      } catch (err) {
        console.error('[LBC Universal Exporter]', err);
        showToast(
          `Echec export : ${err.message || err}. Astuce : ouvre l'annonce puis clique sur le bouton en haut.`,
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
