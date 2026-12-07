// Pedido de exames: folha separada (PDF pela impressão do navegador) com o cabeçalho da nutricionista, o nome do
// paciente, a data, o texto pronto de exames e, no final, o espaço para a assinatura.
// O pedido fica anotado na consulta (anamnesis.pedido_exames = { at, title }), com "Desfazer"; nos retornos aparece
// a data do último pedido.
import { html, render, useEffect, useState } from '../lib/preact.js';
import { supabase, run } from '../lib/db.js';
import { fmtDate, todayISO, daysBetween, norm } from '../lib/util.js';
import { RichText, lineType } from '../lib/richtext.js';
import { Modal } from './common.js';
import { loadTextImages, imageIds } from '../lib/textimages.js';

const BRAND_KEYS = ['report_logo', 'report_name', 'report_title', 'report_crn', 'report_instagram', 'report_contact', 'signature_stamp'];

/** Textos prontos de exames (título com "exame"); os da aba Textos prontos vêm primeiro. */
async function examTexts() {
  const rows = await run(supabase.from('recommendations').select('id, kind, title, body').order('title'));
  return rows.filter((r) => norm(r.title).includes('exame'))
    .sort((a, b) => (a.kind === 'texto' ? 0 : 1) - (b.kind === 'texto' ? 0 : 1) || a.title.localeCompare(b.title));
}

function ExamSheet({ brand, patient, text, date }) {
  const meta = [brand.report_title, brand.report_crn && `CRN ${brand.report_crn}`].filter(Boolean).join(' · ');
  const contact = [brand.report_instagram, brand.report_contact].filter(Boolean).join(' · ');
  return html`
    <div class="rpt exreq">
      <header class="rpt-head">
        ${brand.report_logo && html`<img class="rpt-logo" src=${brand.report_logo} alt="" />`}
        <div class="rpt-head-text">
          <div class="rpt-kicker">Pedido de exames</div>
          <h1 class="rpt-name">${patient.name}</h1>
          <div class="rpt-meta">Data: ${fmtDate(date)}</div>
        </div>
      </header>
      ${(() => {
        // A lista de exames (do primeiro grupo ao último exame) vai em duas colunas: cabe numa folha só.
        const lines = String(text || '').split('\n');
        const parsed = parseExamText(text);
        const first = parsed.find((x) => x.kind === 'group' || x.kind === 'item');
        const last = [...parsed].reverse().find((x) => x.kind === 'item');
        if (!first || !last) return html`<div class="exreq-body"><${RichText} text=${text} /></div>`;
        return html`<div class="exreq-body">
          <${RichText} text=${lines.slice(0, first.i).join('\n')} />
          <div class="exreq-cols">${(() => {
            // Cada grupo (nome + exames) num bloco só, para não ficar dividido entre as colunas.
            const starts = parsed.filter((x) => x.i >= first.i && x.i <= last.i && x.kind === 'group').map((x) => x.i);
            const cuts = [first.i, ...starts.filter((i) => i > first.i), last.i + 1];
            return cuts.slice(0, -1).map((a, k) => html`<div class="exreq-g"><${RichText} text=${lines.slice(a, cuts[k + 1]).join('\n').trim()} /></div>`);
          })()}</div>
          <${RichText} text=${lines.slice(last.i + 1).join('\n')} />
        </div>`;
      })()}
      ${brand.signature_stamp
        // Carimbo e assinatura enviados em Configurações (já trazem nome e CRN).
        ? html`<div class="exreq-sign exreq-sign-stamp"><img class="exreq-stamp" src=${brand.signature_stamp} alt="" /></div>`
        : html`<div class="exreq-sign">
            <div class="exreq-line"></div>
            <div class="exreq-sign-name">${brand.report_name || 'Assinatura'}</div>
            ${meta && html`<div class="exreq-sign-meta">${meta}</div>`}
            ${contact && html`<div class="exreq-sign-meta">${contact}</div>`}
          </div>`}
    </div>`;
}

/** Abre a impressão da folha do pedido (o navegador oferece "Salvar como PDF"). */
export async function printExamRequest({ patient, text, date = todayISO() }) {
  const rows = await run(supabase.from('app_settings').select('*').in('key', BRAND_KEYS)).catch(() => []);
  const brand = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  try { await loadTextImages(imageIds(text)); } catch (_) { /* sem as imagens */ }
  const style = document.createElement('style');
  style.textContent = '@page { size: A4; margin: 0; }';
  document.head.appendChild(style);
  const oldTitle = document.title;
  document.title = `Pedido de exames - ${patient.name} - ${fmtDate(date).replace(/\//g, '-')}`;
  let root = document.getElementById('print-root');
  if (!root) { root = document.createElement('div'); root.id = 'print-root'; document.body.appendChild(root); }
  document.body.classList.add('printing');
  render(html`<${ExamSheet} brand=${brand} patient=${patient} text=${text} date=${date} />`, root);
  const done = () => {
    document.body.classList.remove('printing');
    render(null, root);
    style.remove();
    document.title = oldTitle;
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  setTimeout(() => window.print(), 600);
}

/**
 * Bloco no painel de anotações: botão "Novo pedido de exames" (ou o pedido desta consulta, com imprimir de novo e
 * desfazer) e a data do último pedido feito em outra consulta.
 */
export function ExamRequestBlock({ consultation, patient, previous, onChange }) {
  const mine = consultation.anamnesis?.pedido_exames || null;
  const [texts, setTexts] = useState(null);
  const [pick, setPick] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { examTexts().then((t) => { setTexts(t); setPick(t[0]?.id || ''); }).catch((e) => { setTexts([]); setError(e); }); }, []);
  const chosen = (texts || []).find((t) => t.id === (mine?.textId || pick)) || (texts || [])[0];

  const [editing, setEditing] = useState(false);
  // Gera a folha com o texto ajustado para este paciente (o padrão em Textos prontos não muda).
  async function make(text) {
    setEditing(false);
    setBusy(true);
    const date = consultation.date || todayISO();
    onChange({ at: date, title: chosen.title, textId: chosen.id, text });
    try { await printExamRequest({ patient, text, date }); } finally { setBusy(false); }
  }
  async function again() {
    const text = mine.text || chosen?.body;
    if (text) await printExamRequest({ patient, text, date: mine.at });
  }
  function undo() {
    if (confirm('Desfazer o pedido de exames desta consulta? (O PDF que você já salvou não é apagado.)')) onChange(null);
  }

  return html`
    <div class="field exreq-block">
      <span class="field-label">🧪 Pedido de exames</span>
      ${previous && html`<div class="muted small">Último pedido: <strong>${fmtDate(previous)}</strong> (há ${daysBetween(previous, todayISO())} dias)</div>`}
      ${!previous && !mine && html`<div class="muted small">Nenhum pedido de exames anotado ainda.</div>`}
      ${mine
        ? html`<div class="exreq-done">
            <span class="badge badge-green">✓ Pedido feito em ${fmtDate(mine.at)}</span>
            <button type="button" class="btn btn-sm" onClick=${again} disabled=${!mine.text && !chosen}>🖨️ Imprimir de novo</button>
            <button type="button" class="btn btn-sm btn-ghost" onClick=${undo}>Desfazer</button>
          </div>`
        : texts && texts.length === 0
          ? html`<div class="muted small">Crie em <a href="#/textos">Textos prontos</a> um texto com “exames” no título (o seu pedido de exames) para usar este botão.</div>`
          : html`<div class="exreq-done">
              ${texts && texts.length > 1 && html`<select value=${pick} onChange=${(e) => setPick(e.target.value)} aria-label="Qual pedido de exames">
                ${texts.map((t) => html`<option value=${t.id}>${t.title}</option>`)}</select>`}
              <button type="button" class="btn btn-sm btn-primary" disabled=${!chosen || busy} onClick=${() => setEditing(true)}>🧪 Novo pedido de exames</button>
              <span class="muted small">abre a folha para imprimir ou salvar em PDF, com espaço para a sua assinatura</span>
            </div>`}
      ${error && html`<div class="text-warn small">${error.message || String(error)}</div>`}
      ${editing && chosen && html`<${ExamPicker} patient=${patient} text=${chosen.body} onClose=${() => setEditing(false)} onDone=${make} />`}
    </div>`;
}

/**
 * Lê o pedido padrão: exames (tópicos), grupos (linha que termina em ":" — ou um subtítulo — seguida de exames) e a
 * linha "Indicação clínica:". Devolve [{ i, kind: 'item'|'group'|'indic'|'fixed'|'blank', text, group }].
 */
const INDIC = /^\s*\**\s*indica[çc][ãa]o cl[íi]nica\s*\**\s*:\s*\**\s*(.*)$/i;
export const DEFAULT_INDICATION = 'Avaliação e acompanhamento nutricional';
export function parseExamText(base) {
  const lines = String(base || '').split('\n');
  const nextFilled = (i) => { for (let j = i + 1; j < lines.length; j++) if (lines[j].trim()) return lines[j]; return ''; };
  let group = null;
  return lines.map((l, i) => {
    const t = lineType(l);
    if (!l.trim()) return { i, kind: 'blank', text: '' };
    if (INDIC.test(l)) { group = null; return { i, kind: 'indic', text: INDIC.exec(l)[1].replace(/\*\*/g, '').trim() }; }
    if (t.type === 'li') return { i, kind: 'item', text: t.text.replace(/\*\*/g, ''), group };
    const isHead = (/:\s*\**\s*$/.test(l) || t.type[0] === 'h') && lineType(nextFilled(i)).type === 'li';
    if (isHead) { group = i; return { i, kind: 'group', text: t.text.replace(/\*\*/g, '').replace(/:\s*$/, '') }; }
    group = null;
    return { i, kind: 'fixed', text: l };
  });
}

/**
 * Monta o texto final: tira os exames desmarcados (e o grupo que ficar vazio), troca a indicação clínica pelo texto
 * digitado e põe os extras num grupo "Outros:" logo depois do último exame.
 */
export function buildExamText(base, checked, extras, indication = DEFAULT_INDICATION) {
  const lines = String(base || '').split('\n');
  const parsed = parseExamText(base);
  const extraLines = String(extras || '').split('\n').map((l) => l.trim()).filter(Boolean)
    .map((l) => (lineType(l).type === 'li' ? l : `- ${l}`));
  const groupOn = (g) => parsed.some((x) => x.kind === 'item' && x.group === g && checked[x.i]);
  let lastItem = -1;
  parsed.forEach((x) => { if (x.kind === 'item') lastItem = x.i; });
  const out = [];
  parsed.forEach((x) => {
    const l = lines[x.i];
    if (x.kind === 'indic') out.push(`**Indicação clínica:** ${String(indication || '').trim() || DEFAULT_INDICATION}`);
    else if (x.kind === 'item') { if (checked[x.i]) out.push(l); }
    else if (x.kind === 'group') { if (groupOn(x.i)) out.push(lineType(l).type[0] === 'h' || /\*\*/.test(l) ? l : `**${l.trim()}**`); } // nome do grupo em negrito
    else out.push(l);
    if (x.i === lastItem && extraLines.length) out.push('', '**Outros:**', ...extraLines);
  });
  if (lastItem < 0 && extraLines.length) out.push('', '**Outros:**', ...extraLines);
  // Grupos que sumiram deixam linhas em branco seguidas: fica no máximo uma.
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function ExamPicker({ patient, text, onClose, onDone }) {
  const parsed = parseExamText(text);
  const items = parsed.filter((x) => x.kind === 'item');
  const indicLine = parsed.find((x) => x.kind === 'indic');
  const [checked, setChecked] = useState(() => Object.fromEntries(items.map((x) => [x.i, true])));
  const [extras, setExtras] = useState('');
  const startIndic = indicLine && indicLine.text && !/campo edit[áa]vel/i.test(indicLine.text) ? indicLine.text.replace(/^\(|\)$/g, '') : DEFAULT_INDICATION;
  const [indication, setIndication] = useState(startIndic);
  const nOn = items.filter((x) => checked[x.i]).length;
  const setMany = (list, v) => setChecked((c) => ({ ...c, ...Object.fromEntries(list.map((x) => [x.i, v])) }));
  const final = buildExamText(text, checked, extras, indication);
  // Grupos (com os exames de cada um) e exames soltos, na ordem do texto.
  const blocks = [];
  for (const x of parsed) {
    if (x.kind === 'group') blocks.push({ group: x, items: items.filter((y) => y.group === x.i) });
    else if (x.kind === 'item' && x.group == null) blocks.push({ group: null, items: [x] });
  }
  const groupBox = (g, list) => {
    const on = list.filter((y) => checked[y.i]).length;
    return html`<label class="exreq-group">
      <input type="checkbox" checked=${on === list.length} ref=${(el) => { if (el) el.indeterminate = on > 0 && on < list.length; }}
        onChange=${() => setMany(list, on !== list.length)} /> ${g.text} <span class="muted small">(${on}/${list.length})</span></label>`;
  };
  return html`
    <${Modal} title=${'Pedido de exames — ' + patient.name} onClose=${onClose} wide>
      <p class="muted small" style="margin-top:0">Desmarque o que este paciente não precisa e acrescente os extras. O pedido padrão (Textos prontos) não muda.</p>
      ${indicLine && html`<label class="field" style="margin-bottom:8px"><span class="field-label">Indicação clínica</span>
        <input value=${indication} onInput=${(e) => setIndication(e.target.value)} placeholder=${DEFAULT_INDICATION} /></label>`}
      ${items.length === 0
        ? html`<p class="alert small">O pedido padrão não tem exames em tópicos. Para virar caixinhas, escreva cada exame numa linha começando com “- ” (ou use o botão “• Tópicos”) lá em Textos prontos. Por enquanto, use os extras abaixo.</p>`
        : html`<div class="exreq-picker-head"><strong>${nOn}</strong> de ${items.length} exames marcados
            <button type="button" class="link-btn" onClick=${() => setMany(items, true)}>marcar todos</button>
            <button type="button" class="link-btn" onClick=${() => setMany(items, false)}>desmarcar todos</button></div>
          <div class="exreq-picker">
            ${blocks.map((b) => html`<div class="exreq-gbox">
              ${b.group && groupBox(b.group, b.items)}
              ${b.items.map((x) => html`<label class=${'exreq-item' + (checked[x.i] ? ' on' : '') + (b.group ? ' in-group' : '')}><input type="checkbox" checked=${!!checked[x.i]} onChange=${() => setChecked({ ...checked, [x.i]: !checked[x.i] })} /> ${x.text}</label>`)}
            </div>`)}
          </div>`}
      <label class="field">
        <span class="field-label">Outros exames (um por linha)</span>
        <textarea rows="3" value=${extras} onInput=${(e) => setExtras(e.target.value)} placeholder="Ex.: Vitamina B9 (ácido fólico)"></textarea>
        <span class="field-hint">Entram na folha no grupo “Outros”, depois do último exame.</span>
      </label>
      <details class="exreq-preview"><summary>Ver como fica a folha</summary><${RichText} text=${final} /></details>
      <div class="actions">
        <button class="btn" onClick=${onClose}>Cancelar</button>
        <button class="btn btn-primary" onClick=${() => onDone(final)}>🖨️ Gerar PDF</button>
      </div>
    <//>`;
}
