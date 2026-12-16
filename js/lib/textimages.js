// Imagens coladas nos textos (combinados, recomendações): reduzidas no navegador e guardadas na tabela text_images.
// O texto guarda só a marca [imagem:ID]; aqui ficam o envio e a leitura (com memória para não buscar de novo).
import { supabase, run } from './db.js';

const cache = new Map(); // id → { data, width, height }
const MAX = 1100; // lado maior, em pixels
const QUALITY = 0.82;

/** Reduz a imagem (lado maior até 1100 px, JPEG) e devolve { data, width, height }. */
export async function shrink(file, max = MAX) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); // fundo branco (PNG transparente)
    ctx.drawImage(img, 0, 0, w, h);
    return { data: c.toDataURL('image/jpeg', QUALITY), width: w, height: h };
  } finally { URL.revokeObjectURL(url); }
}

/** Guarda uma imagem e devolve o id. */
export async function saveTextImage(file) {
  const img = await shrink(file);
  const [row] = await run(supabase.from('text_images').insert(img).select('id'));
  cache.set(row.id, img);
  return row.id;
}

/** Lê várias imagens (as que ainda não estão na memória). Devolve Map(id → { data, width, height }). */
export async function loadTextImages(ids) {
  const want = [...new Set(ids)].filter((id) => id && !cache.has(id));
  if (want.length) {
    const rows = await run(supabase.from('text_images').select('id, data, width, height').in('id', want));
    for (const r of rows) cache.set(r.id, { data: r.data, width: r.width, height: r.height });
  }
  return new Map(ids.filter((id) => cache.has(id)).map((id) => [id, cache.get(id)]));
}
export const cachedTextImage = (id) => cache.get(id) || null;

/** Ids das imagens marcadas num texto. */
export function imageIds(text) {
  return [...String(text || '').matchAll(/\[imagem:([0-9a-f-]{36})(?:\|[^\]]*)?\]/gi)].map((m) => m[1]);
}

/** Linhas da imagem onde dá para cortar sem atravessar nenhum desenho ou texto: faixas horizontais de uma cor só
 *  (o fundo entre os quadros de um infográfico, por exemplo). Devolve posições de 0 a 1 (do topo até o pé), guardadas
 *  na própria imagem para não calcular de novo. Usado pelo PDF para dividir uma imagem alta entre duas folhas. */
export async function imageCuts(img) {
  if (img.cuts) return img.cuts;
  try {
    const el = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = img.data; });
    const W = 160, H = Math.max(1, Math.round((el.naturalHeight / el.naturalWidth) * W));
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(el, 0, 0, W, H);
    const px = ctx.getImageData(0, 0, W, H).data;
    // Linha "lisa": quase todos os pontos com a mesma cor (tolera pequenas sujeiras e o ruído do JPEG).
    const quiet = [];
    for (let y = 0; y < H; y++) {
      let r = 0, g = 0, b = 0;
      for (let x = 0; x < W; x++) { const k = (y * W + x) * 4; r += px[k]; g += px[k + 1]; b += px[k + 2]; }
      r /= W; g /= W; b /= W;
      let off = 0;
      for (let x = 0; x < W; x++) {
        const k = (y * W + x) * 4;
        if (Math.abs(px[k] - r) + Math.abs(px[k + 1] - g) + Math.abs(px[k + 2] - b) > 30) off++;
      }
      quiet.push(off <= W * 0.02);
    }
    // Faixas lisas com pelo menos ~1% da altura: corta no meio delas (longe das pontas da imagem).
    const minBand = Math.max(2, Math.round(H * 0.008));
    const cuts = [];
    for (let y = 0; y < H;) {
      if (!quiet[y]) { y++; continue; }
      let e = y;
      while (e < H && quiet[e]) e++;
      const mid = (y + e) / 2 / H;
      if (e - y >= minBand && mid > 0.06 && mid < 0.94) cuts.push(mid);
      y = e;
    }
    img.cuts = cuts;
  } catch (_) { img.cuts = []; }
  return img.cuts;
}
