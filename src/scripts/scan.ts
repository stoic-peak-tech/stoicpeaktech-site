/** Reads the text on a photo. It all happens in the browser, and the photo isn't sent or kept. */
import type { PSM, Worker } from 'tesseract.js';
import workerUrl from 'tesseract.js/dist/worker.min.js?url';
import coreUrl from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url';

const here = (url: string) => new URL(url, document.baseURI).href;

type Reader = { worker: Worker; PSM: typeof PSM };

let reader: Promise<Reader> | null = null;
function getReader(): Promise<Reader> {
  reader ??= (async () => {
    const { createWorker, PSM } = await import('tesseract.js');
    // The reader looks for eng.traineddata.gz in langPath.
    const worker = await new Promise<Worker>((done, fail) => {
      createWorker('eng', 1, {
        workerPath: here(workerUrl),
        corePath: here(coreUrl),
        langPath: here('/data'),
        cacheMethod: 'none',
        // Without this, a download that fails leaves the page waiting forever.
        errorHandler: fail,
      }).then(done, fail);
    });
    return { worker, PSM };
  })();
  reader.catch(() => (reader = null));
  return reader;
}

async function open(photo: Blob): Promise<HTMLImageElement> {
  const img = new Image();
  const url = URL.createObjectURL(photo);
  try {
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Draws the photo in gray, turned if asked.
 * "ink" keeps the darkest of red, green and blue, so white print stands out on an orange or blue box. "gray" is for colored print on a dark box.
 */
function draw(img: HTMLImageElement, look: 'ink' | 'gray', turn: number, side: number): HTMLCanvasElement {
  const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * scale);
  const h = Math.round(img.naturalHeight * scale);
  const canvas = document.createElement('canvas');
  const sideways = turn % 180 !== 0 && turn % 90 === 0;
  canvas.width = sideways ? h : w;
  canvas.height = sideways ? w : h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('No canvas');
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((turn * Math.PI) / 180);
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = pixels.data;
  for (let i = 0; i < d.length; i += 4) {
    const [r = 0, g = 0, b = 0] = [d[i], d[i + 1], d[i + 2]];
    d[i] = d[i + 1] = d[i + 2] = look === 'ink' ? Math.min(r, g, b) : 0.3 * r + 0.59 * g + 0.11 * b;
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas;
}

// How to look at the photo, its turn in degrees, and the longest side in pixels. A box has words scattered around it, so only the last look treats it as one block of text. Few boxes sit perfectly straight, and labels are often printed sideways.
const LOOKS = [
  ['ink', 0, 2400], ['ink', 4, 1200], ['ink', -4, 1200], ['gray', 0, 1800], ['ink', 90, 1800], ['ink', 270, 1800], ['ink', 0, 1800, 'block'],
] as const;

/** Reads the photo a few ways, and stops as soon as `enough` says so. */
export async function readPhoto(photo: Blob, enough: (text: string) => boolean): Promise<string> {
  const [{ worker, PSM }, img] = await Promise.all([getReader(), open(photo)]);
  let text = '';
  for (const [look, turn, side, block] of LOOKS) {
    await worker.setParameters({ tessedit_pageseg_mode: block ? PSM.SINGLE_BLOCK : PSM.SPARSE_TEXT });
    const { data } = await worker.recognize(draw(img, look, turn, side));
    text += `${data.text}\n`;
    if (enough(text)) break;
  }
  return text;
}
