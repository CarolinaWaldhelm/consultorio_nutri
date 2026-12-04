// Imagens coladas nos textos (combinados, recomendações): reduzidas no navegador e guardadas na tabela text_images.
// O texto guarda só a marca [imagem:ID]; aqui ficam o envio e a leitura (com memória para não buscar de novo).
import { supabase, run } from './db.js';

const cache = new Map(); // id → { data, width, height }
const MAX = 1100; // lado maior, em pixels
const QUALITY = 0.82;

/** Reduz a imagem (lado maior até 1100 px, JPEG) e devolve { data, width, height }. */
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const k = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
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
