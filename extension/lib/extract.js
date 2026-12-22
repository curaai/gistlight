const PDFJS = chrome.runtime.getURL('vendor/pdfjs/');

/** Text of each page as {p, x}. Pages without text are left out. */
export async function readPdf(file, onProgress) {
  const pdfjs = await import(PDFJS + 'pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs';
  const task = pdfjs.getDocument({
    data: await file.arrayBuffer(),
    cMapUrl: PDFJS + 'cmaps/',
    cMapPacked: true,
  });
  try {
    const pdf = await task.promise;
    const lines = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const content = await (await pdf.getPage(p)).getTextContent();
      const x = content.items.map((piece) => piece.str + (piece.hasEOL ? '\n' : '')).join('').trim();
      if (x) lines.push({ p, x });
      onProgress?.(p, pdf.numPages);
    }
    return { pages: pdf.numPages, lines };
  } finally {
    await task.destroy();
  }
}

/** Reads the page in a tab. Needs activeTab, which a click on the toolbar icon grants. */
export async function readTab(tabId) {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      const main = document.querySelector('article, main, [role=main]')?.innerText ?? '';
      return {
        url: location.href,
        title: document.title,
        pdf: document.contentType === 'application/pdf',
        text: main.trim().length > 500 ? main : document.body.innerText,
      };
    },
  });
  const lines = result.text.split(/\n+/).map((x) => x.trim()).filter(Boolean).map((x) => ({ x }));
  return { ...result, lines };
}
