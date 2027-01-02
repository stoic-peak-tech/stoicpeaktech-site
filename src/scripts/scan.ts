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

/** The address has to stay valid until the last drawing, because a browser may decode a big photo again later. */
async function open(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

/**
 * Draws the photo in gray, turned if asked. `part` is how much of it to keep, measured from the middle.
 * "ink" keeps the darkest of red, green and blue, so white print stands out on an orange or blue box. "gray" is for colored print on a dark box.
 * "faint" compares each spot with what's around it, so a pale logo on a white box stands out.
 */
function draw(img: HTMLImageElement, look: 'ink' | 'gray' | 'faint', turn: number, side: number, part: number): HTMLCanvasElement {
  const fromW = img.naturalWidth * part;
  const fromH = img.naturalHeight * part;
  const scale = Math.min(1, side / Math.max(fromW, fromH));
  const w = Math.round(fromW * scale);
  const h = Math.round(fromH * scale);
  const canvas = document.createElement('canvas');
  const sideways = turn % 180 !== 0 && turn % 90 === 0;
  canvas.width = sideways ? h : w;
  canvas.height = sideways ? w : h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('No canvas');
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((turn * Math.PI) / 180);
  ctx.drawImage(img, (img.naturalWidth - fromW) / 2, (img.naturalHeight - fromH) / 2, fromW, fromH, -w / 2, -h / 2, w, h);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = pixels.data;
  for (let i = 0; i < d.length; i += 4) {
    const [r = 0, g = 0, b = 0] = [d[i], d[i + 1], d[i + 2]];
    d[i] = d[i + 1] = d[i + 2] = look === 'ink' ? Math.min(r, g, b) : 0.3 * r + 0.59 * g + 0.11 * b;
  }
  ctx.putImageData(pixels, 0, 0);
  if (look === 'faint') {
    // Shrinking the picture and stretching it back leaves only the light and shade.
    const small = document.createElement('canvas');
    small.width = Math.ceil(canvas.width / 40);
    small.height = Math.ceil(canvas.height / 40);
    const shade = small.getContext('2d');
    if (!shade) throw new Error('No canvas');
    shade.imageSmoothingQuality = 'high';
    shade.drawImage(canvas, 0, 0, small.width, small.height);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(small, 0, 0, canvas.width, canvas.height);
    const around = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 128 + ((d[i] ?? 0) - (around[i] ?? 0)) * 4;
    ctx.putImageData(pixels, 0, 0);
  }
  return canvas;
}

type Look = { look: 'ink' | 'gray' | 'faint'; side: number; turn?: number; part?: number; block?: true };

// Ways to look at the photo. `turn` is in degrees and `side` is the longest side in pixels.
const LOOKS: Look[] = [
  { look: 'ink', side: 2400 },
  // Small print in the middle of a big photo, kept sharp.
  { look: 'ink', side: 2400, part: 0.45 },
  // Few boxes sit perfectly straight.
  { look: 'ink', side: 1200, turn: 7 },
  { look: 'ink', side: 1200, turn: -7 },
  { look: 'gray', side: 1800 },
  { look: 'faint', side: 1200 },
  // Labels are often printed sideways.
  { look: 'ink', side: 1800, turn: 90 },
  { look: 'ink', side: 1800, turn: 270 },
  // A box has words scattered around it, so only the last look treats it as one block of text.
  { look: 'ink', side: 1800, block: true },
];

/** Reads the photo a few ways, and stops as soon as `enough` says so. Returns the text from each look. */
export async function readPhoto(photo: Blob, enough: (texts: string[]) => boolean): Promise<string[]> {
  const url = URL.createObjectURL(photo);
  try {
    const [{ worker, PSM }, img] = await Promise.all([getReader(), open(url)]);
    const texts: string[] = [];
    for (const { look, side, turn = 0, part = 1, block } of LOOKS) {
      await worker.setParameters({ tessedit_pageseg_mode: block ? PSM.SINGLE_BLOCK : PSM.SPARSE_TEXT });
      const canvas = draw(img, look, turn, side, part);
      const { data } = await worker.recognize(canvas);
      // Give the memory back right away, because phones have little of it for this.
      canvas.width = canvas.height = 0;
      texts.push(data.text);
      if (enough(texts)) break;
    }
    return texts;
  } finally {
    URL.revokeObjectURL(url);
  }
}
