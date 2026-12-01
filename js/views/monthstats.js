// Coluna da esquerda da tela inicial: quantos pacientes foram atendidos no mês.
// Regra (a pedido, 01/12/2026): só conta a consulta que está como "veio" na coluna "Compareceu?" dos lembretes de
// consulta (marcada à mão como Veio, ou com consulta registrada no software nesse dia, sem marcação contrária).
// Tipo: paciente marcado como particular → "Particular"; senão, pelo horário MARCADO na agenda: 1 hora → "Primeira
// consulta", 30 minutos → "Retorno" (não importa quanto a consulta durou de verdade).
import { html, useEffect, useMemo, useState } from '../lib/preact.js';
import { supabase, run } from '../lib/db.js';
import { todayISO } from '../lib/util.js';
import { consultationEvents, matchEvent } from '../lib/agenda.js';

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const toMin = (hm) => { const [h, m] = String(hm || '').split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : null; };
const KIND_LABEL = { primeira: 'primeira', particular: 'particular', retorno: 'retorno' };

/** Minutos marcados na agenda (sem horário de término: desconhecido). */
function slotMinutes(c) {
  const a = toMin(c.time), b = c.endDate && c.endDate !== c.start ? null : toMin(c.endTime);
  return a != null && b != null && b > a ? b - a : null;
}

/**
 * Classifica as consultas atendidas de um mês.
 * consults: [{ start, time, endDate, endTime, patient, key }]; attendance: Map(event_key → status marcado à mão);
 * consultDays: Set("paciente|data") das consultas registradas no software.
 */
export function monthCounts(consults, ym, { attendance = new Map(), consultDays = new Set() } = {}) {
  const out = { primeira: 0, particular: 0, retorno: 0, total: 0, list: [] };
  const seen = new Set(); // o mesmo paciente no mesmo dia conta uma vez só (evento repetido na agenda)
  const sorted = [...consults].sort((a, b) => (a.start + (a.time || '')).localeCompare(b.start + (b.time || '')));
  for (const c of sorted) {
    if (c.start.slice(0, 7) !== ym) continue;
    // "Veio" igual à coluna "Compareceu?": marcação à mão vence; sem ela, vale a consulta registrada no software.
    const manual = attendance.get(c.key);
    const veio = manual ? manual === 'veio' : !!c.patient && consultDays.has(`${c.patient.id}|${c.start}`);
    if (!veio) continue;
    const who = c.patient ? c.patient.id : String(c.patientName || '').toLowerCase().trim();
    if (seen.has(`${who}|${c.start}`)) continue;
    seen.add(`${who}|${c.start}`);
    const slot = slotMinutes(c);
    const kind = c.patient?.particular ? 'particular' : slot != null && slot >= 55 ? 'primeira' : 'retorno';
    out[kind] += 1;
    out.total += 1;
    out.list.push({ date: c.start, time: c.time || '', name: c.patient?.name || c.patientName || '—', kind, linked: !!c.patient });
  }
  return out;
}

export function MonthStats({ agenda, patients }) {
  const today = todayISO();
  const [ym, setYm] = useState(today.slice(0, 7));
  const [showList, setShowList] = useState(false);
  // Planilha da Nutrium (meses antes da agenda), consultas registradas no software e marcações de comparecimento.
  const [nut, setNut] = useState([]);
  const [cons, setCons] = useState([]);
  const [att, setAtt] = useState(new Map());
  useEffect(() => {
    run(supabase.from('nutrium_appointments').select('id, patient_id, date, start_time, end_time')).then(setNut).catch(() => {});
    run(supabase.from('consultations').select('patient_id, date')).then(setCons).catch(() => {});
    run(supabase.from('appointment_attendance').select('event_key, status')).then((rows) => setAtt(new Map(rows.map((r) => [r.event_key, r.status])))).catch(() => {});
  }, []);

  // Consultas que já passaram: da agenda do Google e, antes do começo da agenda, da planilha da Nutrium.
  const consults = useMemo(() => {
    if (!patients) return [];
    const byId = new Map(patients.map((p) => [p.id, p]));
    const cal = agenda.state === 'ok'
      ? consultationEvents(agenda.events, '2000-01-01', today).map((ev) => ({ ...ev, key: `${ev.uid}|${ev.start}`, patient: matchEvent(ev, patients).patient || null }))
      : [];
    // A planilha só completa os meses de antes do começo da agenda (ela não diz o que foi cancelado).
    const calStart = cal.length ? cal.map((c) => c.start).sort()[0] : null;
    const fromNut = nut.filter((a) => a.date <= today && (!calStart || a.date < calStart))
      .map((a) => ({ start: a.date, time: a.start_time, endDate: a.date, endTime: a.end_time, patient: byId.get(a.patient_id) || null, key: 'n' + a.id }))
      .filter((c) => c.patient);
    return [...cal, ...fromNut];
  }, [agenda, patients, nut]);

  const consultDays = useMemo(() => new Set(cons.map((c) => `${c.patient_id}|${c.date}`)), [cons]);

  const first = consults.length ? consults.map((c) => c.start).sort()[0].slice(0, 7) : today.slice(0, 7);
  const last = today.slice(0, 7);
  const c = useMemo(() => monthCounts(consults, ym, { attendance: att, consultDays }), [consults, ym, att, consultDays]);
  const shift = (n) => {
    const [y, m] = ym.split('-').map(Number);
    const v = new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
    if (v >= first && v <= last) setYm(v);
  };
  const [y, m] = ym.split('-').map(Number);
  const label = `${MONTHS[m - 1][0].toUpperCase()}${MONTHS[m - 1].slice(1)} de ${y}`;

  return html`
    <section class="card month-stats">
      <h2 class="card-title">📊 Atendimentos do mês</h2>
      <div class="ms-head">
        <button class="btn btn-sm btn-ghost" aria-label="Mês anterior" disabled=${ym <= first} onClick=${() => shift(-1)}>‹</button>
        <strong>${label}</strong>
        <button class="btn btn-sm btn-ghost" aria-label="Mês seguinte" disabled=${ym >= last} onClick=${() => shift(1)}>›</button>
      </div>
      <label class="ms-pick" title="Escolher outro mês">🔎 Ver outro mês
        <input type="month" min=${first} max=${last} value=${ym} onChange=${(e) => e.target.value && setYm(e.target.value)} aria-label="Escolher o mês" />
      </label>
      <table>
        <tbody>
          <tr title="Consulta marcada com 1 hora na agenda"><td>Primeiras consultas</td><td class="num">${c.primeira}</td></tr>
          <tr title="Pacientes marcados como particular (inclusive nos retornos)"><td>Particulares</td><td class="num">${c.particular}</td></tr>
          <tr title="Consulta marcada com 30 minutos na agenda"><td>Retornos</td><td class="num">${c.retorno}</td></tr>
          <tr class="total"><td>Total atendido</td><td class="num">${c.total}</td></tr>
        </tbody>
      </table>
      ${c.total > 0 && html`
        <button class="btn btn-sm btn-ghost" style="margin-top:6px" onClick=${() => setShowList(!showList)}>${showList ? '▾' : '▸'} Ver quais (${c.total})</button>
        ${showList && html`<ul class="ms-list">
          ${c.list.map((x) => html`<li><span class="muted">${x.date.slice(8, 10)}/${x.date.slice(5, 7)}${x.time ? ' ' + x.time : ''}</span> ${x.name}${x.linked ? '' : html` <span class="muted small">(não vinculado)</span>`} <span class="muted small">· ${KIND_LABEL[x.kind]}</span></li>`)}
        </ul>`}`}
    </section>`;
}
