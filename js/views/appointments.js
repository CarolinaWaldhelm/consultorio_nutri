// Página "Lembretes de consulta": enviar lembretes (com as consultas de hoje), estatísticas e mensagem.
import { html, useState, useEffect, useMemo, useRef } from '../lib/preact.js';
import { loadChart } from './charts.js';
import { supabase, run } from '../lib/db.js';
import { fmtDate, todayISO, nowHM } from '../lib/util.js';
import { loadAgenda, consultationEvents, matchEvent, hasEnded } from '../lib/agenda.js';
import { fillApptMessage, DEFAULT_APPT_MESSAGE, DEFAULT_RETURN_MESSAGE, fillReturnMessage, DEFAULT_RECENT_RETURN_MESSAGE, RECENT_RETURN_DAYS, DEFAULT_REBOOK_MESSAGE, fillRebookMessage, DEFAULT_NOSHOW_MESSAGE, fillNoShowMessage, WAIT_FIRST_MIN, WAIT_RETURN_MIN } from '../lib/questionnaires.js';
import { attendanceOf, reminderOutcomes } from '../lib/appointments.js';
import { syncSnapshot, cancelledEvents } from '../lib/snapshot.js';
import { ErrorBox, Loading, AutoText, MonthPick, CountUp } from './common.js';
import { ApptRemindersTab } from './apptreminders.js';

async function loadBase() {
  const [patients, settingsRows] = await Promise.all([
    run(supabase.from('patient_overview').select('*').order('name')),
    run(supabase.from('app_settings').select('*')),
  ]);
  return { patients, settings: Object.fromEntries(settingsRows.map((r) => [r.key, r.value])) };
}

/** Consultas que já passaram entre duas datas, com lembrete/resposta e comparecimento. */
async function loadPast(from, patients, to = null) {
  const today = todayISO();
  const now = nowHM();
  let events = null;
  try { events = await loadAgenda(); } catch { events = null; }
  let list;
  // Datas de consulta de cada paciente (passadas e futuras), para saber quem marcou de novo depois de desmarcar.
  const datesOf = new Map();
  const addDate = (id, d) => { if (id && d) { if (!datesOf.has(id)) datesOf.set(id, []); datesOf.get(id).push(d); } };
  if (events) {
    const far = new Date(); far.setDate(far.getDate() + 180);
    for (const ev of consultationEvents(events, from, far.toISOString().slice(0, 10))) addDate(matchEvent(ev, patients).patient?.id, ev.start);
  }
  for (const p of patients) { addDate(p.id, p.last_consult); addDate(p.id, p.next_consult); }
  if (events) {
    try { await syncSnapshot(events, patients); } catch { /* segue sem */ }
    list = consultationEvents(events, from, today).map((ev) => ({ ...ev, ...matchEvent(ev, patients), key: `${ev.uid}|${ev.start}` }));
    const keys = new Set(list.map((ev) => ev.key));
    const cancelled = await cancelledEvents(from, today, patients).catch(() => []);
    list = [...list, ...cancelled.filter((c) => !keys.has(c.key))];
  } else {
    const rows = await run(supabase.from('nutrium_appointments').select('*').gte('date', from).lte('date', today));
    const byId = new Map(patients.map((p) => [p.id, p]));
    list = rows.map((a) => ({ key: `n${a.id}|${a.date}`, start: a.date, time: a.start_time, endDate: a.date, endTime: a.end_time, patient: byId.get(a.patient_id) || null, patientName: byId.get(a.patient_id)?.name || '' }));
  }
  list = list.filter((ev) => (ev.cancelled ? ev.start <= today : hasEnded(ev, today, now)) && (!to || ev.start <= to));
  const [reminders, attendance, consults] = await Promise.all([
    run(supabase.from('appointment_reminders').select('*').gte('event_date', from)),
    run(supabase.from('appointment_attendance').select('*').gte('event_date', from)),
    run(supabase.from('consultations').select('patient_id, date').gte('date', from)),
  ]);
  const remByKey = new Map(reminders.map((r) => [r.event_key, r]));
  const attByKey = new Map(attendance.map((r) => [r.event_key, r]));
  const consultDays = new Set(consults.map((c) => `${c.patient_id}|${c.date}`));
  for (const c of consults) addDate(c.patient_id, c.date);
  const rebooked = (ev) => !!ev.movedTo || (ev.patient && (datesOf.get(ev.patient.id) || []).some((d) => d > ev.start));
  const items = list.map((ev) => {
    const reminder = remByKey.get(ev.key) || null;
    return { ...ev, reminder, rebooked: rebooked(ev), attendance: attendanceOf(ev, attByKey, consultDays, reminder) };
  })
    .sort((a, b) => (b.start + (b.time || '')).localeCompare(a.start + (a.time || '')));
  return { source: events ? 'google' : 'nutrium', items };
}

export function AppointmentsPage({ initialTab = 'enviar' }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState(initialTab === 'mensagem' ? 'mensagem' : 'enviar'); // estatísticas ficam no topo da aba Enviar
  const reload = () => loadBase().then(setData).catch(setError);
  useEffect(() => { reload(); }, []);

  if (error) return html`<${ErrorBox} error=${error} />`;
  if (!data) return html`<${Loading} />`;
  const tabs = [['enviar', '📲 Enviar lembretes'], ['mensagem', '⚙️ Mensagem']];
  return html`
    <div class="page-head"><h1>Lembretes de consulta</h1></div>
    <div class="seg tabs">${tabs.map(([k, l]) => html`<button class=${tab === k ? 'on' : ''} onClick=${() => { setTab(k); reload(); }}>${l}</button>`)}</div>
    ${tab === 'enviar' && html`<${StatsTab} data=${data} /><${ApptRemindersTab} data=${data} reload=${reload} />`}
    ${tab === 'mensagem' && html`<${MessageTab} data=${data} reload=${reload} />`}`;
}

// ---------------------------------------------------------------- Estatísticas

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const monthLabel = (ym) => { const [y, m] = ym.split('-').map(Number); return `${MONTHS[m - 1][0].toUpperCase()}${MONTHS[m - 1].slice(1)} de ${y}`; };
const lastDay = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
// Cores validadas (dataviz): verde = confirmaram, âmbar = não confirmaram; tom escuro = veio, claro = não veio.
const PIE = { cc: '#1a7f4e', cm: '#4fb380', sc: '#a8660a', sm: '#d99a2b' };

/** Pizza em dois anéis: dentro, confirmaram × não confirmaram; fora, quem veio e quem não veio em cada grupo. */
export function ConfirmPie({ st, total }) {
  const canvas = useRef(null), chart = useRef(null);
  const c = st.confirmed, s = st.silent;
  const outer = [c.came, c.missed, s.came, s.missed], inner = [c.came + c.missed, s.came + s.missed];
  // O gráfico fica montado: ao trocar de mês, as fatias deslizam até os valores novos.
  useEffect(() => {
    let alive = true;
    loadChart().then((Chart) => {
      if (!alive || !canvas.current) return;
      if (chart.current) { chart.current.data.datasets[0].data = outer; chart.current.data.datasets[1].data = inner; chart.current.update(); return; }
      const names = ['Confirmou e veio', 'Confirmou e não veio', 'Não confirmou e veio', 'Não confirmou e não veio'];
      chart.current = new Chart(canvas.current, {
        type: 'doughnut',
        data: {
          labels: names,
          datasets: [
            { data: outer, backgroundColor: [PIE.cc, PIE.cm, PIE.sc, PIE.sm], borderColor: '#fff', borderWidth: 3, borderRadius: 5, hoverOffset: 6, weight: 1.3 },
            { data: inner, backgroundColor: [PIE.cc, PIE.sc], borderColor: '#fff', borderWidth: 3, borderRadius: 5, hoverOffset: 4, weight: 1 },
          ],
        },
        options: {
          responsive: true, maintainAspectRatio: false, cutout: '44%', layout: { padding: 6 },
          animation: { duration: 850, easing: 'easeOutCubic', animateRotate: true, animateScale: false },
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: '#1f2a24', displayColors: false,
              callbacks: {
                title: () => '',
                label: (it) => {
                  const t = it.chart.data.datasets[0].data.reduce((a, b) => a + b, 0);
                  const lbl = it.datasetIndex === 0 ? names[it.dataIndex] : ['Confirmaram', 'Não confirmaram'][it.dataIndex];
                  return `${lbl}: ${it.raw} (${t ? Math.round((it.raw / t) * 100) : 0}%)`;
                },
              },
            },
          },
        },
      });
    });
    return () => { alive = false; };
  }, [outer.join(',')]);
  useEffect(() => () => { chart.current?.destroy(); chart.current = null; }, []);
  return html`<div class="pie-box">
    <canvas ref=${canvas} role="img" aria-label="Pizza: confirmaram e não confirmaram, e quem veio em cada grupo"></canvas>
    <div class="donut-center donut-center-sm"><strong><${CountUp} value=${total} /></strong><span>consultas</span></div>
  </div>`;
}

function StatsTab({ data }) {
  const today = todayISO();
  const thisMonth = today.slice(0, 7);
  const [first, setFirst] = useState(undefined); // data do primeiro lembrete enviado
  useEffect(() => {
    run(supabase.from('appointment_reminders').select('event_date').order('event_date').limit(1))
      .then((r) => setFirst(r[0]?.event_date || null)).catch(() => setFirst(null));
  }, []);
  // Estatística do mês (zera na virada do mês); dá para ver os meses anteriores.
  const [ym, setYm] = useState(thisMonth);
  const firstYm = (first || today).slice(0, 7);
  const [past, setPast] = useState(null);
  const [busy, setBusy] = useState(false);
  const want = useRef(null);
  // Só as consultas que receberam lembrete, a partir do primeiro lembrete enviado.
  useEffect(() => {
    if (first === undefined) return;
    // Troca de mês sem apagar a tela: os números antigos ficam (meio apagados) até chegarem os novos.
    want.current = ym;
    const done = (v) => { if (want.current !== ym) return; setPast(v); setBusy(false); };
    if (!first) { done({ items: [] }); return; }
    const from = [`${ym}-01`, first].sort().pop();
    const to = [lastDay(ym), today].sort()[0];
    if (from > to) { done({ items: [] }); return; }
    setBusy(true);
    loadPast(from, data.patients, to).then(done).catch(() => done({ items: [] }));
  }, [first, ym]);
  const items = useMemo(() => (past ? past.items.filter((i) => i.patient && i.reminder) : []), [past]);
  const st = useMemo(() => reminderOutcomes(items), [items]);
  const p = (v) => html`<${CountUp} value=${v} suffix="%" />`;
  const Row = (label, n, rate, note, tone) => html`
    <tr><td>${label}</td><td class=${'num strong ' + (tone ? 'tone-' + tone : '')}>${N(n)}</td><td class="num">${p(rate)}</td><td class="muted small hide-sm">${note}</td></tr>`;
  const known = st.confirmed.came + st.confirmed.missed + st.silent.came + st.silent.missed;
  const pc = (n) => html`<${CountUp} value=${known ? Math.round((n / known) * 100) : null} suffix="%" />`;
  const N = (n) => html`<${CountUp} value=${n} />`;
  const Leg = (color, label, n, ofGroup) => html`<li><i style=${'background:' + color}></i><span>${label}</span><strong>${N(n)}</strong><span class="muted small">${ofGroup}</span></li>`;

  return html`
    <section class=${'card' + (busy ? ' is-loading' : '')}>
      <div class="card-title-row">
        <h2 class="card-title">📊 Confirmação e comparecimento</h2>
        <${MonthPick} value=${ym} onChange=${setYm} min=${firstYm} max=${thisMonth} />
      </div>
      ${!past ? html`<${Loading} />` : known === 0 ? html`<p class="muted">Nenhuma consulta com lembrete e comparecimento marcado em ${monthLabel(ym).toLowerCase()}.</p>` : html`
        <div class="pie-row">
          <${ConfirmPie} st=${st} total=${known} />
          <div class="pie-legend">
            <div class="pie-group"><strong>✅ Confirmaram</strong> <span class="muted small">${N(st.confirmed.came + st.confirmed.missed)} · ${pc(st.confirmed.came + st.confirmed.missed)}</span></div>
            <ul>
              ${Leg(PIE.cc, 'Confirmaram e vieram', st.confirmed.came, html`${p(st.confirmed.cameRate)} do grupo`)}
              ${Leg(PIE.cm, 'Confirmaram e não vieram', st.confirmed.missed, html`${p(st.confirmed.missedRate)} do grupo`)}
            </ul>
            <div class="pie-group"><strong>⏳ Não confirmaram</strong> <span class="muted small">${N(st.silent.came + st.silent.missed)} · ${pc(st.silent.came + st.silent.missed)}</span></div>
            <ul>
              ${Leg(PIE.sc, 'Não confirmaram e vieram', st.silent.came, html`${p(st.silent.cameRate)} do grupo`)}
              ${Leg(PIE.sm, 'Não confirmaram e não vieram', st.silent.missed, html`${p(st.silent.missedRate)} do grupo`)}
            </ul>
            <p class="muted small" style="margin:6px 0 0">${known} consulta(s) com lembrete em ${monthLabel(ym).toLowerCase()}. “Não veio” inclui quem desmarcou depois de confirmar.${st.pending > 0 ? ` ${st.pending} ainda sem “Veio / Faltou” marcado (fora da conta).` : ''}</p>
          </div>
        </div>
        <details class="stats-more">
          <summary>Ver detalhes do mês</summary>
          <table class="table stats-table">
            <thead><tr><th>Situação</th><th class="num">Consultas</th><th class="num">%</th><th class="hide-sm">Como conta</th></tr></thead>
            <tbody>
              ${Row('⚡ Desmarcou em cima da hora', st.lastMinute, st.lastMinuteRate, 'cancelou no dia da consulta ou depois de confirmar', '')}
              ${Row('✖ Falta sem aviso', st.noShow, st.noShowRate, 'não avisou, não pediu para remarcar, não apareceu', 'bad')}
            </tbody>
          </table>
          <p class="muted small" style="margin:4px 0 0">% sobre os <strong>${st.total}</strong> lembrete(s) enviado(s) para consultas de ${monthLabel(ym).toLowerCase()} que já aconteceram.</p>
        </details>`}
    </section>`;
}

// ---------------------------------------------------------------- Mensagem

function MessageTab({ data, reload }) {
  const [appt, setAppt] = useState(data.settings.whatsapp_appt_message || DEFAULT_APPT_MESSAGE);
  const [ret, setRet] = useState(data.settings.whatsapp_return_message || DEFAULT_RETURN_MESSAGE);
  const [recent, setRecent] = useState(data.settings.whatsapp_return_message_recent || DEFAULT_RECENT_RETURN_MESSAGE);
  const [reb, setReb] = useState(data.settings.whatsapp_rebook_message || DEFAULT_REBOOK_MESSAGE);
  const [noshow, setNoshow] = useState(data.settings.whatsapp_noshow_message || DEFAULT_NOSHOW_MESSAGE);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState(null);
  const tomorrow = (() => { const d = new Date(todayISO() + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); })();
  const hasConfirm = /\[link de confirma[cç][aã]o\]/i.test(appt);

  async function save() {
    try {
      await run(supabase.from('app_settings').upsert([{ key: 'whatsapp_appt_message', value: appt }, { key: 'whatsapp_return_message', value: ret }, { key: 'whatsapp_return_message_recent', value: recent }, { key: 'whatsapp_rebook_message', value: reb }, { key: 'whatsapp_noshow_message', value: noshow }]));
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
      reload();
    } catch (err) { setError(err); }
  }

  return html`
    <section class="card">
      <h2 class="card-title">Mensagem do lembrete de consulta</h2>
      <p class="muted small">Use <strong>[Nome]</strong>, <strong>[Quando]</strong> (vira “amanhã”, “hoje” ou “na segunda-feira”), <strong>[Data]</strong>,
        <strong>[Hora]</strong>, <strong>[Link da consulta]</strong> (videochamada do evento; se não houver, a linha some) e
        <strong>[Link de confirmação]</strong> (o link para o paciente confirmar).</p>
      ${!hasConfirm && html`
        <div class="alert">Sem <strong>[Link de confirmação]</strong>, o paciente não recebe o link para confirmar e as estatísticas ficam sem dados.
          <button class="link-btn" onClick=${() => setAppt(appt.trimEnd() + '\n\nPode confirmar sua presença por aqui?\n👉 [Link de confirmação]')}>Incluir o link no final</button></div>`}
      <${AutoText} rich rows=${8} value=${appt} onInput=${setAppt} />
      <h3 class="calc-step">Como fica</h3>
      <div class="quote">${fillApptMessage(appt, { name: 'Maria Silva', date: tomorrow, time: '14:30', link: 'https://meet.google.com/abc-defg-hij', confirm: 'https://…/c.html?t=…' })}</div>
      <${ErrorBox} error=${error} />
      <div class="actions" style="justify-content:flex-start">
        <button class="btn btn-primary" onClick=${save}>💾 Salvar</button>
        ${saved && html`<span class="muted small">✓ Salvo</span>`}
        <button class="btn btn-ghost btn-sm" onClick=${() => setAppt(DEFAULT_APPT_MESSAGE)}>Voltar ao texto original</button>
      </div>
    </section>
    <section class="card">
      <h2 class="card-title">Mensagem de retorno — até ${RECENT_RETURN_DAYS} dias da última consulta</h2>
      <p class="muted small">Usada na lista “Sem consulta remarcada” para quem teve a última consulta há ${RECENT_RETURN_DAYS} dias ou menos
        (ainda dentro do prazo de retorno). Use <strong>[Nome]</strong> e <strong>[Dias]</strong>.</p>
      <${AutoText} rich rows=${6} value=${recent} onInput=${setRecent} />
      <h3 class="calc-step">Como fica</h3>
      <div class="quote">${fillReturnMessage(recent, 'Maria Silva', 35)}</div>
      <div class="actions" style="justify-content:flex-start">
        <button class="btn btn-primary" onClick=${save}>💾 Salvar</button>
        ${saved && html`<span class="muted small">✓ Salvo</span>`}
        <button class="btn btn-ghost btn-sm" onClick=${() => setRecent(DEFAULT_RECENT_RETURN_MESSAGE)}>Voltar ao texto original</button>
      </div>
    </section>
    <section class="card">
      <h2 class="card-title">Mensagem de retorno — mais de ${RECENT_RETURN_DAYS} dias da última consulta</h2>
      <p class="muted small">Usada na lista “Sem consulta remarcada” para quem teve a última consulta há mais de ${RECENT_RETURN_DAYS} dias.
        Use <strong>[Nome]</strong> para o primeiro nome e <strong>[Dias]</strong> para os dias desde a última consulta.</p>
      <${AutoText} rich rows=${7} value=${ret} onInput=${setRet} />
      <h3 class="calc-step">Como fica</h3>
      <div class="quote">${fillReturnMessage(ret, 'Maria Silva', 63)}</div>
      <div class="actions" style="justify-content:flex-start">
        <button class="btn btn-primary" onClick=${save}>💾 Salvar</button>
        ${saved && html`<span class="muted small">✓ Salvo</span>`}
        <button class="btn btn-ghost btn-sm" onClick=${() => setRet(DEFAULT_RETURN_MESSAGE)}>Voltar ao texto original</button>
      </div>
    </section>
    <section class="card">
      <h2 class="card-title">Mensagem para quem cancelou</h2>
      <p class="muted small">Usada no botão “📋 Mensagem para remarcar” das consultas canceladas, em “Consultas de hoje”. Use <strong>[Nome]</strong> para o primeiro nome e
        <strong>[Data]</strong> para quando era a consulta: vira sozinho “de hoje”, “de amanhã”, “de ontem” ou “do dia 25/11”.</p>
      <${AutoText} rich rows=${6} value=${reb} onInput=${setReb} />
      <h3 class="calc-step">Como fica</h3>
      <div class="quote">${fillRebookMessage(reb, 'Maria Silva', todayISO())}</div>
      <div class="actions" style="justify-content:flex-start">
        <button class="btn btn-primary" onClick=${save}>💾 Salvar</button>
        ${saved && html`<span class="muted small">✓ Salvo</span>`}
        <button class="btn btn-ghost btn-sm" onClick=${() => setReb(DEFAULT_REBOOK_MESSAGE)}>Voltar ao texto original</button>
      </div>
    </section>
    <section class="card">
      <h2 class="card-title">Mensagem para quem faltou</h2>
      <p class="muted small">Aparece (📋 e 📲) quando você marca <strong>Faltou</strong> em “Consultas de hoje”. Use <strong>[Nome]</strong> e
        <strong>[Minutos]</strong>: vira sozinho ${WAIT_FIRST_MIN} na primeira consulta e ${WAIT_RETURN_MIN} no retorno.</p>
      <${AutoText} rich rows=${6} value=${noshow} onInput=${setNoshow} />
      <h3 class="calc-step">Como fica (primeira consulta)</h3>
      <div class="quote">${fillNoShowMessage(noshow, 'Maria Silva', true)}</div>
      <h3 class="calc-step">Como fica (retorno)</h3>
      <div class="quote">${fillNoShowMessage(noshow, 'Maria Silva', false)}</div>
      <div class="actions" style="justify-content:flex-start">
        <button class="btn btn-primary" onClick=${save}>💾 Salvar</button>
        ${saved && html`<span class="muted small">✓ Salvo</span>`}
        <button class="btn btn-ghost btn-sm" onClick=${() => setNoshow(DEFAULT_NOSHOW_MESSAGE)}>Voltar ao texto original</button>
      </div>
    </section>`;
}
