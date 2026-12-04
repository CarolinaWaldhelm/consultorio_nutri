// Formatação simples dos textos (combinados, recomendações, mensagens), escrita com marcas fáceis:
//   **negrito**   ·   "- " no começo da linha = tópico   ·   "# " Título   ·   "## " Subtítulo 1   ·   "### " Subtítulo 2
// No PDF e nas telas vira formatação de verdade; no WhatsApp vira *negrito* e "•"; na Nutrium (texto simples), "•" e
// sem as marcas.
import { html, useEffect, useState } from './preact.js';
import { loadTextImages, cachedTextImage } from './textimages.js';

/** Tipo de uma linha: h1, h2, h3, li (tópico) ou p (parágrafo), e o texto sem a marca do começo. */
export function lineType(raw) {
  const s = String(raw ?? '');
  let m;
  if ((m = /^\s*\[imagem:([0-9a-f-]{36})\]\s*$/i.exec(s))) return { type: 'img', text: '', id: m[1] };
  if ((m = /^\s*###\s+(.*)$/.exec(s))) return { type: 'h3', text: m[1] };
  if ((m = /^\s*##\s+(.*)$/.exec(s))) return { type: 'h2', text: m[1] };
  if ((m = /^\s*#\s+(.*)$/.exec(s))) return { type: 'h1', text: m[1] };
  if ((m = /^\s*(?:[-•]|\*(?!\*))\s+(.*)$/.exec(s))) return { type: 'li', text: m[1] };
  return { type: 'p', text: s };
}

/** Negrito dentro da linha: "**texto**" → <strong>. */
export function inline(text) {
  const parts = String(text ?? '').split(/\*\*(.+?)\*\*/g);
  return parts.map((p, i) => (i % 2 ? html`<strong>${p}</strong>` : p));
}

const stripBold = (t) => String(t).replace(/\*\*(.+?)\*\*/g, '$1');

/** Para o WhatsApp: títulos e negrito viram *negrito*; tópicos viram "•". */
const noImages = (text) => String(text ?? '').split('\n').filter((l) => lineType(l).type !== 'img');
export function toWhatsApp(text) {
  return noImages(text).map((line) => {
    const { type, text: t } = lineType(line);
    const b = t.replace(/\*\*(.+?)\*\*/g, '*$1*');
    if (type === 'h1' || type === 'h2' || type === 'h3') return `*${stripBold(t)}*`;
    if (type === 'li') return `• ${b}`;
    return b;
  }).join('\n');
}

/** Texto simples (chat da Nutrium): sem as marcas; tópicos com "•". */
export function toPlain(text) {
  return noImages(text).map((line) => {
    const { type, text: t } = lineType(line);
    return (type === 'li' ? '• ' : '') + stripBold(t);
  }).join('\n');
}

/** Mostra um texto formatado (telas do sistema). */
export function RichText({ text, class: cls = '' }) {
  const lines = String(text ?? '').split('\n');
  const out = [];
  let list = null;
  lines.forEach((raw, i) => {
    const { type, text: t } = lineType(raw);
    if (type === 'li') { (list ||= []).push(html`<li>${inline(t)}</li>`); return; }
    if (list) { out.push(html`<ul>${list}</ul>`); list = null; }
    if (type === 'img') { out.push(html`<${TextImage} id=${lineType(raw).id} />`); return; }
    if (type === 'p') out.push(t.trim() ? html`<p>${inline(t)}</p>` : html`<p class="rt-gap"></p>`);
    else out.push(html`<div class=${'rt-' + type}>${inline(t)}</div>`);
  });
  if (list) out.push(html`<ul>${list}</ul>`);
  return html`<div class=${'rt ' + cls}>${out}</div>`;
}

/**
 * Aplica um botão da barrinha num <textarea>: 'bold' envolve a seleção com **; 'li', 'h1', 'h2', 'h3' colocam (ou tiram,
 * se já tiver) a marca no começo das linhas selecionadas. Devolve { value, start, end } para atualizar o campo.
 */
export function applyFormat(value, start, end, kind) {
  const v = String(value ?? '');
  if (kind === 'bold') {
    const sel = v.slice(start, end) || 'texto em negrito';
    const out = v.slice(0, start) + `**${sel}**` + v.slice(end);
    return { value: out, start: start + 2, end: start + 2 + sel.length };
  }
  const MARK = { li: '- ', h1: '# ', h2: '## ', h3: '### ' }[kind];
  const ls = v.lastIndexOf('\n', start - 1) + 1;
  const le = (() => { const i = v.indexOf('\n', Math.max(end - (end > start && v[end - 1] === '\n' ? 1 : 0), start)); return i < 0 ? v.length : i; })();
  const block = v.slice(ls, le).split('\n');
  const already = block.every((l) => !l.trim() || lineType(l).type === 'img' || (l.startsWith(MARK) && lineType(l).type === kind));
  const clean = (l) => l.replace(/^\s*(?:#{1,3}\s+|[-•]\s+|\*(?!\*)\s+)/, '');
  const next = block.map((l) => (!l.trim() || lineType(l).type === 'img' ? l : already ? clean(l) : MARK + clean(l))).join('\n'); // imagem fica como está
  const out = v.slice(0, ls) + next + v.slice(le);
  return { value: out, start: ls, end: ls + next.length };
}

/** Imagem colada no texto (busca na tabela text_images, com memória). */
export function TextImage({ id }) {
  const [img, setImg] = useState(() => cachedTextImage(id));
  useEffect(() => { if (!img) loadTextImages([id]).then((m) => setImg(m.get(id) || false)).catch(() => setImg(false)); }, [id]);
  if (img === false) return html`<div class="muted small">(imagem não encontrada)</div>`;
  if (!img) return html`<div class="muted small">carregando imagem…</div>`;
  return html`<img class="rt-img" src=${img.data} alt="" style=${img.width ? `aspect-ratio:${img.width}/${img.height}` : ''} />`;
}
