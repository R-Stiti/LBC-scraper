import { MAX_IMG_DIM, JPEG_QUALITY, IMG_CONCURRENCY } from '../config.js';

export function fetchImageAsJpegDataUrl(url) {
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
            resolve({
              dataUrl: canvas.toDataURL('image/jpeg', JPEG_QUALITY),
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

export async function downloadAllPhotos(urls, onProgress) {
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
