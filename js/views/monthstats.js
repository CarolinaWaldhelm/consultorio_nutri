// Coluna da esquerda da tela inicial: quantos pacientes foram atendidos no mês.
// Regra (a pedido): particular → "Particular"; paciente sem nenhuma consulta antes desta → "Primeira consulta";
// consulta MARCADA com 1 hora na agenda → "Primeira consulta"; quem já tem consulta anterior e foi marcado com meia
// hora → "Retorno". Vale o horário marcado (não quanto a consulta durou de verdade).
// Só contam consultas que já terminaram e que não foram marcadas como falta/cancelada/remarcada.
import { html, useEffect, useMemo, useState } from '../lib/preact.js';
import { supabase, run } from '../lib/db.js';
import { todayISO } from '../lib/util.js';
import { consultationEvents, matchEvent, hasEnded } from '../lib/agenda.js';

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const toMin = (hm) => { const [h, m] = String(hm || '').split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : null; };
const NOT_ATTENDED = new Set(['faltou', 'cancelou', 'remarcou']);

/** Minutos marcados na agenda (sem horário de término: desconhecido). */
function slotMinutes(c) {
  const a = toMin(c.time), b = c.endDate && c.endDate !== c.start ? null : toMin(c.endTime);
  return a != null && b != null && b > a ? b - a : null;
}

/**
 * Classifica as consultas atendidas de um mês.
 * consults: [{ start, time, endDate, endTime, patient, key }]; history: Map(paciente → datas de consultas, de qualquer fonte).
 */
export function monthCounts(consults, ym, { attendance = new Map(), history = new Map(), today = todayISO(), nowHM = '23:59' } = {}) {
  const out = { primeira: 0, particular: 0, retorno: 0, total: 0 };
  for (const c of consults) {
    if (c.start.slice(0, 7) !== ym) continue;
    if (!hasEnded(c, today, nowHM)) continue;
    if (NOT_ATTENDED.has(attendance.get(c.key))) continue;
    const slot = slotMinutes(c);
    const before = c.patient ? (history.get(c.patient.id) || []).some((d) => d < c.start) : null;
    let kind;
    if (c.patient?.particular) kind = 'particular';
    else if (before === false) kind = 'primeira'; // nenhuma consulta antes desta
    else if (slot != null && slot >= 55) kind = 'primeira'; // marcada com 1 hora
    else kind = 'retorno';
    out[kind] += 1;
    out.total += 1;
  }
  return out;
}

export function MonthStats({ agenda, patients, attendance = new Map() }) {
  const today = todayISO();
  const now = new Date();
  const nowHM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const [ym, setYm] = useState(today.slice(0, 7));
  // Histórico completo: consultas da planilha da Nutrium e as registradas no software.
  const [nut, setNut] = useState([]);
  const [cons, setCons] = useState([]);
  useEffect(() => {
    run(supabase.from('nutrium_appointments').select('id, patient_id, date, start_time, end_time')).then(setNut).catch(() => {});
    run(supabase.from('consultations').select('patient_id, date')).then(setCons).catch(() => {});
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

  const history = useMemo(() => {
    const h = new Map();
    const add = (pid, d) => { if (!pid || !d) return; if (!h.has(pid)) h.set(pid, []); h.get(pid).push(d); };
    for (const c of consults) if (c.patient) add(c.patient.id, c.start);
    for (const a of nut) add(a.patient_id, a.date);
    for (const c of cons) add(c.patient_id, c.date);
    return h;
  }, [consults, nut, cons]);

  const first = consults.length ? consults.map((c) => c.start).sort()[0].slice(0, 7) : today.slice(0, 7);
  const last = today.slice(0, 7);
  const c = useMemo(() => monthCounts(consults, ym, { attendance, history, today, nowHM }), [consults, ym, attendance, history]);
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
          <tr title="Paciente sem consulta anterior, ou consulta marcada com 1 hora"><td>Primeiras consultas</td><td class="num">${c.primeira}</td></tr>
          <tr title="Pacientes marcados como particular (inclusive nos retornos)"><td>Particulares</td><td class="num">${c.particular}</td></tr>
          <tr title="Paciente com consulta anterior, marcado com meia hora"><td>Retornos</td><td class="num">${c.retorno}</td></tr>
          <tr class="total"><td>Total atendido</td><td class="num">${c.total}</td></tr>
        </tbody>
      </table>
      <p class="muted small" style="margin:8px 0 0">Primeira consulta: paciente sem consulta anterior ou marcado com 1 hora. Retorno: já tem consulta anterior e foi marcado com meia hora (vale o horário marcado, não quanto durou). Faltas, cancelamentos e remarcações ficam de fora.</p>
    </section>`;
}
