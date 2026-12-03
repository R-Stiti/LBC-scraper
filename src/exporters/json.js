import { buildRelativePath } from '../utils/format.js';
import { downloadBlobToPath } from '../utils/download.js';

export async function exportJson(ad) {
  const { attributs_bruts, ...cleanExport } = ad;
  const blob = new Blob([JSON.stringify(cleanExport, null, 2)], {
    type: 'application/json;charset=utf-8'
  });
  const relPath = buildRelativePath(ad, 'json');
  return downloadBlobToPath(blob, relPath);
}
