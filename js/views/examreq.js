// Pedido de exames: folha separada (PDF pela impressão do navegador) com o cabeçalho da nutricionista, o nome do
// paciente, a data, o texto pronto de exames e, no final, o espaço para a assinatura.
// O pedido fica anotado na consulta (anamnesis.pedido_exames = { at, title }), com "Desfazer"; nos retornos aparece
// a data do último pedido.
import { html, render, useEffect, useState } from '../lib/preact.js';
import { supabase, run } from '../lib/db.js';
import { fmtDate, todayISO, daysBetween, norm } from '../lib/util.js';
import { RichText } from '../lib/richtext.js';
import { loadTextImages, imageIds } from '../lib/textimages.js';

const BRAND_KEYS = ['report_logo', 'report_name', 'report_title', 'report_crn', 'report_instagram', 'report_contact'];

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
      <div class="exreq-body"><${RichText} text=${text} /></div>
      <div class="exreq-sign">
        <div class="exreq-line"></div>
        <div class="exreq-sign-name">${brand.report_name || 'Assinatura'}</div>
        ${meta && html`<div class="exreq-sign-meta">${meta}</div>`}
        ${contact && html`<div class="exreq-sign-meta">${contact}</div>`}
      </div>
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

  async function make() {
    if (!chosen) return;
    setBusy(true);
    const date = consultation.date || todayISO();
    onChange({ at: date, title: chosen.title, textId: chosen.id });
    try { await printExamRequest({ patient, text: chosen.body, date }); } finally { setBusy(false); }
  }
  async function again() {
    if (!chosen) return;
    await printExamRequest({ patient, text: chosen.body, date: mine.at });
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
            <button type="button" class="btn btn-sm" onClick=${again} disabled=${!chosen}>🖨️ Imprimir de novo</button>
            <button type="button" class="btn btn-sm btn-ghost" onClick=${undo}>Desfazer</button>
          </div>`
        : texts && texts.length === 0
          ? html`<div class="muted small">Crie em <a href="#/textos">Textos prontos</a> um texto com “exames” no título (o seu pedido de exames) para usar este botão.</div>`
          : html`<div class="exreq-done">
              ${texts && texts.length > 1 && html`<select value=${pick} onChange=${(e) => setPick(e.target.value)} aria-label="Qual pedido de exames">
                ${texts.map((t) => html`<option value=${t.id}>${t.title}</option>`)}</select>`}
              <button type="button" class="btn btn-sm btn-primary" disabled=${!chosen || busy} onClick=${make}>🧪 Novo pedido de exames</button>
              <span class="muted small">abre a folha para imprimir ou salvar em PDF, com espaço para a sua assinatura</span>
            </div>`}
      ${error && html`<div class="text-warn small">${error.message || String(error)}</div>`}
    </div>`;
}
