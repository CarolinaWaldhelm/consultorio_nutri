import { html, render, useEffect, useLayoutEffect, useRef, useState } from '../lib/preact.js';
import { whatsappNumber } from '../lib/questionnaires.js';
import { todayISO } from '../lib/util.js';
import { supabase, run } from '../lib/db.js';
import { applyFormat, TextImage, lineType, setImageOpts, IMG_SIZES, IMG_ALIGNS } from '../lib/richtext.js';
import { saveTextImage, imageIds } from '../lib/textimages.js';

/**
 * Janela (modal). É desenhada direto no fim da página (fora do lugar onde foi aberta), para ficar sempre por cima
 * de tudo: nenhuma coluna, calendário ou cartão consegue aparecer na frente dela.
 */
export function Modal(props) {
  const host = useRef(null);
  if (!host.current && typeof document !== 'undefined') host.current = document.createElement('div');
  // useLayoutEffect: a janela aparece no mesmo instante do clique (antes de a tela ser redesenhada).
  useLayoutEffect(() => {
    document.body.appendChild(host.current);
    return () => { render(null, host.current); host.current.remove(); };
  }, []);
  useLayoutEffect(() => { render(html`<${ModalBox} ...${props} />`, host.current); });
  return null;
}

function ModalBox({ title, titleExtra = null, onClose, children, wide }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return html`
    <div class="modal-backdrop" onClick=${(e) => e.target === e.currentTarget && onClose()}>
      <div class=${'modal' + (wide ? ' modal-wide' : '')} role="dialog" aria-modal="true" aria-label=${title}>
        <header class="modal-head">
          <h2>${title}${titleExtra}</h2>
          <button class="icon-btn" onClick=${onClose} aria-label="Fechar">✕</button>
        </header>
        <div class="modal-body">${children}</div>
      </div>
    </div>`;
}

export function Field({ label, hint, children }) {
  return html`
    <label class="field">
      <span class="field-label">${label}</span>
      ${children}
      ${hint && html`<span class="field-hint">${hint}</span>`}
    </label>`;
}

export function ErrorBox({ error }) {
  if (!error) return null;
  return html`<div class="alert alert-error">${friendlyError(error)}</div>`;
}

export function friendlyError(error) {
  const msg = String(error?.message || error);
  if (/Invalid login credentials/i.test(msg)) return 'E-mail ou senha incorretos.';
  if (/Failed to fetch|NetworkError/i.test(msg)) return 'Sem conexão com o servidor. Verifique a internet e tente de novo.';
  if (/schema cache|does not exist/i.test(msg)) {
    return 'O banco de dados ainda não foi configurado. Rode o arquivo supabase/schema.sql no SQL Editor do Supabase.';
  }
  return msg;
}

export function Loading({ text = 'Carregando…' }) {
  return html`<div class="loading">${text}</div>`;
}

/** Textarea que cresce conforme o conteúdo. */
/**
 * Ajusta a altura da caixa ao texto sem a tela pular: para medir, a caixa encolhe por um instante, e a janela (ou o
 * quadro com rolagem própria) perdia a posição. Guarda a rolagem de quem rola e devolve logo depois.
 */
// Chrome/Edge novos: a própria caixa cresce com o texto (field-sizing), sem encolher para medir — nada pula.
const NATIVE_FIT = typeof CSS !== 'undefined' && CSS.supports && CSS.supports('field-sizing', 'content');
function fitHeight(el) {
  if (NATIVE_FIT) {
    if (el.style.fieldSizing !== 'content') {
      const rows = Number(el.getAttribute('rows')) || 2;
      el.style.fieldSizing = 'content';
      el.style.height = 'auto';
      el.style.minHeight = `calc(${rows} * 1.5em + 16px)`;
    }
    return;
  }
  const scrollers = [];
  for (let a = el.parentElement; a; a = a.parentElement) {
    const oy = getComputedStyle(a).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && a.scrollHeight > a.clientHeight) scrollers.push([a, a.scrollTop]);
  }
  const page = document.scrollingElement;
  const pageTop = page ? page.scrollTop : 0;
  const before = el.style.height;
  el.style.height = 'auto';
  const h = el.scrollHeight + 2 + 'px';
  el.style.height = h;
  if (h !== before || scrollers.length) {
    for (const [a, top] of scrollers) a.scrollTop = top;
    if (page) page.scrollTop = pageTop;
  }
}

// rich: mostra a barrinha de formatação (negrito, tópicos, título, subtítulos) em cima da caixa de texto.
// Atalhos (no meio do texto, sem voltar à barrinha): Ctrl+B negrito · Ctrl+Shift+8 tópicos · Alt+1 título ·
// Alt+2 subtítulo 1 · Alt+3 subtítulo 2. images: deixa colar (Ctrl+V) ou escolher imagem (só onde vai para o PDF).
const RICH_BUTTONS = [['bold', 'B', 'Negrito (Ctrl+B)'], ['li', '• Tópicos', 'Tópicos (Ctrl+Shift+8)'], ['h1', 'Título', 'Título (Alt+1)'], ['h2', 'Subtítulo 1', 'Subtítulo 1 (Alt+2)'], ['h3', 'Subtítulo 2', 'Subtítulo 2 (Alt+3)']];
function shortcutOf(e) {
  const k = e.key, c = e.code;
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (k === 'b' || k === 'B')) return 'bold';
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && (c === 'Digit8' || k === '*' || k === '8')) return 'li';
  if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) return { Digit1: 'h1', Digit2: 'h2', Digit3: 'h3', Numpad1: 'h1', Numpad2: 'h2', Numpad3: 'h3' }[c] || null;
  return null;
}
export function AutoText({ value, onInput, rows = 2, placeholder, rich = false, images = false }) {
  const area = useRef(null);
  const file = useRef(null);
  const [imgBusy, setImgBusy] = useState(false);
  // Coloca a imagem numa linha própria, no lugar do cursor.
  async function addImage(f) {
    const el = area.current;
    if (!f || !el) return;
    setImgBusy(true);
    try {
      const id = await saveTextImage(f);
      const v = el.value, at = el.selectionStart ?? v.length;
      const before = v.slice(0, at), after = v.slice(at);
      const mark = `${before && !before.endsWith('\n') ? '\n' : ''}[imagem:${id}]${after.startsWith('\n') ? '' : '\n'}`;
      onInput(before + mark + after);
      requestAnimationFrame(() => { el.focus(); const pos = (before + mark).length; el.setSelectionRange(pos, pos); grow(el); });
    } catch (err) { alert('Não consegui guardar a imagem: ' + (/text_images/.test(err?.message || '') ? 'falta rodar o supabase/schema.sql de novo no Supabase.' : err?.message || err)); }
    finally { setImgBusy(false); }
  }
  function onPaste(e) {
    if (!images) return;
    const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
    if (!item) return;
    e.preventDefault();
    addImage(item.getAsFile());
  }
  function onKeyDown(e) {
    if (!rich) return;
    const kind = shortcutOf(e);
    if (!kind) return;
    e.preventDefault();
    format(kind);
  }
  const grow = (el) => { if (el) { area.current = el; fitHeight(el); } };
  function format(kind) {
    const el = area.current;
    if (!el) return;
    const r = applyFormat(el.value, el.selectionStart, el.selectionEnd, kind);
    onInput(r.value);
    // Depois de atualizar, volta o cursor/seleção para o trecho formatado.
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(r.start, r.end); grow(el); });
  }
  const box = html`
    <textarea
      rows=${rows}
      value=${value || ''}
      placeholder=${placeholder}
      ref=${grow}
      onInput=${(e) => { fitHeight(e.target); onInput(e.target.value); }}
      onKeyDown=${onKeyDown}
      onPaste=${onPaste}
    ></textarea>`;
  if (!rich) return box;
  return html`
    <div class="rich-edit">
      <div class="rich-bar" role="toolbar" aria-label="Formatação">
        ${RICH_BUTTONS.map(([k, label, title]) => html`<button type="button" class=${'rich-btn rich-' + k} title=${title} onMouseDown=${(e) => e.preventDefault()} onClick=${() => format(k)}>${label}</button>`)}
        ${images && html`<button type="button" class="rich-btn" title="Colar uma imagem (Ctrl+V) ou escolher um arquivo: aparece no PDF" disabled=${imgBusy} onMouseDown=${(e) => e.preventDefault()} onClick=${() => file.current?.click()}>${imgBusy ? 'guardando…' : '🖼️ Imagem'}</button>
          <input type="file" accept="image/*" hidden ref=${file} onChange=${(e) => { addImage(e.target.files[0]); e.target.value = ''; }} />`}
        <span class="muted small rich-hint">atalhos: Ctrl+B · Ctrl+Shift+8 · Alt+1/2/3${images ? ' · cole imagens com Ctrl+V' : ''}</span>
      </div>
      ${box}
      ${images && imageIds(value).length > 0 && html`<div class="rich-thumbs">
        ${String(value || '').split('\n').map(lineType).filter((t) => t.type === 'img').map((t) => html`
          <div class="rich-thumb">
            <${TextImage} id=${t.id} thumb />
            <div class="rich-thumb-ctl">
              <select aria-label="Tamanho da imagem" value=${t.size} onChange=${(e) => onInput(setImageOpts(value, t.id, { size: e.target.value }))}>
                ${IMG_SIZES.map(([v, l]) => html`<option value=${v}>${l}</option>`)}
              </select>
              <span class="rich-align">${IMG_ALIGNS.map(([v, icon, l]) => html`<button type="button" class=${'rich-btn' + (t.align === v ? ' on' : '')} title=${l} onClick=${() => onInput(setImageOpts(value, t.id, { align: v }))}>${icon}</button>`)}</span>
            </div>
          </div>`)}
        <span class="muted small">cada imagem aparece no texto como [imagem:…]; apague essa linha para tirar a imagem</span></div>`}
    </div>`;
}

export function go(path) {
  location.hash = path;
}

const FIRST_PAGE = 15; // itens visíveis em cada lista
const PAGE_STEP = 10; // "Mostrar mais"
/** Lista com 15 itens, "Mostrar mais" de 10 em 10 e "Mostrar menos". Devolve [itens visíveis, botões]. */
export function usePaged(items, resetKey) {
  const [n, setN] = useState(FIRST_PAGE);
  useEffect(() => setN(FIRST_PAGE), [resetKey]);
  const more = items.length - n;
  const buttons = more > 0 || n > FIRST_PAGE
    ? html`
      <div class="show-more">
        ${more > 0 && html`<button class="btn btn-sm btn-ghost" onClick=${() => setN(n + PAGE_STEP)}>Mostrar mais ${Math.min(PAGE_STEP, more)} (faltam ${more})</button>`}
        ${n > FIRST_PAGE && html`<button class="btn btn-sm btn-ghost" onClick=${() => setN(FIRST_PAGE)}>Mostrar menos</button>`}
      </div>`
    : null;
  return [items.slice(0, n), buttons];
}

/** Botãozinho ao lado do nome: copia o nome do paciente (para colar na busca da Nutrium). */
export const NUTRIUM_CONVERSATIONS = 'https://app.nutrium.com/professionals/conversations';

/** Copia o nome; se o navegador não deixar, mostra numa caixinha. */
function copyName(name) {
  return navigator.clipboard.writeText(name).catch(() => window.prompt('Copie o nome (Ctrl+C):', name));
}

/**
 * Ao lado do nome do paciente: ⧉ copia o nome; 💬 copia o nome e abre (ou volta para) a aba de conversas da Nutrium,
 * sempre a mesma aba — aí é só colar o nome na busca da Nutrium.
 */
// ---------- Perfil do paciente na Nutrium (botão 👤) ----------
// A Nutrium identifica o paciente por um número no endereço (…/patients/3293592/…). O número fica em patients.nutrium_id;
// a extensão (1.6+) aprende sozinha e, se ainda não souber, procura o paciente pela busca da Nutrium.
export const NUTRIUM_PROFILE = (id) => `https://app.nutrium.com/patients/${id}/information`;
export function nutriumIdFrom(text) {
  const t = String(text || '').trim();
  const m = t.match(/nutrium\.com\/(?:professionals\/)?patients\/(\d+)/i) || t.match(/^(\d{4,})$/);
  return m ? m[1] : null;
}
const learnable = () => !!document.documentElement.dataset.cnNutriumLearn;
export const saveNutriumId = (pid, v) => run(supabase.from('patients').update({ nutrium_id: v }).eq('id', pid));
/** Abre o perfil na aba "nutrium" (pela extensão quando ela sabe, para reaproveitar a aba da Nutrium). */
export function openNutriumProfile(id) {
  const url = NUTRIUM_PROFILE(id);
  if (document.documentElement.dataset.cnNutriumOpen) window.postMessage({ source: 'consultorio-nutri', type: 'nutrium-open', url }, location.origin);
  else window.open(url, 'nutrium');
}
// Resposta da extensão depois de achar o perfil: salva (mesmo que ela já tenha saído da tela) e avisa os botões.
window.addEventListener('message', (e) => {
  const d = e.data;
  if (e.source !== window || !d || d.source !== 'consultorio-nutri-ext' || d.type !== 'nutrium-id' || !d.pid || !d.id) return;
  saveNutriumId(d.pid, d.id).catch(() => {});
  window.dispatchEvent(new CustomEvent('cn-nutrium-id', { detail: { pid: d.pid, id: d.id } }));
});
function askExtension(name) {
  return new Promise((resolve) => {
    const req = Math.random().toString(36).slice(2);
    const on = (e) => {
      const d = e.data;
      if (e.source !== window || !d || d.source !== 'consultorio-nutri-ext' || d.type !== 'nutrium-found' || d.req !== req) return;
      window.removeEventListener('message', on); resolve(d.id || null);
    };
    window.addEventListener('message', on);
    window.postMessage({ source: 'consultorio-nutri', type: 'nutrium-find', name, req }, location.origin);
    setTimeout(() => { window.removeEventListener('message', on); resolve(null); }, 3000);
  });
}
const knownIds = new Map(); // paciente → número (para não perguntar de novo nesta sessão)
window.addEventListener('cn-nutrium-id', (e) => knownIds.set(e.detail.pid, e.detail.id));
function ProfileButton({ patient }) {
  const [busy, setBusy] = useState(false);
  async function open(e) {
    e.preventDefault(); e.stopPropagation();
    let v = knownIds.get(patient.id) || patient.nutrium_id || null;
    // Sem a extensão, a janela precisa abrir já no clique (o navegador bloqueia janela aberta depois de esperar).
    const pre = !v && !document.documentElement.dataset.cnNutriumOpen ? window.open('about:blank', 'nutrium') : null;
    setBusy(true);
    try {
      if (!v) { try { const [row] = await run(supabase.from('patients').select('nutrium_id').eq('id', patient.id)); v = row?.nutrium_id || null; } catch (_) {} }
      if (!v && learnable()) { v = await askExtension(patient.name); if (v) saveNutriumId(patient.id, v).catch(() => {}); }
      if (v) {
        knownIds.set(patient.id, v);
        if (pre) pre.location.href = NUTRIUM_PROFILE(v); else openNutriumProfile(v);
      } else if (learnable()) {
        // A extensão procura pela busca da Nutrium, abre o perfil e devolve o número (salvo pelo ouvinte acima).
        window.postMessage({ source: 'consultorio-nutri', type: 'nutrium-pair', name: patient.name, pid: patient.id }, location.origin);
      } else if (pre) {
        pre.location.href = 'https://app.nutrium.com/';
      }
    } finally { setBusy(false); }
  }
  return html`<button type="button" class=${'copy-name' + (busy ? ' ok' : '')} title="Abrir o perfil na Nutrium (aba Informações)" aria-label=${'Abrir o perfil de ' + patient.name + ' na Nutrium'} onClick=${open}>👤</button>`;
}

/** Etiqueta discreta de paciente particular (fora da Nutrium). */
export function ParticularTag() {
  return html`<span class="tag-particular" title="Paciente particular">particular</span>`;
}

export function CopyName({ name, nutrium = true, phone = null, patient = null }) {
  const wa = phone ? whatsappNumber(phone) : null; // botão do WhatsApp só quando passa o telefone (ficha do paciente)
  const [ok, setOk] = useState(null);
  const flash = (k) => { setOk(k); setTimeout(() => setOk(null), 1500); };
  async function copy(e) {
    e.preventDefault(); e.stopPropagation();
    await copyName(name);
    flash('copy');
  }
  async function openNutrium(e) {
    e.preventDefault(); e.stopPropagation();
    const copying = copyName(name); // começa a copiar antes de trocar de aba
    // Com a extensão instalada, ela abre o "Enviar mensagem" já com o paciente escolhido.
    if (document.documentElement.dataset.cnNutriumExt) window.postMessage({ source: 'consultorio-nutri', type: 'nutrium-send', name, subject: '', text: '' }, location.origin);
    else window.open(NUTRIUM_CONVERSATIONS, 'nutrium');
    await copying;
    flash('nutrium');
  }
  return html`${patient && patient.particular ? html`<${ParticularTag} />` : ''}<span class="name-tools">
    <button type="button" class=${'copy-name' + (ok === 'copy' ? ' ok' : '')} title=${'Copiar o nome: ' + name} aria-label=${'Copiar o nome de ' + name} onClick=${copy}>${ok === 'copy' ? '✓ copiado' : '⧉'}</button>
    ${nutrium && html`<button type="button" class=${'copy-name' + (ok === 'nutrium' ? ' ok' : '')} title=${'Copiar o nome e abrir as conversas da Nutrium (é só colar o nome na busca de lá)'} aria-label=${'Abrir a Nutrium para ' + name} onClick=${openNutrium}>${ok === 'nutrium' ? '✓ nome copiado' : '💬'}</button>`}
    ${patient && patient.id && html`<${ProfileButton} patient=${patient} />`}
    ${wa && html`<a class="copy-name" href=${'https://wa.me/' + wa} target="_blank" rel="noopener" title="Abrir a conversa no WhatsApp" aria-label=${'Abrir o WhatsApp de ' + name} onClick=${(e) => e.stopPropagation()}>📲</a>`}
  </span>`;
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const monthLabel = (ym) => `${MONTHS[Number(ym.slice(5, 7)) - 1]}/${ym.slice(2, 4)}`;
function monthsBetween(fromYM, toYM) {
  const out = [];
  let [y, m] = fromYM.split('-').map(Number);
  const [ty, tm] = toYM.split('-').map(Number);
  while (y < ty || (y === ty && m <= tm)) { out.push(`${y}-${String(m).padStart(2, '0')}`); m += 1; if (m > 12) { m = 1; y += 1; } }
  return out;
}
const lastDay = (ym) => { const [y, m] = ym.split('-').map(Number); return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; };

/**
 * Período das estatísticas: últimos 30 / 90 dias, um mês ou vários (de… até…) ou desde o início.
 * Devolve [{ from, to } (AAAA-MM-DD ou null), elemento]. firstISO: data mais antiga com dados (para a lista de meses).
 */
const MONTHS_FULL = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const monthFull = (ym) => { const n = MONTHS_FULL[Number(ym.slice(5, 7)) - 1]; return `${n[0].toUpperCase()}${n.slice(1)} de ${ym.slice(0, 4)}`; };
/**
 * (antigo seletor de período — hoje as estatísticas usam só o mês, ver usePeriod).
 * dados (activeMonths, "AAAA-MM"; sem a lista, todos os meses desde o primeiro registro), do mais recente ao mais antigo.
 */
const WEEKDAY_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const addDaysISO = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const addMonthsYM = (ym, n) => { const d = new Date(ym + '-15T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
/** "Hoje · qua 16/12", "Amanhã · qui 17/12", "seg 21/12". */
export function dayLabel(iso, today = todayISO()) {
  const w = WEEKDAY_SHORT[new Date(iso + 'T12:00:00Z').getUTCDay()];
  const dm = `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  const rel = iso === today ? 'Hoje' : iso === addDaysISO(today, 1) ? 'Amanhã' : iso === addDaysISO(today, -1) ? 'Ontem' : '';
  return rel ? `${rel} · ${w} ${dm}` : `${w} ${dm}`;
}

/** ‹ Rótulo › — anda um dia (kind 'date') ou um mês (kind 'month') com as setinhas; clicar no rótulo abre o
 *  calendário do próprio aparelho para pular direto. min/max limitam (ISO). */
export function Stepper({ kind = 'date', value, onChange, min = null, max = null, label, back = null }) {
  const ref = useRef(null);
  const step = (n) => {
    const v = kind === 'date' ? addDaysISO(value, n) : addMonthsYM(value, n);
    if ((min && v < min) || (max && v > max)) return;
    onChange(v);
  };
  const next = kind === 'date' ? addDaysISO(value, 1) : addMonthsYM(value, 1), prev = kind === 'date' ? addDaysISO(value, -1) : addMonthsYM(value, -1);
  const open = () => { const el = ref.current; if (!el) return; try { el.showPicker(); } catch { el.focus(); el.click(); } };
  // back = { text, to }: link pequeno embaixo (ex.: "voltar para hoje"), só quando estiver em outra data.
  return html`<span class="stepper-wrap"><span class="stepper">
    <button type="button" class="stepper-arrow" disabled=${min && prev < min} onClick=${() => step(-1)} aria-label=${kind === 'date' ? 'Dia anterior' : 'Mês anterior'} title=${kind === 'date' ? 'Dia anterior' : 'Mês anterior'}>‹</button>
    <button type="button" class="stepper-label" onClick=${open} title="Escolher no calendário">${label || (kind === 'date' ? dayLabel(value) : monthFull(value))}</button>
    <button type="button" class="stepper-arrow" disabled=${max && next > max} onClick=${() => step(1)} aria-label=${kind === 'date' ? 'Dia seguinte' : 'Mês seguinte'} title=${kind === 'date' ? 'Dia seguinte' : 'Mês seguinte'}>›</button>
    <input ref=${ref} class="stepper-input" type=${kind} value=${value} min=${min || undefined} max=${max || undefined} tabindex="-1" aria-hidden="true"
      onChange=${(e) => e.target.value && onChange(e.target.value)} />
  </span>${back && value !== back.to && html`<button type="button" class="link-btn stepper-back" onClick=${() => onChange(back.to)}>${back.text}</button>`}</span>`;
}

/** Abas só de texto (sem caixa): "Mês · Intervalo · Desde o início". */
export function TextTabs({ options, value, onChange }) {
  return html`<span class="text-tabs">${options.map(([k, l]) => html`<button type="button" class=${value === k ? 'on' : ''} onClick=${() => onChange(k)}>${l}</button>`)}</span>`;
}

/** ‹ Mês › 📅 — setinhas andam um mês; o 📅 abre o calendário do aparelho para pular para um mês distante.
 *  value/min/max no formato AAAA-MM. */
export function MonthPick({ value, onChange, min, max }) {
  const ref = useRef(null);
  const open = () => { const el = ref.current; if (!el) return; try { el.showPicker(); } catch { el.focus(); el.click(); } };
  const prev = addMonthsYM(value, -1), next = addMonthsYM(value, 1);
  return html`
    <div class="month-pick">
      <button class="btn btn-sm btn-ghost" aria-label="Mês anterior" disabled=${min && prev < min} onClick=${() => onChange(prev)}>‹</button>
      <strong>${monthFull(value)}</strong>
      <button class="btn btn-sm btn-ghost" aria-label="Mês seguinte" disabled=${max && next > max} onClick=${() => onChange(next)}>›</button>
      <button type="button" class="cal-btn" onClick=${open} title="Escolher outro mês no calendário" aria-label="Escolher outro mês no calendário">📅</button>
      <input ref=${ref} class="stepper-input" type="month" min=${min || undefined} max=${max || undefined} value=${value} tabindex="-1" aria-hidden="true"
        onChange=${(e) => e.target.value && onChange(e.target.value)} />
    </div>`;
}

/** Período das estatísticas: só por mês (abre no mês mais recente com envios). */
export function usePeriod(firstISO, today, activeMonths = null) {
  const curYM = today.slice(0, 7);
  const startYM = (firstISO || today).slice(0, 7) < curYM ? (firstISO || today).slice(0, 7) : curYM;
  const months = (activeMonths && activeMonths.length ? [...new Set(activeMonths)].sort() : [curYM]).reverse();
  const [ym, setYm] = useState(null);
  const chosen = ym || months[0] || curYM;
  const range = { from: `${chosen}-01`, to: lastDay(chosen) };
  const el = html`<${MonthPick} value=${chosen} onChange=${setYm} min=${startYM} max=${curYM} />`;
  return [range, el, chosen];
}

// ---------------------------------------------------------------- números que "correm"

const reduceMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Valor que desliza do número anterior até o novo (começa do zero na primeira vez). */
export function useTween(target, ms = 850) {
  const [v, setV] = useState(0);
  const cur = useRef(0);
  useEffect(() => {
    if (target == null || Number.isNaN(target)) return;
    if (reduceMotion()) { cur.current = target; setV(target); return; }
    const start = cur.current, t0 = performance.now();
    let raf;
    const tick = (t) => {
      const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3);
      cur.current = start + (target - start) * e;
      setV(cur.current);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return v;
}

/** Número inteiro que conta até o valor (ex.: 0 → 12). value null mostra o fallback. */
export function CountUp({ value, suffix = '', fallback = '–' }) {
  const v = useTween(value);
  if (value == null) return fallback;
  return html`<span class="count-up">${Math.round(v).toLocaleString('pt-BR')}${suffix}</span>`;
}
