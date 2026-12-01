// Lateral da tela inicial: quantos pacientes foram atendidos no mês, separados pela duração da consulta.
// 1 hora = primeira consulta (paciente Nutrium) ou paciente particular (particular é sempre 1 hora, mesmo no retorno);
// meia hora = retorno. Só contam consultas que já terminaram e que não foram marcadas como falta/cancelada/remarcada.
import { html, useMemo, useState } from '../lib/preact.js';
import { todayISO } from '../lib/util.js';
import { consultationEvents, matchEvent, hasEnded } from '../lib/agenda.js';

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const toMin = (hm) => { const [h, m] = String(hm || '').split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : null; };
const NOT_ATTENDED = new Set(['faltou', 'cancelou', 'remarcou']);

/** Duração em minutos (sem horário de término: 60). */
function minutesOf(c) {
  const a = toMin(c.time), b = c.endDate && c.endDate !== c.start ? null : toMin(c.endTime);
  return a != null && b != null && b > a ? b - a : 60;
}

/** Classifica as consultas atendidas de um mês. consults: [{ start, time, endDate, endTime, patient, key }]. */
export function monthCounts(consults, ym, attendance = new Map(), today = todayISO(), nowHM = '23:59') {
  const out = { primeira: 0, particular: 0, retorno: 0, total: 0 };
  for (const c of consults) {
    if (c.start.slice(0, 7) !== ym) continue;
    if (!hasEnded(c, today, nowHM)) continue;
    if (NOT_ATTENDED.has(attendance.get(c.key))) continue;
    const kind = c.patient?.particular ? 'particular' : minutesOf(c) >= 45 ? 'primeira' : 'retorno';
    out[kind] += 1;
    out.total += 1;
  }
  return out;
}

export function MonthStats({ agenda, patients, nutAppts = [], attendance = new Map() }) {
  const today = todayISO();
  const now = new Date();
  const nowHM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const [ym, setYm] = useState(today.slice(0, 7));

  // Consultas: da agenda do Google (com o vínculo ao paciente) ou, sem ela, da planilha da Nutrium.
  const consults = useMemo(() => {
    if (!patients) return [];
    if (agenda.state === 'ok') {
      return consultationEvents(agenda.events, '2000-01-01', today)
        .map((ev) => ({ ...ev, key: `${ev.uid}|${ev.start}`, patient: matchEvent(ev, patients).patient || null }));
    }
    const byId = new Map(patients.map((p) => [p.id, p]));
    return nutAppts.filter((a) => a.date <= today)
      .map((a) => ({ start: a.date, time: a.start_time, endDate: a.date, endTime: a.end_time, patient: byId.get(a.patient_id) || null, key: 'n' + a.id }));
  }, [agenda, patients, nutAppts]);

  const first = consults.length ? consults.map((c) => c.start).sort()[0].slice(0, 7) : today.slice(0, 7);
  const c = useMemo(() => monthCounts(consults, ym, attendance, today, nowHM), [consults, ym, attendance]);
  const shift = (n) => {
    const [y, m] = ym.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    const v = d.toISOString().slice(0, 7);
    if (v >= first && v <= today.slice(0, 7)) setYm(v);
  };
  const [y, m] = ym.split('-').map(Number);

  return html`
    <section class="card month-stats">
      <h2 class="card-title">📊 Atendimentos do mês</h2>
      <div class="ms-head">
        <button class="btn btn-sm btn-ghost" aria-label="Mês anterior" disabled=${ym <= first} onClick=${() => shift(-1)}>‹</button>
        <strong>${MONTHS[m - 1][0].toUpperCase() + MONTHS[m - 1].slice(1)} de ${y}</strong>
        <button class="btn btn-sm btn-ghost" aria-label="Mês seguinte" disabled=${ym >= today.slice(0, 7)} onClick=${() => shift(1)}>›</button>
      </div>
      <table>
        <tbody>
          <tr title="Consultas de 1 hora de pacientes da Nutrium"><td>Primeiras consultas <span class="muted small">(1 h)</span></td><td class="num">${c.primeira}</td></tr>
          <tr title="Pacientes marcados como particular (1 hora, inclusive no retorno)"><td>Particulares <span class="muted small">(1 h)</span></td><td class="num">${c.particular}</td></tr>
          <tr title="Consultas de meia hora"><td>Retornos <span class="muted small">(30 min)</span></td><td class="num">${c.retorno}</td></tr>
          <tr class="total"><td>Total atendido</td><td class="num">${c.total}</td></tr>
        </tbody>
      </table>
      <p class="muted small" style="margin:8px 0 0">Conta as consultas que já aconteceram${ym === today.slice(0, 7) ? ' até agora' : ''}; faltas, cancelamentos e remarcações marcados ficam de fora.${agenda.state === 'ok' ? '' : ' (Sem a agenda conectada, usa a planilha da Nutrium.)'}</p>
    </section>`;
}
