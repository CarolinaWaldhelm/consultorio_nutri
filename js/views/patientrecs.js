// Lateral esquerda da ficha: as recomendações ativas (aba Recomendações) com um botão liga/desliga para este
// paciente. As ligadas vão para o relatório em PDF.
import { html, useState, useMemo } from '../lib/preact.js';
import { supabase, run } from '../lib/db.js';
import { norm } from '../lib/util.js';
import { deliverNutrium } from '../lib/nutriumext.js';
import { todayISO } from '../lib/util.js';
import { Modal, Field, AutoText } from './common.js';
import { printDocument } from './examreq.js';

const PANEL = {
  recomendacao: { title: '💬 Recomendações', hint: 'Ligue as que valem para este paciente: elas vão para o relatório em PDF.', empty: 'Nenhuma recomendação ainda. Crie em', link: '#/recomendacoes', linkText: 'Recomendações', one: 'ligada', many: 'ligadas', copyKind: 'recomendacoes' },
  prescricao: { title: '💊 Prescrições', hint: 'Ligue as deste paciente e gere a folha de prescrição (separada do relatório).', empty: 'Nenhuma prescrição ativa ainda. Em', link: '#/textos', linkText: 'Textos prontos', emptyAfter: ', ligue “Ativo” nos textos de suplementos.', one: 'ligada', many: 'ligadas', print: true },
  combinado: { title: '🤝 Combinados', hint: 'Ligue os que valem para este paciente: entram nos Combinados do PDF.', empty: 'Nenhum combinado pronto ainda. Crie em', link: '#/combinados', linkText: 'Combinados', one: 'ligado', many: 'ligados', copyKind: 'recomendacoes' },
};
export function PatientRecs({ patientId, patientName = '', recs, selected, onChange, kind = 'recomendacao', embedded = false }) {
  const P = PANEL[kind];
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(null);
  const [printing, setPrinting] = useState(false);
  const isActive = (r) => (kind === 'prescricao' ? !!r.doc_active : r.active !== false);
  const on = useMemo(() => new Map(selected.map((s) => [s.recommendation_id, s])), [selected]);
  // Aparecem as ativas e também as que já estão ligadas para o paciente (mesmo que depois tenham sido desativadas).
  const list = useMemo(() => {
    const words = norm(q).split(' ').filter(Boolean);
    return recs
      .filter((r) => isActive(r) || on.has(r.id))
      .filter((r) => { const hay = norm(`${r.title} ${r.category || ''} ${r.body}`); return words.every((w) => hay.includes(w)); })
      .sort((a, b) => (a.category || '~').localeCompare(b.category || '~') || a.title.localeCompare(b.title));
  }, [recs, q, on]);

  async function toggle(r) {
    setError(null);
    setBusy(r.id);
    try {
      if (on.has(r.id)) {
        await run(supabase.from('patient_recommendations').delete().eq('id', on.get(r.id).id));
        onChange(selected.filter((s) => s.recommendation_id !== r.id));
      } else {
        const [row] = await run(supabase.from('patient_recommendations').insert({ patient_id: patientId, recommendation_id: r.id }).select('*'));
        onChange([...selected, row]);
      }
    } catch (err) { setError(err); }
    setBusy(null);
  }
  async function copyAll() {
    const chosen = recs.filter((r) => on.has(r.id));
    await deliverNutrium({ name: patientName, kind: P.copyKind, text: chosen.map((r) => `*${r.title}*\n${r.body}`).join('\n\n') });
    setCopied('all');
    setTimeout(() => setCopied(null), 2500);
  }

  const count = recs.filter((r) => on.has(r.id)).length;
  return html`
    <section class=${embedded ? 'prec prec-embedded' : 'card prec'}>
      ${!embedded && html`<h2 class="card-title">${P.title}</h2>
      <p class="muted small" style="margin:0 0 8px">${P.hint}</p>`}
      ${recs.length === 0
        ? html`<p class="muted small">${P.empty} <a href=${P.link}>${P.linkText}</a>${P.emptyAfter || '.'}</p>`
        : html`
          <input type="search" class="prec-search" placeholder="🔍 Buscar" value=${q} onInput=${(e) => setQ(e.target.value)} aria-label=${'Buscar ' + P.linkText.toLowerCase()} />
          <div class="prec-count small">
            <strong>${count}</strong> ${count === 1 ? P.one : P.many}
            ${count > 0 && P.print && html`<button class="btn btn-sm btn-primary" onClick=${() => setPrinting(true)}>🖨️ Gerar prescrição</button>`}
            ${count > 0 && !P.print && html`<button class="link-btn" onClick=${copyAll}>${copied === 'all' ? '✓ copiadas' : '📋 copiar ligadas'}</button>`}
          </div>
          ${error && html`<p class="alert small">${error.message || String(error)}</p>`}
          <div class="prec-list">
            ${list.map((r, i) => {
              const newCat = i === 0 || (list[i - 1].category || '') !== (r.category || '');
              const isOn = on.has(r.id);
              return html`
                ${newCat && html`<div class="prec-cat">${r.category || 'Sem categoria'}</div>`}
                <label class=${'prec-item' + (isOn ? ' on' : '')} title=${r.body}>
                  <input type="checkbox" class="switch" checked=${isOn} disabled=${busy === r.id} onChange=${() => toggle(r)} />
                  <span>${r.title}${!isActive(r) ? html` <span class="muted small">(inativa)</span>` : ''}</span>
                </label>`;
            })}
            ${list.length === 0 && html`<p class="muted small">Nada encontrado.</p>`}
          </div>`}
      ${printing && html`<${PrescriptionModal} patient=${{ name: patientName }} chosen=${list.filter((r) => on.has(r.id))} onClose=${() => setPrinting(false)} />`}
    </section>`;
}

/** Folha de prescrição: junta os textos ligados (título de destaque "## " + texto; no PDF cada um ganha uma linha separando), dá para ajustar (doses deste paciente)
 *  e imprime separada do relatório, com o mesmo cabeçalho e assinatura do pedido de exames. */
function PrescriptionModal({ patient, chosen, onClose }) {
  const [text, setText] = useState(() => chosen.map((r) => `## ${r.title}\n${r.body.trim()}`).join('\n\n'));
  const [date, setDate] = useState(todayISO());
  async function go() { await printDocument({ patient, text, date, kicker: 'Prescrição', plain: true }); onClose(); }
  return html`
    <${Modal} title=${'Prescrição — ' + patient.name} onClose=${onClose} wide>
      <p class="muted small">Ajuste o que precisar só para este paciente (doses, horários). Isso não muda os textos prontos.</p>
      <${Field} label="Data"><input type="date" value=${date} onInput=${(e) => setDate(e.target.value)} style="max-width:180px" /><//>
      <${Field} label="Texto da prescrição"><${AutoText} rich images rows=${12} value=${text} onInput=${setText} /><//>
      <div class="actions">
        <button class="btn" onClick=${onClose}>Cancelar</button>
        <button class="btn btn-primary" disabled=${!text.trim()} onClick=${go}>🖨️ Imprimir / salvar PDF</button>
      </div>
    <//>`;
}
