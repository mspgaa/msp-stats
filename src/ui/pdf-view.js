// Shows a finished PDF report full screen inside the app, with a Back button.
// Why not just open the PDF in a new tab? From the Home Screen icon an iPad
// opens it over the app with no way back except force-closing the app
// (WebKit bug 290847), which is no good mid-match.

const MAX_SCALE = 3; // sharp on an iPad (2x) with a little spare for zooming, without eating memory

// pdf.js is big, so it's only loaded the first time a report is opened.
let loading = null;
function loadPdfJs() {
  loading ??= import('../../vendor/pdfjs/pdf.min.js').then((lib) => {
    lib.GlobalWorkerOptions.workerSrc = new URL('../../vendor/pdfjs/pdf.worker.min.js', import.meta.url).href;
    return lib;
  }).catch((err) => { loading = null; throw err; });
  return loading;
}

const TALL_WIDTH = 440; // the phone version is shown about phone size, side by side, not blown up

let current = 0; // goes up on every open and close, so a slow, old one stops drawing

// file: { name, data } with data an ArrayBuffer.
export async function openPdf(dialog, file) {
  const mine = ++current;
  const pages = dialog.querySelector('.pdf-pages');
  dialog.querySelector('.pdf-name').textContent = file.name;
  pages.innerHTML = '<p class="muted">Opening the report…</p>';
  if (!dialog.open) dialog.showModal();
  pages.scrollTop = 0;
  let task;
  try {
    const lib = await loadPdfJs();
    // A copy: pdf.js empties the buffer it's given, and Save file still needs it.
    task = lib.getDocument({ data: new Uint8Array(file.data.slice(0)), isEvalSupported: false });
    const doc = await task.promise;
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      if (mine !== current) return;
      const base = page.getViewport({ scale: 1 });
      const px = Math.min(MAX_SCALE, (window.devicePixelRatio || 1) * 1.25);
      const tall = base.height > base.width;
      const shownWidth = tall ? Math.min(TALL_WIDTH, pages.clientWidth) : pages.clientWidth;
      const viewport = page.getViewport({ scale: (shownWidth / base.width) * px });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      if (tall) { canvas.className = 'tall'; canvas.style.width = `${shownWidth}px`; }
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', `Page ${n} of ${doc.numPages}`);
      // "print" draws in one go rather than waiting on screen refreshes.
      await page.render({ canvasContext: canvas.getContext('2d'), viewport, intent: 'print' }).promise;
      if (mine !== current) return;
      if (n === 1) pages.innerHTML = '';
      pages.append(canvas);
    }
  } catch (err) {
    console.error(err);
    if (mine === current) pages.innerHTML = '<p class="warn">Could not open the report here. Go back and use Save file instead.</p>';
  } finally {
    task?.destroy();
  }
}

// Runs however it was closed (Back button or Esc): frees the page pictures.
export function clearPdf(dialog) {
  current++;
  dialog.querySelectorAll('canvas').forEach((c) => { c.width = 0; c.height = 0; });
  dialog.querySelector('.pdf-pages').innerHTML = '';
}
