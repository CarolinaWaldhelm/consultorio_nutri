// Pedido de exames: folha separada (PDF pela impressão do navegador) com o cabeçalho da nutricionista, o nome do
// paciente, a data, o texto pronto de exames e, no final, o espaço para a assinatura.
// O pedido fica anotado na consulta (anamnesis.pedido_exames = { at, title }), com "Desfazer"; nos retornos aparece
// a data do último pedido.
import { html, render, useEffect, useState } from '../lib/preact.js';
import { supabase, run } from '../lib/db.js';
import { fmtDate, todayISO, daysBetween, norm } from '../lib/util.js';
import { RichText, lineType } from '../lib/richtext.js';
import { Modal, AutoText } from './common.js';
import { loadTextImages, imageIds } from '../lib/textimages.js';

const BRAND_KEYS = ['report_logo', 'report_name', 'report_title', 'report_crn', 'report_instagram', 'report_contact', 'signature_stamp'];

/** Texto pronto de pedido de exames: tem "exame" no título. */
export const isExamTitle = (title) => norm(title || '').includes('exame');

/** Textos prontos de exames (título com "exame"); se algum estiver ativo na aba Textos prontos, só os ativos.
 *  Os da aba Textos prontos vêm primeiro. */
async function examTexts() {
  const rows = (await run(supabase.from('recommendations').select('*').order('title'))).filter((r) => isExamTitle(r.title));
  const on = rows.filter((r) => r.kind === 'texto' && r.doc_active);
  return (on.length ? on : rows)
    .sort((a, b) => (a.kind === 'texto' ? 0 : 1) - (b.kind === 'texto' ? 0 : 1) || a.title.localeCompare(b.title));
}

function ExamSheet({ brand, patient, text, date, kicker = 'Pedido de exames', plain = false }) {
  const meta = [brand.report_title, brand.report_crn && `CRN ${brand.report_crn}`].filter(Boolean).join(' · ');
  const contact = [brand.report_instagram, brand.report_contact].filter(Boolean).join(' · ');
  return html`
    <div class="rpt exreq">
      <header class="rpt-head">
        ${brand.report_logo && html`<img class="rpt-logo" src=${brand.report_logo} alt="" />`}
        <div class="rpt-head-text">
          <div class="rpt-kicker">${kicker}</div>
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
        if (plain || !first || !last) return html`<div class=${'exreq-body' + (plain ? ' exreq-rx' : '')}><${RichText} text=${text} /></div>`;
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
      <div class=${'exreq-sign' + (brand.signature_stamp ? ' with-stamp' : '')}>
        ${brand.signature_stamp && html`<img class="exreq-stamp" src=${brand.signature_stamp} alt="" />`}
        <div class="exreq-line"></div>
        <div class="exreq-sign-name">${brand.report_name || 'Assinatura'}</div>
        ${meta && html`<div class="exreq-sign-meta">${meta}</div>`}
        ${contact && html`<div class="exreq-sign-meta">${contact}</div>`}
      </div>
    </div>`;
}

/** Abre a impressão da folha do pedido (o navegador oferece "Salvar como PDF"). */
export async function printExamRequest({ patient, text, date = todayISO() }) {
  return printDocument({ patient, text, date, kicker: 'Pedido de exames' });
}

/** Folha avulsa com o mesmo cabeçalho e assinatura do pedido de exames (usada também na Prescrição). */
export async function printDocument({ patient, text, date = todayISO(), kicker, plain = false }) {
  const rows = await run(supabase.from('app_settings').select('*').in('key', BRAND_KEYS)).catch(() => []);
  const brand = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  try { await loadTextImages(imageIds(text)); } catch (_) { /* sem as imagens */ }
  const style = document.createElement('style');
  style.textContent = '@page { size: A4; margin: 0; }';
  document.head.appendChild(style);
  const oldTitle = document.title;
  document.title = `${kicker} - ${patient.name} - ${fmtDate(date).replace(/\//g, '-')}`;
  let root = document.getElementById('print-root');
  if (!root) { root = document.createElement('div'); root.id = 'print-root'; document.body.appendChild(root); }
  document.body.classList.add('printing');
  render(html`<${ExamSheet} brand=${brand} patient=${patient} text=${text} date=${date} kicker=${kicker} plain=${plain} />`, root);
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

/** Situação do pedido de exames de uma consulta: null, { pending: true, markedAt, note } ou { at, text, … } (feito). */
export const examState = (c) => c?.anamnesis?.pedido_exames || null;
export const isExamPending = (c) => !!examState(c)?.pending;

/** Salva o pedido de exames numa consulta (fora do painel: tela inicial e topo da ficha). Devolve a consulta atualizada. */
export async function saveExamState(consultation, value) {
  const anamnesis = { ...(consultation.anamnesis || {}), pedido_exames: value };
  await run(supabase.from('consultations').update({ anamnesis }).eq('id', consultation.id));
  return { ...consultation, anamnesis };
}

/**
 * Fazer o pedido (janela das caixinhas → PDF) a partir de uma pendência. Usado no painel, na tela inicial e na ficha.
 * onSaved(valor) recebe o pedido feito para salvar onde for.
 */
export function ExamRequestFlow({ patient, consultation, note = '', onClose, onSaved, startMode = 'exames' }) {
  const [texts, setTexts] = useState(null);
  const [pick, setPick] = useState('');
  const [error, setError] = useState(null);
  useEffect(() => { examTexts().then((t) => { setTexts(t); setPick(t[0]?.id || ''); }).catch((e) => { setTexts([]); setError(e); }); }, []);
  const chosen = (texts || []).find((t) => t.id === pick) || (texts || [])[0];
  async function make(text) {
    const date = consultation?.date || todayISO();
    await onSaved({ at: date, title: chosen.title, textId: chosen.id, text, note: note || undefined });
    await printExamRequest({ patient, text, date });
    onClose();
  }
  if (!texts) return null;
  if (!chosen && startMode === 'encaminhamento') return html`<${Modal} title=${'Encaminhamento — ' + patient.name} onClose=${onClose} wide><${ReferralForm} patient=${patient} onClose=${onClose} /><//>`;
  if (!chosen) return html`<${Modal} title="Pedido de exames" onClose=${onClose}>
    <p>Crie em <a href="#/textos" onClick=${onClose}>Textos prontos</a> um texto com “exames” no título (o seu pedido de exames padrão).</p>
    ${error && html`<p class="text-warn small">${error.message || String(error)}</p>`}<//>`;
  return html`<${ExamPicker} key=${chosen.id} patient=${patient} text=${chosen.body} note=${note} texts=${texts} pick=${chosen.id} onPick=${setPick} onClose=${onClose} onDone=${make} startMode=${startMode} />`;
}

/**
 * Bloco no painel de anotações: "📌 Pedir exames depois" (marca a pendência, com um lembrete opcional) ou "Fazer agora";
 * pendente: fazer ou desfazer; feito: imprimir de novo ou desfazer. Mostra a data do último pedido de outra consulta.
 */
export function ExamRequestBlock({ consultation, patient, previous, onChange, obs = null }) {
  const mine = examState(consultation);
  const [note, setNote] = useState('');
  const [doing, setDoing] = useState(false);
  const [referring, setReferring] = useState(false);
  const pending = !!mine?.pending;
  const done = mine && !pending;

  function markLater() { onChange({ pending: true, markedAt: consultation.date || todayISO(), note: note.trim() || undefined }); setNote(''); }
  async function again() { if (mine.text) await printExamRequest({ patient, text: mine.text, date: mine.at }); }
  function undo() {
    const msg = pending ? 'Tirar a pendência do pedido de exames desta consulta?' : 'Desfazer o pedido de exames desta consulta? (O PDF que você já salvou não é apagado.)';
    if (confirm(msg)) onChange(null);
  }

  return html`
    <div class="field exreq-block">
      <span class="field-label">🧪 Pedido de exames</span>
      ${previous && html`<div class="muted small">Último pedido: <strong>${fmtDate(previous)}</strong> (há ${daysBetween(previous, todayISO())} dias)</div>`}
      ${!previous && !mine && html`<div class="muted small">Nenhum pedido de exames anotado ainda.</div>`}
      ${done && html`<div class="exreq-done">
          <span class="badge badge-green">✓ Pedido feito em ${fmtDate(mine.at)}</span>
          <button type="button" class="btn btn-sm" onClick=${again} disabled=${!mine.text}>🖨️ Imprimir de novo</button>
          <button type="button" class="btn btn-sm btn-ghost" onClick=${undo}>Desfazer</button>
        </div>`}
      ${pending && html`<div class="exreq-done">
          <span class="badge badge-warn">📌 Pendente: fazer o pedido depois</span>
          ${mine.note && html`<span class="small">Lembrete: <strong>${mine.note}</strong></span>`}
          <button type="button" class="btn btn-sm btn-primary" onClick=${() => setDoing(true)}>🧪 Fazer pedido agora</button>
          <button type="button" class="btn btn-sm btn-ghost" onClick=${undo}>Desfazer</button>
        </div>`}
      ${!mine && html`<div class="exreq-done">
          <button type="button" class="btn btn-sm btn-primary" onClick=${markLater} title="Só marca a pendência; o pedido você faz depois (aparece na tela inicial e na ficha)">📌 Pedir exames depois</button>
          <input class="exreq-note" value=${note} onInput=${(e) => setNote(e.target.value)} placeholder="lembrete (opcional): ex.: incluir B9 e zinco" onKeyDown=${(e) => e.key === 'Enter' && (e.preventDefault(), markLater())} />
          <button type="button" class="btn btn-sm" onClick=${() => setDoing(true)}>🧪 Fazer agora</button>
        </div>`}
      ${obs && html`<label class="exreq-obs"><span class="small muted">Observações</span>
        <${AutoText} rows=${2} value=${obs.value} onInput=${obs.onInput} placeholder="Ex.: vai mandar os exames pelo WhatsApp; faz os exames semana que vem" /></label>`}
      <div class="exreq-ref"><button type="button" class="btn btn-sm btn-ghost" onClick=${() => setReferring(true)} title="Mesma folha do pedido de exames, com o seu carimbo">🩺 Encaminhamento médico</button></div>
      ${doing && html`<${ExamRequestFlow} patient=${patient} consultation=${consultation} note=${mine?.note || note} onClose=${() => setDoing(false)} onSaved=${(v) => onChange(v)} />`}
      ${referring && html`<${ExamRequestFlow} startMode="encaminhamento" patient=${patient} consultation=${consultation} onClose=${() => setReferring(false)} onSaved=${(v) => onChange(v)} />`}
    </div>`;
}

/** Tela inicial: pedidos de exames marcados para fazer depois. */
export function PendingExams({ patients }) {
  const [list, setList] = useState(null);
  const [doing, setDoing] = useState(null);
  const load = () => run(supabase.from('consultations').select('id, patient_id, date, anamnesis'))
    .then((rows) => setList(rows.filter(isExamPending).sort((a, b) => a.date.localeCompare(b.date))))
    .catch(() => setList([]));
  useEffect(() => { load(); }, []);
  if (!list || !list.length || !patients) return null;
  const byId = new Map(patients.map((p) => [p.id, p]));
  return html`
    <section class="card pending-exams">
      <h2 class="card-title">🧪 Pedidos de exames pendentes <span class="muted small">(${list.length})</span></h2>
      <ul class="pe-list">
        ${list.map((c) => { const p = byId.get(c.patient_id) || { id: c.patient_id, name: '—' }; const st = examState(c); return html`
          <li>
            <div><a href=${'#/paciente/' + p.id}>${p.name}</a> <span class="muted small">· consulta ${fmtDate(c.date)}</span></div>
            ${st.note && html`<div class="small">📝 ${st.note}</div>`}
            <button class="btn btn-sm btn-primary" onClick=${() => setDoing(c)}>Fazer pedido</button>
          </li>`; })}
      </ul>
      ${doing && html`<${ExamRequestFlow} patient=${byId.get(doing.patient_id) || { name: '' }} consultation=${doing} note=${examState(doing)?.note || ''}
        onClose=${() => { setDoing(null); load(); }} onSaved=${(v) => saveExamState(doing, v)} />`}
    </section>`;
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

function ExamPicker({ patient, text, onClose, onDone, note = '', texts = [], pick = '', onPick = () => {}, startMode = 'exames' }) {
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
  // Botão no topo: alterna entre o pedido de exames e o encaminhamento médico (mesma folha, com carimbo).
  const [mode, setMode] = useState(startMode);
  const switcher = html`<div class="exreq-mode">
    <button type="button" class=${mode === 'exames' ? 'on' : ''} onClick=${() => setMode('exames')}>🧪 Pedido de exames</button>
    <button type="button" class=${mode === 'encaminhamento' ? 'on' : ''} onClick=${() => setMode('encaminhamento')}>🩺 Encaminhamento médico</button>
  </div>`;
  if (mode === 'encaminhamento') return html`<${Modal} title=${'Encaminhamento — ' + patient.name} onClose=${onClose} wide>${switcher}<${ReferralForm} patient=${patient} onClose=${onClose} /><//>`;
  return html`
    <${Modal} title=${'Pedido de exames — ' + patient.name} onClose=${onClose} wide>
      ${switcher}
      <p class="muted small" style="margin-top:0">Desmarque o que este paciente não precisa e acrescente os extras. O pedido padrão (Textos prontos) não muda.</p>
      ${note && html`<div class="alert small">📝 Seu lembrete da consulta: <strong>${note}</strong></div>`}
      ${texts.length > 1 && html`<label class="field"><span class="field-label">Pedido padrão</span><select value=${pick} onChange=${(e) => onPick(e.target.value)}>${texts.map((t) => html`<option value=${t.id}>${t.title}</option>`)}</select></label>`}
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

/** Texto do encaminhamento: profissional, motivo e observações (o artigo segue o sexo cadastrado). */
export function referralText({ patient, to, reason, extra = '' }) {
  const art = patient.sex === 'M' ? 'o paciente' : patient.sex === 'F' ? 'a paciente' : 'o(a) paciente';
  return [
    `Encaminho ${art} **${patient.name}** para avaliação e acompanhamento com **${to.trim() || '__________'}**.`,
    '',
    '## Motivo do encaminhamento',
    reason.trim() || '__________',
    ...(extra.trim() ? ['', '## Observações', extra.trim()] : []),
    '',
    'Agradeço a atenção e fico à disposição para trocarmos informações sobre o caso.',
  ].join('\n');
}

/** Encaminhamento médico: para quem, motivo e observações; sai na mesma folha do pedido de exames, com o carimbo. */
function ReferralForm({ patient, onClose }) {
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const [extra, setExtra] = useState('');
  const [date, setDate] = useState(todayISO());
  const text = referralText({ patient, to, reason, extra });
  async function go() { await printDocument({ patient, text, date, kicker: 'Encaminhamento', plain: true }); onClose(); }
  return html`
    <p class="muted small" style="margin-top:0">Sai na mesma folha do pedido de exames (cabeçalho, assinatura e carimbo), com o título “Encaminhamento”.</p>
    <label class="field"><span class="field-label">Encaminhar para (profissional ou especialidade)</span>
      <input value=${to} onInput=${(e) => setTo(e.target.value)} placeholder="Ex.: Endocrinologista · Dra. Fulana (CRM 00000)" /></label>
    <label class="field"><span class="field-label">Motivo do encaminhamento</span>
      <textarea rows="4" value=${reason} onInput=${(e) => setReason(e.target.value)} placeholder="Ex.: avaliar glicemia de jejum alterada (112 mg/dL) e possível resistência à insulina"></textarea></label>
    <label class="field"><span class="field-label">Observações (opcional)</span>
      <textarea rows="2" value=${extra} onInput=${(e) => setExtra(e.target.value)} placeholder="Ex.: em uso de Mounjaro 5 mg desde outubro"></textarea></label>
    <label class="field" style="max-width:200px"><span class="field-label">Data</span><input type="date" value=${date} onInput=${(e) => setDate(e.target.value)} /></label>
    <details class="exreq-preview" open><summary>Ver como fica a folha</summary><${RichText} text=${text} /></details>
    <div class="actions">
      <button class="btn" onClick=${onClose}>Cancelar</button>
      <button class="btn btn-primary" disabled=${!to.trim() || !reason.trim()} onClick=${go}>🖨️ Gerar PDF</button>
    </div>`;
}
