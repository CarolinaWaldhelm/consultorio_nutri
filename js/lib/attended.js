// "Última consulta que aconteceu de verdade" de cada paciente — base dos questionários.
// A planilha da Nutrium não diz o que foi cancelado, então uma consulta cancelada podia contar como feita (e o
// paciente entrava como "primeiro questionário após a consulta"). Aqui só conta consulta com prova de que aconteceu:
//   1. consulta registrada no software nesse dia;
//   2. marcada como "Veio" (coluna Compareceu? dos lembretes);
//   3. evento da agenda do Google que já passou, não cancelado e sem marcação de faltou/cancelou/remarcou;
//   4. data da planilha só para o período ANTES do começo da agenda (sem a agenda conectada: planilha, tirando as
//      canceladas que o sistema conhece e as marcadas como faltou/cancelou/remarcou).
import { supabase, run } from './db.js';
import { todayISO } from './util.js';
import { consultationEvents, matchEvent } from './agenda.js';

const NOT_ATTENDED = new Set(['faltou', 'cancelou', 'remarcou']);

/**
 * Devolve Map(paciente → data da última consulta que aconteceu) e o início da agenda.
 * events: eventos da agenda (loadAgenda) ou null sem agenda.
 */
export async function attendedLastConsult(patients, events, today = todayISO()) {
  const [consults, attendance, nut, snap] = await Promise.all([
    run(supabase.from('consultations').select('patient_id, date').lte('date', today)).catch(() => []),
    run(supabase.from('appointment_attendance').select('patient_id, event_key, event_date, status')).catch(() => []),
    run(supabase.from('nutrium_appointments').select('patient_id, date').lte('date', today)).then((r) => r.filter((a) => a.date < today)).catch(() => []),
    run(supabase.from('calendar_snapshot').select('patient_id, event_date, cancelled_at')).catch(() => []),
  ]);
  const best = new Map();
  const put = (pid, d) => { if (pid && d && d <= today && (!best.has(pid) || best.get(pid) < d)) best.set(pid, d); };
  const badByKey = new Set(attendance.filter((a) => NOT_ATTENDED.has(a.status)).map((a) => a.event_key));
  const badByDay = new Set(attendance.filter((a) => NOT_ATTENDED.has(a.status)).map((a) => `${a.patient_id}|${a.event_date}`));
  const cancelledDay = new Set(snap.filter((s) => s.cancelled_at).map((s) => `${s.patient_id}|${s.event_date}`));
  const activeDay = new Set(snap.filter((s) => !s.cancelled_at).map((s) => `${s.patient_id}|${s.event_date}`));

  for (const c of consults) put(c.patient_id, c.date); // 1
  for (const a of attendance) if (a.status === 'veio') put(a.patient_id, a.event_date); // 2

  let calStart = null;
  if (events) {
    const all = consultationEvents(events, '2000-01-01', today);
    calStart = all.length ? all.map((e) => e.start).sort()[0] : null;
    for (const ev of all) { // 3
      if (ev.start >= today) continue; // só o que já passou (o dia de hoje entra quando a consulta é registrada/marcada)
      const pid = matchEvent(ev, patients).patient?.id;
      if (!pid || badByKey.has(`${ev.uid}|${ev.start}`) || badByDay.has(`${pid}|${ev.start}`)) continue;
      put(pid, ev.start);
    }
  }
  for (const a of nut) { // 4
    if (calStart && a.date >= calStart) continue; // período coberto pela agenda: a agenda é que vale
    const k = `${a.patient_id}|${a.date}`;
    if (badByDay.has(k) || (cancelledDay.has(k) && !activeDay.has(k))) continue;
    put(a.patient_id, a.date);
  }
  return { last: best, calStart };
}
