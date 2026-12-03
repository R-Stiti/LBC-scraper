export function downloadBlobToPath(blob, relativePath) {
  const blobUrl = URL.createObjectURL(blob);

  const fallbackDownload = () => {
    const flatName = relativePath.replace(/\//g, '__');
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = flatName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 8000);
  };

  if (typeof GM_download !== 'function') {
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
          setTimeout(() => URL.revokeObjectURL(blobUrl), 3000);
          resolve({ usedFolders: true, path: relativePath });
        },
        onerror: (err) => {
          console.warn('[LBC Universal Exporter] GM_download fallback:', err);
          fallbackDownload();
          resolve({ usedFolders: false, path: relativePath });
        },
        ontimeout: () => {
          fallbackDownload();
          resolve({ usedFolders: false, path: relativePath });
        }
      });
    } catch (err) {
      console.warn('[LBC Universal Exporter] GM_download exception:', err);
      fallbackDownload();
      resolve({ usedFolders: false, path: relativePath });
    }
  });
}
