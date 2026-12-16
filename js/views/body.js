// Composição corporal: medidas atuais, gráficos, histórico e entrada de medições.
import { bmiRange, weightRange, fatRange, muscleMinPct, rangeStatus } from '../lib/bodyref.js';
import { html, useState, useMemo } from '../lib/preact.js';
import { supabase, run } from '../lib/db.js';
import { fmtDate, todayISO, latestOf, classifyBMI, SOURCE_LABEL, SOURCE_RANK } from '../lib/util.js';
import { METRICS, METRIC, parseMeasurementsText, bioimpedancePrompt } from '../lib/metrics.js';
import { copyText } from '../lib/prompts.js';
import { bmi } from '../lib/energy.js';
import { Modal, ErrorBox, AutoText } from './common.js';
import { MetricChart } from './charts.js';
import { PhotoEvolution } from './bodyphotos.js';

export const fmtNum = (n, d = 1) => Number(n).toLocaleString('pt-BR', { maximumFractionDigits: d });

/** Uma série por medida: um ponto por data (no mesmo dia vale a origem de maior prioridade). */
export function seriesOf(measurements, key) {
  const byDate = new Map();
  for (const m of measurements) {
    if (m.metric !== key) continue;
    const prev = byDate.get(m.date);
    if (!prev || SOURCE_RANK[m.source] > SOURCE_RANK[prev.source]) byDate.set(m.date, m);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)).map((m) => ({ date: m.date, value: Number(m.value), source: m.source }));
}

/** Gordura (% e kg; um calcula o outro com o peso do mesmo dia) e massa muscular (esquelética; sem ela, massa magra).
 *  Usado nos quadrinhos da ficha e do relatório. */
export function composition(measurements) {
  const peso = seriesOf(measurements, 'peso');
  const pesoOn = (d) => (peso.find((x) => x.date === d) || {}).value;
  const fatPct = seriesOf(measurements, 'gordura_pct'), fatKg = seriesOf(measurements, 'massa_gorda');
  const fatDates = [...new Set([...fatPct, ...fatKg].map((x) => x.date))].sort();
  const fat = fatDates.map((d) => {
    const pct = (fatPct.find((x) => x.date === d) || {}).value, kg = (fatKg.find((x) => x.date === d) || {}).value, wt = pesoOn(d);
    return { date: d, pct: pct ?? (kg != null && wt ? (kg / wt) * 100 : null), kg: kg ?? (pct != null && wt ? (pct * wt) / 100 : null) };
  }).filter((x) => x.pct != null || x.kg != null);
  // Massa muscular: a esquelética em kg; sem ela, massa magra em kg; sem kg, os percentuais (nunca misturados:
  // a variação é sempre na mesma unidade).
  const MM = [['massa_muscular', 'Massa muscular', 'kg'], ['massa_magra', 'Massa magra', 'kg'], ['massa_muscular_pct', 'Massa muscular', '%'], ['massa_magra_pct', 'Massa magra', '%']];
  const [mmKey, mmLabel, mmUnit] = MM.find(([k]) => seriesOf(measurements, k).length) || MM[0];
  const mm = seriesOf(measurements, mmKey);
  return { peso, fat, mm, mmLabel, mmUnit };
}
/** Faixas de referência (idade e sexo) da composição: peso, IMC, % de gordura e massa muscular esquelética em % do
 *  peso (em kg, dividida pelo peso do mesmo dia). Usado na ficha e no PDF. */
export function compositionRefs(measurements, age, sex) {
  const height = latestOf(measurements, 'altura'), weight = latestOf(measurements, 'peso');
  const { mm, mmLabel, mmUnit } = composition(measurements);
  const wR = height ? weightRange(Number(height.value), age) : null;
  const bR = bmiRange(age), fR = fatRange(sex, age);
  let mPct = null;
  const mLast = mm[mm.length - 1];
  if (mLast && mmLabel === 'Massa muscular') {
    if (mmUnit === '%') mPct = Number(mLast.value);
    else { const w = (seriesOf(measurements, 'peso').find((x) => x.date === mLast.date) || weight || {}).value; if (w) mPct = (Number(mLast.value) / Number(w)) * 100; }
  }
  return { wR, bR, fR, mR: mPct != null ? muscleMinPct(sex, age) : null, mPct };
}
/** "50–68 kg" ou "a partir de 27,6%". */
export function refText(r, digits, unit = '') {
  return r.hi == null ? `a partir de ${fmtNum(r.lo, digits)}${unit}` : `${fmtNum(r.lo, digits)}–${fmtNum(r.hi, digits)}${unit}`;
}
const signed = (n, digits = 1) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmtNum(Math.abs(n), digits)}`;
/** Texto da variação da gordura: "−4,4 kg · −3,5%". */
export function fatDeltaText(fat) {
  if (fat.length < 2) return '';
  const f0 = fat[0], f1 = fat[fat.length - 1];
  return [f1.kg != null && f0.kg != null && `${signed(f1.kg - f0.kg)} kg`, f1.pct != null && f0.pct != null && `${signed(f1.pct - f0.pct)}%`].filter(Boolean).join(' · ');
}

export function BodyCard({ measurements, age, sex, onAdd, onEdit, onDeleted, patientId }) {
  const [showHistory, setShowHistory] = useState(false);
  const weight = latestOf(measurements, 'peso');
  const height = latestOf(measurements, 'altura');
  const bmiValue = weight && height ? bmi(Number(weight.value), Number(height.value)) : null;

  const series = useMemo(
    () => METRICS.filter((m) => m.key !== 'altura').map((m) => ({ m, points: seriesOf(measurements, m.key) })).filter((s) => s.points.length >= 2),
    [measurements],
  );
  // Quadrinhos só com o principal (a pedido): peso, IMC e, se houver, gordura e massa muscular com a variação.
  // As outras medidas (altura, cintura, busto…) ficam nos gráficos.
  const { fat, mm, mmLabel, mmUnit } = useMemo(() => composition(measurements), [measurements]);
  const f0 = fat[0], f1 = fat[fat.length - 1];
  const fatDelta = fatDeltaText(fat);
  const ref = useMemo(() => compositionRefs(measurements, age, sex), [measurements, age, sex]);
  const refLine = (v, r, fmt, unit = '') => r && html`<div class=${'stat-ref ref-' + rangeStatus(v, r)} title=${'Referência: ' + r.src}>
    <i></i>${r.hi == null ? `ideal: a partir de ${fmt(r.lo)}${unit}` : `ideal: ${fmt(r.lo)}–${fmt(r.hi)}${unit}`}${v != null ? ` · ${rangeStatus(v, r)}` : ''}</div>`;
  const f0n = (n) => fmtNum(n, 0), f1n = (n) => fmtNum(n, 1);

  // Histórico agrupado por data + origem.
  const groups = useMemo(() => {
    const g = new Map();
    for (const m of measurements) {
      const k = `${m.date}|${m.source}`;
      if (!g.has(k)) g.set(k, { date: m.date, source: m.source, items: [] });
      g.get(k).items.push(m);
    }
    return [...g.values()].sort((a, b) => b.date.localeCompare(a.date) || SOURCE_RANK[b.source] - SOURCE_RANK[a.source]);
  }, [measurements]);

  async function removeGroup(gr) {
    const what = gr.items.map((i) => METRIC[i.metric]?.label || i.metric).join(', ');
    const extra = gr.source !== 'consulta' ? '\n\nAtenção: este registro veio do Nutrium e volta na próxima importação.' : '';
    if (!confirm(`Apagar as medidas de ${fmtDate(gr.date)} (${what})?${extra}`)) return;
    const ids = gr.items.map((i) => i.id);
    await run(supabase.from('measurements').delete().in('id', ids));
    onDeleted(ids);
  }

  return html`
    <section class="card">
      <div class="card-title-row">
        <h2 class="card-title">⚖️ Composição corporal</h2>
        <button class="btn btn-primary btn-sm" onClick=${onAdd}>➕ Medição / Bioimpedância</button>
      </div>
      ${!measurements.length && html`<p class="muted">Nenhuma medida ainda. Use “Medição / Bioimpedância” ou importe a planilha do Nutrium (peso e altura).</p>`}
      ${measurements.length > 0 && html`
        <div class="stats">
          ${weight && html`<div class="stat"><div class="stat-label">Peso</div><div class="stat-value">${fmtNum(weight.value)} kg</div><div class="stat-sub">${fmtDate(weight.date)} · ${SOURCE_LABEL[weight.source]}</div>${refLine(Number(weight.value), ref.wR, f0n, ' kg')}</div>`}
          ${bmiValue && html`<div class="stat"><div class="stat-label">IMC</div><div class="stat-value">${fmtNum(bmiValue, 1)}</div><div class="stat-sub">${classifyBMI(bmiValue, age)}${age >= 60 ? ' (critério para idosos)' : ''}</div>${refLine(bmiValue, ref.bR, f1n)}</div>`}
          ${f1 && html`<div class="stat"><div class="stat-label">Gordura</div>
            <div class="stat-value">${f1.pct != null ? `${fmtNum(f1.pct, 1)} %` : `${fmtNum(f1.kg, 1)} kg`}${f1.pct != null && f1.kg != null ? html`<span class="muted small"> · ${fmtNum(f1.kg, 1)} kg</span>` : ''}</div>
            <div class="stat-sub">${fatDelta ? html`<strong>${fatDelta}</strong> desde ${fmtDate(f0.date)}` : fmtDate(f1.date)}</div>${f1.pct != null && refLine(f1.pct, ref.fR, f1n, '%')}</div>`}
          ${mm.length > 0 && html`<div class="stat"><div class="stat-label">${mmLabel}</div>
            <div class="stat-value">${fmtNum(mm[mm.length - 1].value, 1)} ${mmUnit}</div>
            <div class="stat-sub">${mm.length >= 2 ? html`<strong>${signed(mm[mm.length - 1].value - mm[0].value)}${mmUnit === '%' ? '%' : ' kg'}</strong> desde ${fmtDate(mm[0].date)}` : fmtDate(mm[mm.length - 1].date)}</div>${ref.mR && html`${mmUnit === 'kg' ? html`<div class="stat-sub">${f1n(ref.mPct)}% do peso</div>` : ''}${refLine(ref.mPct, ref.mR, f1n, '% do peso')}`}</div>`}
        </div>
        ${(ref.wR || ref.fR) && html`<p class="muted small ref-note">Faixas ideais pela idade${sex ? ' e sexo' : ''}: IMC e peso pela ${age >= 60 ? 'classificação de Lipschitz (60 anos ou mais)' : 'OMS (adultos)'}; gordura por Gallagher et al. (2000); massa muscular esquelética por Janssen et al. (2002). São referências gerais: avalie caso a caso.${!sex ? ' Cadastre o sexo para ver as faixas de gordura e massa muscular.' : ''}</p>`}
        ${age == null && html`<p class="muted small ref-note">Cadastre a data de nascimento para ver as faixas ideais de peso, IMC, gordura e massa muscular.</p>`}
        ${age != null && age < 18 && html`<p class="muted small ref-note">Menor de 18 anos: use as curvas de IMC por idade (OMS); as faixas de adultos não se aplicam.</p>`}

        ${series.length === 0 && html`<p class="muted small" style="margin-top:12px">Os gráficos de evolução aparecem quando houver pelo menos 2 registros da mesma medida.</p>`}
        ${series.length > 0 && html`<div class="charts">${series.map(({ m, points }) => html`<${MetricChart} key=${m.key} label=${m.label} unit=${m.unit} points=${points} />`)}</div>`}

        <button class="btn btn-sm btn-ghost" style="margin-top:10px" onClick=${() => setShowHistory(!showHistory)}>
          ${showHistory ? '▾' : '▸'} Histórico de medições (${groups.length} registro(s))
        </button>
        ${showHistory && html`
          <table class="table">
            <thead><tr><th>Data</th><th>Medidas</th><th>Origem</th><th></th></tr></thead>
            <tbody>
              ${groups.map((gr) => html`
                <tr>
                  <td>${fmtDate(gr.date)}</td>
                  <td>${gr.items.map((i) => `${METRIC[i.metric]?.label || i.metric} ${fmtNum(i.value)}${METRIC[i.metric]?.unit === 'nível' ? '' : ' ' + (METRIC[i.metric]?.unit || i.unit || '')}`).join(' · ')}</td>
                  <td class="muted small">${SOURCE_LABEL[gr.source]}</td>
                  <td class="row-actions">
                    ${onEdit && html`<button class="btn btn-sm" onClick=${() => onEdit(gr)}>✏️ Editar</button>`}
                    <button class="btn btn-sm btn-danger-ghost" onClick=${() => removeGroup(gr)}>Apagar</button>
                  </td>
                </tr>`)}
            </tbody>
          </table>`}`}
      ${patientId && html`<${PhotoEvolution} patientId=${patientId} />`}
    </section>`;
}

/** Modal com as 3 formas de entrada; todas terminam na mesma tabela de revisão. */
// editing: um registro do histórico ({ date, source, items }) para corrigir ou completar (ex.: incluir o busto).
export function MeasurementModal({ patientId, editing = null, onClose, onSaved }) {
  const [mode, setMode] = useState(editing ? 'tabela' : 'texto');
  const [text, setText] = useState('');
  const [date, setDate] = useState(editing ? editing.date : todayISO());
  const [values, setValues] = useState(() => (editing
    ? Object.fromEntries(editing.items.map((i) => [i.metric, String(Number(i.value)).replace('.', ',')]))
    : {}));
  const [leftovers, setLeftovers] = useState([]);
  const [reviewed, setReviewed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  function read() {
    const r = parseMeasurementsText(text);
    setValues(Object.fromEntries(Object.entries(r.values).map(([k, v]) => [k, String(v).replace('.', ',')])));
    if (r.date) setDate(r.date);
    setLeftovers(r.leftovers);
    setReviewed(true);
  }

  async function copyPrompt() {
    const ok = await copyText(bioimpedancePrompt());
    setCopied(ok ? 'ok' : bioimpedancePrompt());
  }

  const filled = Object.entries(values).filter(([, v]) => String(v).trim() !== '');
  const invalid = filled.filter(([, v]) => !Number.isFinite(Number(String(v).replace(',', '.'))) || Number(String(v).replace(',', '.')) <= 0);

  async function save() {
    if (!filled.length || invalid.length) return;
    setBusy(true);
    try {
      const rows = filled.map(([k, v]) => ({
        patient_id: patientId, date, metric: k, value: Number(String(v).replace(',', '.')), unit: METRIC[k].unit, source: 'consulta',
      }));
      // Editando um registro feito no software: o registro antigo sai inteiro (assim um campo apagado também some
      // e uma data trocada não deixa cópia). Registros vindos da Nutrium ficam: o novo, da consulta, vale por cima deles.
      const removed = editing && editing.source === 'consulta' ? editing.items.map((i) => i.id) : [];
      if (removed.length) await run(supabase.from('measurements').delete().in('id', removed));
      // Mesma data + medida registrada na consulta: substitui o valor anterior.
      await run(supabase.from('measurements').delete().eq('patient_id', patientId).eq('date', date).eq('source', 'consulta').in('metric', rows.map((r) => r.metric)));
      const saved = await run(supabase.from('measurements').insert(rows).select('*'));
      onSaved(saved, rows.map((r) => r.metric), date, removed);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  const showTable = mode === 'tabela' || reviewed;

  return html`
    <${Modal} title=${editing ? `Editar medidas de ${fmtDate(editing.date)}` : 'Medição / Bioimpedância'} onClose=${onClose} wide>
      ${editing && editing.source !== 'consulta' && html`<div class="alert">Este registro veio da Nutrium. Ao salvar, os valores daqui passam a valer (o registro da Nutrium continua guardado por baixo).</div>`}
      ${!editing && html`<div class="seg" style="margin-bottom:14px">
        ${[['texto', '✍️ Texto livre'], ['foto', '📷 Foto da bioimpedância'], ['tabela', '📋 Tabela']].map(([k, l]) => html`
          <button class=${mode === k ? 'on' : ''} onClick=${() => { setMode(k); setReviewed(false); }}>${l}</button>`)}
      </div>`}

      ${mode === 'foto' && !reviewed && html`
        <ol class="steps">
          <li><button class="btn btn-sm" onClick=${copyPrompt}>${copied === 'ok' ? '✓ Copiado!' : '📋 Copiar instruções para a IA'}</button></li>
          <li>Na IA que você já usa, cole as instruções e <strong>anexe a foto ou print</strong> da bioimpedância.</li>
          <li>Copie a resposta da IA e cole abaixo.</li>
        </ol>
        ${copied && copied !== 'ok' && html`<textarea rows="5" readonly value=${copied} onFocus=${(e) => e.target.select()}></textarea>`}`}

      ${(mode === 'texto' || mode === 'foto') && !reviewed && html`
        <label class="field">
          <span class="field-label">${mode === 'texto' ? 'Digite ou cole as medidas, de qualquer jeito' : 'Resposta da IA'}</span>
          <${AutoText} rows=${4} value=${text} onInput=${setText}
            placeholder=${mode === 'texto' ? 'Ex.: peso 54,2 cintura 71 quadril 98 gordura 22%' : 'Peso: 70,5\n% Gordura: 21,3\n…'} />
        </label>
        <div class="actions">
          <button class="btn" onClick=${onClose}>Cancelar</button>
          <button class="btn btn-primary" onClick=${read} disabled=${!text.trim()}>Ler medidas →</button>
        </div>`}

      ${showTable && html`
        ${reviewed && html`<div class="alert">Confira os valores lidos antes de salvar. Você pode corrigir, apagar ou completar qualquer campo.</div>`}
        ${leftovers.length > 0 && html`<div class="alert">Não reconheci: <strong>${leftovers.join(' · ')}</strong>. Se for uma medida da lista, digite na tabela.</div>`}
        <label class="field" style="max-width:220px">
          <span class="field-label">Data da medição</span>
          <input type="date" value=${date} max=${todayISO()} onInput=${(e) => setDate(e.target.value)} />
        </label>
        <div class="measure-grid">
          ${[...new Set(METRICS.map((m) => m.group))].map((g) => html`
            <div class="measure-group">
              <div class="measure-group-title">${g}</div>
              ${METRICS.filter((m) => m.group === g).map((m) => html`
                <label class=${'measure-row' + (values[m.key] ? ' filled' : '')}>
                  <span>${m.label}</span>
                  <input inputmode="decimal" value=${values[m.key] || ''} onInput=${(e) => setValues({ ...values, [m.key]: e.target.value })} />
                  <span class="muted small">${m.unit}</span>
                </label>`)}
            </div>`)}
        </div>
        ${invalid.length > 0 && html`<div class="alert alert-error">Valor inválido em: ${invalid.map(([k]) => METRIC[k].label).join(', ')}</div>`}
        <${ErrorBox} error=${error} />
        <div class="actions">
          ${reviewed && html`<button class="btn btn-ghost" onClick=${() => setReviewed(false)}>← Voltar ao texto</button>`}
          <span class="spacer"></span>
          <button class="btn" onClick=${onClose}>Cancelar</button>
          <button class="btn btn-primary" onClick=${save} disabled=${busy || !filled.length || invalid.length}>
            ${busy ? 'Salvando…' : `✓ Confirmar e salvar (${filled.length})`}
          </button>
        </div>`}
    <//>`;
}
