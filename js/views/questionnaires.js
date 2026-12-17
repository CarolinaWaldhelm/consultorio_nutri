// Aba Questionários: envios de hoje, modelos, log de envios e configurações de envio.
import { html, useState, useEffect, useMemo, useRef } from '../lib/preact.js';
import { attendedLastConsult } from '../lib/attended.js';
import { loadChart } from './charts.js';
import { supabase, run } from '../lib/db.js';
import { fmtDate, daysBetween, todayISO, daysAgoLabel, norm } from '../lib/util.js';
import { loadAgenda, consultationEvents, matchEvent, windowDays } from '../lib/agenda.js';
import {
  sinceConsult,
  planSends, consultSoonIds, newToken, formLink, channelColumn, sendStatus, fillMessage, whatsappUrl, whatsappNumber, dateOf, responseStats, durationLabel, durationText,
  DEFAULT_FREQUENCY, DEFAULT_START_DATE, DEFAULT_MESSAGE, QUESTION_TYPES, secondTryIds,
} from '../lib/questionnaires.js';
import { Modal, Field, ErrorBox, Loading, AutoText, usePaged, CopyName, usePeriod, monthFull, Stepper, TextTabs, CountUp } from './common.js';
import { deliverNutrium } from '../lib/nutriumext.js';

export async function loadQuestionnaireData() {
  const [patients, questionnaires, sends, settingsRows] = await Promise.all([
    run(supabase.from('patient_overview').select('*').order('name')),
    run(supabase.from('questionnaires').select('*').order('created_at', { ascending: false })),
    run(supabase.from('questionnaire_sends').select('*').order('created_at', { ascending: false })),
    run(supabase.from('app_settings').select('*')),
  ]);
  const settings = Object.fromEntries(settingsRows.map((r) => [r.key, r.value]));
  let agendaPairs = [];
  let events = null;
  try {
    events = await loadAgenda();
    if (events) {
      const { from, to } = windowDays(7);
      agendaPairs = consultationEvents(events, from, to)
        .map((ev) => [ev.start, matchEvent(ev, patients).patient?.id]).filter(([, id]) => id);
    }
  } catch { events = null; /* sem agenda: usa só a planilha */ }
  // Questionários contam só consultas que aconteceram de verdade (consulta cancelada não vale como "última consulta").
  const { last } = await attendedLastConsult(patients, events);
  const qPatients = patients.map((p) => ({ ...p, last_consult_listed: p.last_consult, last_consult: last.get(p.id) || null }));
  return { patients: qPatients, questionnaires, sends, settings, agendaPairs };
}

/** "2 de 3 respondidos" desde a última consulta (short: versão curta para a lista de enviados). */
function SinceTag(x, short = false) {
  if (!x || !x.sent) return html`<span class="muted small">nenhum ainda</span>`;
  const t = `${x.answered} de ${x.sent} respondido${x.sent === 1 ? '' : 's'}`;
  return html`<span class=${'since-tag' + (x.answered === x.sent ? ' all' : x.answered === 0 ? ' none' : '')} title=${`Desde a consulta de ${fmtDate(x.since)}: ${x.sent} enviado(s), ${x.answered} respondido(s)`}>${t}${short ? ' desde a consulta' : ''}</span>`;
}

export function sendPlan(data, today = todayISO()) {
  const frequency = Number(data.settings.questionnaire_frequency_days) || DEFAULT_FREQUENCY;
  const soonIds = consultSoonIds(data.patients, data.agendaPairs);
  const startDate = data.settings.questionnaire_start_date || DEFAULT_START_DATE;
  return { frequency, startDate, ...planSends({ patients: data.patients, sends: data.sends, soonIds, frequency, startDate, today }) };
}

export function QuestionnairesPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('envios');
  const [justSent, setJustSent] = useState([]); // envios feitos agora (aparecem na lista sem recarregar a página)

  const reload = () => loadQuestionnaireData().then(setData).catch(setError);
  useEffect(() => { reload(); }, []);

  if (error) return html`<${ErrorBox} error=${error} />`;
  if (!data) return html`<${Loading} />`;

  const tabs = [['envios', '📨 Envios e respostas'], ['modelos', '🧩 Modelos'], ['config', '⚙️ Mensagem e frequência']];
  const ids = new Set(data.sends.map((s) => s.id));
  const sends = [...justSent.filter((s) => !ids.has(s.id)), ...data.sends].filter((s) => !s._undone);
  const onSent = (row, undone = false) => setJustSent((l) => (undone ? l.filter((x) => x.id !== row.id) : [row, ...l]));
  return html`
    <div class="page-head"><h1>Questionários</h1></div>
    <div class="seg tabs">${tabs.map(([k, l]) => html`<button class=${tab === k ? 'on' : ''} onClick=${() => { setTab(k); setJustSent([]); reload(); }}>${l}</button>`)}</div>
    ${tab === 'envios' && html`
      <${StatsCard} data=${{ ...data, sends }} />
      <${SendsTab} data=${data} reload=${reload} goModels=${() => setTab('modelos')} onSent=${onSent} />
      <${SentList} data=${{ ...data, sends }} />`}
    ${tab === 'modelos' && html`<${ModelsTab} data=${data} reload=${reload} />`}
    ${tab === 'config' && html`<${ConfigTab} data=${data} reload=${reload} />`}`;
}

// ---------------------------------------------------------------- Envios de hoje

function SendsTab({ data, reload, goModels, onSent = () => {} }) {
  const plan = useMemo(() => sendPlan(data), [data]);
  const [selected, setSelected] = useState(() => new Set(plan.due.map((d) => d.patient.id)));
  // Quem entrar na lista depois (ao atualizar) já vem marcado; desmarcados por você continuam desmarcados.
  const seen = useRef(new Set(plan.due.map((d) => d.patient.id)));
  useEffect(() => {
    const fresh = plan.due.map((d) => d.patient.id).filter((id) => !seen.current.has(id));
    if (fresh.length) { fresh.forEach((id) => seen.current.add(id)); setSelected((s) => new Set([...s, ...fresh])); }
  }, [plan]);
  const [queue, setQueue] = useState(null); // { ids: [...], pos } durante o envio
  const [sent, setSent] = useState({}); // patientId -> envio criado agora
  const [error, setError] = useState(null);
  const def = data.questionnaires.find((q) => q.is_default && q.active);
  const message = data.settings.whatsapp_message || DEFAULT_MESSAGE;
  const byId = new Map(plan.due.map((d) => [d.patient.id, d.patient]));
  const dueBy = Object.fromEntries(plan.due.map((d) => [d.patient.id, d]));

  const toggle = (id) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const pending = plan.due.filter((d) => !sent[d.patient.id]);
  const allOn = pending.length > 0 && pending.every((d) => selected.has(d.patient.id));

  // via 'whatsapp': abre a conversa; via 'copy': copia a mensagem para colar no chat da Nutrium.
  // Nos dois casos o envio já fica registrado.
  async function sendOne(p, via = 'whatsapp') {
    const token = newToken();
    const text = fillMessage(message, p.name, formLink(token, via));
    // Abre a janela / copia já no clique (o navegador bloqueia depois).
    const win = via === 'whatsapp' ? window.open('', '_blank') : null;
    try {
      // Primeiro registra o envio; só depois copia/abre a mensagem. Assim um link nunca sai sem estar salvo
      // (antes, se o registro falhasse, a mensagem já tinha sido copiada com um link que não existia: "link inválido").
      const [row] = await run(supabase.from('questionnaire_sends').insert({ patient_id: p.id, questionnaire_id: def.id, token, [channelColumn(via)]: new Date().toISOString() }).select('*'));
      if (via === 'copy') await deliverNutrium({ name: p.name, kind: 'questionario', text });
      // O link anterior, se ainda não respondido, vence.
      await run(supabase.from('questionnaire_sends').update({ expired_at: new Date().toISOString() })
        .eq('patient_id', p.id).is('answered_at', null).is('expired_at', null).neq('id', row.id));
      setSent((d) => ({ ...d, [p.id]: { ...row, via } }));
      onSent(row);
      if (via === 'whatsapp') {
        const url = whatsappUrl(p.phone, text);
        if (win) win.location.href = url; else window.open(url, '_blank');
      }
      return true;
    } catch (err) {
      win?.close();
      setError(err);
      return false;
    }
  }

  function startQueue() {
    const ids = plan.due.map((d) => d.patient.id).filter((id) => selected.has(id) && !sent[id]);
    if (ids.length) setQueue({ ids, pos: 0 });
  }
  // Fila: 📋 Nutrium e 📲 WhatsApp podem ir os dois para o mesmo paciente (mesmo link). Só passa para o próximo
  // quando os dois foram feitos (ou quando não tem WhatsApp), ou pelo "Próximo →".
  const queueNext = () => setQueue((q) => (q.pos + 1 >= q.ids.length ? null : { ...q, pos: q.pos + 1, done: {} }));
  async function queueSend(via = 'whatsapp') {
    const p = byId.get(queue.ids[queue.pos]);
    const row = sent[p.id];
    let ok;
    if (!row) ok = await sendOne(p, via);
    else {
      // Já mandado pelo outro canal: mesma mensagem e mesmo link, só anota este canal.
      const text = fillMessage(message, p.name, formLink(row.token, via));
      if (via === 'whatsapp') window.open(whatsappUrl(p.phone, text), '_blank');
      else await deliverNutrium({ name: p.name, kind: 'questionario', text });
      const now = new Date().toISOString();
      try {
        await run(supabase.from('questionnaire_sends').update({ [channelColumn(via)]: now }).eq('id', row.id));
        setSent((d) => ({ ...d, [p.id]: { ...d[p.id], [channelColumn(via)]: now } }));
      } catch (err) { setError(err); }
      ok = true;
    }
    if (!ok) return;
    const done = { ...(queue.done || {}), [via]: true };
    const both = done.copy && (done.whatsapp || !whatsappNumber(p.phone));
    if (both) queueNext(); else setQueue((q) => ({ ...q, done }));
  }
  const queueSkip = queueNext;

  async function stopFor(p) {
    if (!confirm(`Não enviar mais questionários para ${p.name}? Dá para reativar na ficha do paciente (seção Questionários).`)) return;
    await run(supabase.from('patients').update({ questionnaires_active: false }).eq('id', p.id));
    reload();
  }

  async function undo(p) {
    const row = sent[p.id];
    if (!confirm(`Desfazer o envio para ${p.name}? O link deixa de funcionar.`)) return;
    await run(supabase.from('questionnaire_sends').delete().eq('id', row.id));
    setSent((d) => { const n = { ...d }; delete n[p.id]; return n; });
    onSent(row, true);
  }


  if (!def) {
    return html`
      <section class="card empty">
        <h2>Ainda não há questionário padrão</h2>
        <p>Crie o questionário (ou use o exemplo pronto) em “Modelos” e marque como padrão.</p>
        <button class="btn btn-primary" onClick=${goModels}>Ir para Modelos</button>
      </section>`;
  }

  const sentCount = Object.keys(sent).filter((k) => !k.startsWith('r:')).length;
  const selCount = pending.filter((d) => selected.has(d.patient.id)).length;
  const current = queue && byId.get(queue.ids[queue.pos]);

  return html`
    <${ErrorBox} error=${error} />

    ${current && html`
      <section class="card send-queue">
        <div class="muted small">Enviando ${queue.pos + 1} de ${queue.ids.length}</div>
        <h2>${current.name}</h2>
        <p class="muted small">📋 copia a mensagem para colar no chat da Nutrium · 📲 abre o WhatsApp com a mesma mensagem e o mesmo link. Dá para fazer os dois: passa para o próximo quando os dois estiverem feitos, ou use “Próximo →” para mandar só por um.</p>
        <div class="row-actions" style="justify-content:flex-start">
          <button class=${'btn ' + (queue.done?.copy ? 'btn-done' : 'btn-primary')} onClick=${() => queueSend('copy')}>${queue.done?.copy ? '✓ Copiado para a Nutrium' : '📋 Copiar para a Nutrium'}</button>
          <button class=${'btn ' + (queue.done?.whatsapp ? 'btn-done' : 'btn-primary')} disabled=${!whatsappNumber(current.phone)} onClick=${() => queueSend('whatsapp')}>${queue.done?.whatsapp ? '✓ WhatsApp aberto' : `📲 Abrir WhatsApp de ${current.name.split(' ')[0]}`}</button>
          ${queue.done?.copy || queue.done?.whatsapp
            ? html`<button class="btn" onClick=${queueNext}>Próximo →</button>`
            : html`<button class="btn btn-ghost" onClick=${queueSkip}>Pular</button>`}
          <button class="btn btn-ghost" onClick=${() => setQueue(null)}>Parar</button>
        </div>
      </section>`}

    <section class="card">
      <div class="card-title-row">
        <h2 class="card-title">📨 Envios de hoje <span class="muted small">(${plan.due.length}${sentCount ? ` · ${sentCount} enviado(s)` : ''})</span></h2>
        <span class="muted small">Questionário: <strong>${def.name}</strong> · ${plan.frequency} dias após a última consulta ou o último questionário</span>
      </div>
      ${plan.due.length === 0 && html`<p class="muted" style="margin:0">Ninguém para receber hoje. 🎉</p>`}
      ${plan.due.length > 0 && html`
        <div class="row-actions" style="justify-content:flex-start;margin-bottom:8px">
          <button class="btn btn-sm" disabled=${!pending.length} onClick=${() => setSelected(new Set(pending.map((d) => d.patient.id)))}>☑ Marcar todos</button>
          <button class="btn btn-sm" disabled=${!selCount} onClick=${() => setSelected(new Set())}>☐ Desmarcar todos</button>
          <span class="spacer"></span>
          <button class="btn btn-primary" disabled=${!selCount || !!queue} onClick=${startQueue}>Enviar para os selecionados (${selCount})</button>
        </div>
        <table class="table">
          <thead><tr><th style="width:36px"><input type="checkbox" aria-label="Marcar ou desmarcar todos" checked=${allOn} disabled=${!pending.length}
            onChange=${() => setSelected(allOn ? new Set() : new Set(pending.map((d) => d.patient.id)))} /></th><th>Paciente</th><th>Última consulta</th><th title="Questionários respondidos desde a última consulta">Desde a consulta</th><th>Último questionário</th><th></th></tr></thead>
          <tbody>
            ${plan.due.map(({ patient: p }) => html`
              <tr class=${sent[p.id] ? 'row-sent' : ''}>
                <td><input type="checkbox" aria-label=${'Selecionar ' + p.name} disabled=${!!sent[p.id]} checked=${!!sent[p.id] || selected.has(p.id)} onChange=${() => toggle(p.id)} /></td>
                <td><a href=${'#/paciente/' + p.id}>${p.name}</a><${CopyName} name=${p.name} patient=${p} />${!whatsappNumber(p.phone) ? html` <span class="badge badge-warn" title="Sem telefone: dá para mandar pela Nutrium; salve o telefone na lista abaixo">sem telefone</span>` : ''}</td>
                <td>${fmtDate(p.last_consult)} <span class="muted small">(${daysAgoLabel(p.last_consult).toLowerCase()})</span></td>
                <td>${SinceTag(sinceConsult(data.sends, p.id, p.last_consult))}</td>
                <td>${(() => {
                  // Só conta o que foi enviado depois da última consulta: a consulta zera a situação.
                  const last = data.sends.filter((x) => x.patient_id === p.id && dateOf(x.created_at) >= p.last_consult && !(sent[p.id] && x.id === sent[p.id].id))
                    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
                  if (!last) return html`<span class="muted small">primeiro após a consulta</span>`;
                  const st = sendStatus(last);
                  const when = fmtDate(dateOf(last.sent_at)).slice(0, 5);
                  return st === 'respondido' ? html`<span class="badge badge-green">🟢 Respondido</span> <span class="muted small">(enviado ${when})</span>`
                    : st === 'pendente' ? html`<span class="badge badge-warn" title="Ainda no prazo, mas este envio já conta como 2ª tentativa">⚠️ 2ª tentativa</span> <span class="muted small">(o de ${when} ainda está sem resposta; se não responder este, para de receber)</span>`
                    : html`<span class="badge badge-warn" title="Não respondeu o questionário anterior. Se não responder este também, para de receber até a próxima consulta.">⚠️ 2ª tentativa</span> <span class="muted small">(não respondeu o de ${when}; se não responder este, para de receber)</span>`;
                })()}</td>
                <td class="row-actions">
                  ${sent[p.id]
                    ? html`<span class="badge badge-green">✓ Enviado</span>
                      ${sent[p.id].nutrium_at ? html`<span class="chan" title="Mandado pela Nutrium">✉️</span>` : ''}${sent[p.id].whatsapp_at ? html`<span class="chan" title="Mandado pelo WhatsApp">📲</span>` : ''}
                      <button class="btn btn-sm btn-ghost" onClick=${() => undo(p)}>Desfazer</button>`
                    : html`<button class="btn btn-sm" title="Copia a mensagem para colar no chat da Nutrium e já marca como enviado" onClick=${() => sendOne(p, 'copy')}>📋 Copiar</button>
                      <button class="btn btn-sm btn-ghost" title="Tira este paciente dos envios (dá para reativar na ficha)" onClick=${() => stopFor(p)}>Não enviar para este paciente</button>`}
                </td>
              </tr>`)}
          </tbody>
        </table>
        <p class="muted small">Confira a lista, desmarque quem não deve receber e clique em “Enviar para os selecionados”.
          O sistema vai um paciente por vez: em cada um você escolhe 📋 copiar (para colar na Nutrium) ou 📲 WhatsApp.
          O “📋 Copiar” da linha faz o mesmo só para aquele paciente. Copiou, já conta como enviado.</p>`}
    </section>

    ${plan.noPhone.length > 0 && html`<${PhoneRequest} items=${plan.noPhone} onSaved=${reload} onStop=${stopFor} onCopy=${(p) => sendOne(p, 'copy')} sent=${sent} />`}


    ${plan.autoPaused.length > 0 && html`
      <section class="card">
        <h2 class="card-title">⛔ Não responderam os 2 últimos <span class="muted small">(${plan.autoPaused.length}: pararam de receber)</span></h2>
        <p class="muted small">Pela regra, não recebem mais questionários até a próxima consulta. Vale um contato pessoal.</p>
        <table class="table">
          <tbody>
            ${plan.autoPaused.map(({ patient: p, sentDates }) => html`
              <tr>
                <td><a href=${'#/paciente/' + p.id}>${p.name}</a><${CopyName} name=${p.name} patient=${p} /></td>
                <td class="muted small">sem resposta aos envios de ${sentDates.map((d) => fmtDate(d)).join(' e ')}</td>
                <td class="muted small">última consulta ${fmtDate(p.last_consult)}</td>
                <td class="row-actions"><button class="btn btn-sm btn-ghost" onClick=${() => stopFor(p)}>Não enviar para este paciente</button></td>
              </tr>`)}
          </tbody>
        </table>
      </section>`}

    ${plan.soon.length > 0 && html`
      <p class="muted small">Com consulta hoje (no dia da consulta não se envia): ${plan.soon.map((x) => x.patient.name).join(', ')}.</p>`}`;
}

/** Pede o telefone de quem deveria receber hoje: digitou e salvou, o paciente vai para a lista de envio. */
function PhoneRequest({ items, onSaved, onStop, onCopy, sent = {} }) {
  const [values, setValues] = useState({});
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? items : items.slice(0, 10);

  async function save(p) {
    const v = (values[p.id] || '').trim();
    if (!whatsappNumber(v)) { setError(new Error(`Telefone de ${p.name} incompleto: use DDD + número (ex.: 11 98765-4321).`)); return; }
    setError(null);
    setBusy(p.id);
    try {
      await run(supabase.from('patients').update({ phone: v }).eq('id', p.id));
      await onSaved();
    } catch (err) {
      setError(err);
    }
    setBusy(null);
  }

  return html`
    <section class="card phone-request">
      <h2 class="card-title">📞 Atualize os telefones para enviar <span class="muted small">(${items.length} deveriam receber hoje)</span></h2>
      <p class="muted small">Estes pacientes já estão no prazo do questionário, mas não têm telefone. Eles também estão na lista de envio acima
        (só pela Nutrium: o botão do WhatsApp fica desativado). Digite o WhatsApp com DDD e salve para poder mandar pelos dois.
        Se não quiser enviar para alguém, use “Não enviar para este paciente”.</p>
      <${ErrorBox} error=${error} />
      <table class="table">
        <tbody>
          ${shown.map(({ patient: p }) => html`
            <tr>
              <td><a href=${'#/paciente/' + p.id}>${p.name}</a><${CopyName} name=${p.name} patient=${p} /></td>
              <td><input type="tel" class="phone-input" placeholder="11 98765-4321" value=${values[p.id] || ''}
                onInput=${(e) => setValues({ ...values, [p.id]: e.target.value })}
                onKeyDown=${(e) => e.key === 'Enter' && save(p)} /></td>
              <td class="row-actions">
                ${sent[p.id]
                  ? html`<span class="badge badge-green">✓ Enviado (copiado)</span>`
                  : html`<button class="btn btn-sm" title="Copia a mensagem para colar no chat da Nutrium e já marca como enviado" onClick=${() => onCopy(p)}>📋 Copiar</button>`}
                <button class="btn btn-sm btn-ghost" title="Tira este paciente dos envios (dá para reativar na ficha)" onClick=${() => onStop(p)}>Não enviar para este paciente</button>
                <button class="btn btn-sm btn-primary" disabled=${busy === p.id || !(values[p.id] || '').trim()} onClick=${() => save(p)}>${busy === p.id ? 'Salvando…' : 'Salvar'}</button>
              </td>
            </tr>`)}
        </tbody>
      </table>
      ${items.length > 10 && html`<button class="btn btn-sm btn-ghost show-more" onClick=${() => setShowAll(!showAll)}>${showAll ? 'Mostrar menos' : `Mostrar todos (${items.length})`}</button>`}
    </section>`;
}

// ---------------------------------------------------------------- Log


/** De todos os questionários enviados no período: % respondidos, % pendentes (no prazo) e % sem resposta (fecham 100%).
 *  A taxa por paciente fica só na ficha do paciente. */
// Cores validadas (dataviz): verde = respondidos, âmbar = pendentes, terracota = sem resposta.
const Q_PIE = ['#1a7f4e', '#d99a2b', '#b4532a'];
/** Rosca da taxa de resposta, com a % de respondidos no meio. */
function AnswerDonut({ counts, pct }) {
  const canvas = useRef(null), chart = useRef(null);
  // O gráfico fica montado: ao trocar de mês, as fatias deslizam até os valores novos.
  useEffect(() => {
    let alive = true;
    loadChart().then((Chart) => {
      if (!alive || !canvas.current) return;
      if (chart.current) { chart.current.data.datasets[0].data = [...counts]; chart.current.update(); return; }
      const names = ['Respondidos', 'Pendentes', 'Sem resposta'];
      chart.current = new Chart(canvas.current, {
        type: 'doughnut',
        data: { labels: names, datasets: [{ data: [...counts], backgroundColor: Q_PIE, borderColor: '#fff', borderWidth: 3, borderRadius: 6, hoverOffset: 6 }] },
        options: {
          responsive: true, maintainAspectRatio: false, cutout: '66%', layout: { padding: 6 },
          animation: { duration: 850, easing: 'easeOutCubic', animateRotate: true, animateScale: false },
          plugins: {
            legend: { display: false },
            tooltip: { backgroundColor: '#1f2a24', displayColors: false, callbacks: { title: () => '', label: (it) => { const t = it.dataset.data.reduce((a, b) => a + b, 0); return `${names[it.dataIndex]}: ${it.raw} (${t ? Math.round((it.raw / t) * 100) : 0}%)`; } } },
          },
        },
      });
    });
    return () => { alive = false; };
  }, [counts.join(',')]);
  useEffect(() => () => { chart.current?.destroy(); chart.current = null; }, []);
  return html`<div class="pie-box donut-box">
    <canvas ref=${canvas} role="img" aria-label=${`Taxa de resposta: ${pct}% respondidos`}></canvas>
    <div class="donut-center"><strong><${CountUp} value=${pct} suffix="%" /></strong><span>respondidos</span></div>
  </div>`;
}

export function StatsCard({ data }) {
  const today = todayISO();
  const first = useMemo(() => data.sends.map((s) => dateOf(s.sent_at)).sort()[0] || today, [data]);
  // "Por mês": só os meses em que houve envio de questionário.
  const sendMonths = useMemo(() => data.sends.map((s) => dateOf(s.sent_at).slice(0, 7)), [data]);
  const [range, picker, pkey] = usePeriod(first, today, sendMonths);
  const st = useMemo(() => responseStats(data.sends, { sinceISO: range.from, untilISO: range.to }), [data, pkey]);
  const noAnswer = st.closed - st.answered;
  // Percentuais que somam 100%: o último é o que falta.
  const pA = st.total ? Math.round((st.answered / st.total) * 100) : 0;
  const pP = st.total ? Math.round((st.open / st.total) * 100) : 0;
  const pS = st.total ? 100 - pA - pP : 0;
  return html`
    <section class="card">
      <div class="card-title-row">
        <h2 class="card-title">📊 Taxa de resposta</h2>
        ${picker}
      </div>
      ${st.total === 0 && html`<p class="muted">Nenhum envio neste período.</p>`}
      ${st.total > 0 && html`
        <div class="pie-row">
          <${AnswerDonut} counts=${[st.answered, st.open, noAnswer]} pct=${pA} />
          <div class="pie-legend">
            <ul>
              <li title="De todos os questionários enviados no período, quantos foram respondidos."><i style=${'background:' + Q_PIE[0]}></i><span>Respondidos</span><strong><${CountUp} value=${st.answered} /></strong><span class="muted small"><${CountUp} value=${pA} suffix="%" /></span></li>
              <li title="Enviados há menos de 7 dias e ainda sem resposta: ainda podem responder."><i style=${'background:' + Q_PIE[1]}></i><span>Pendentes <span class="muted small">(menos de 7 dias)</span></span><strong><${CountUp} value=${st.open} /></strong><span class="muted small"><${CountUp} value=${pP} suffix="%" /></span></li>
              <li title="Passaram 7 dias (ou o link venceu) sem resposta."><i style=${'background:' + Q_PIE[2]}></i><span>Sem resposta <span class="muted small">(7 dias ou mais)</span></span><strong><${CountUp} value=${noAnswer} /></strong><span class="muted small"><${CountUp} value=${pS} suffix="%" /></span></li>
            </ul>
            <p class="muted small" style="margin:0 0 10px"><${CountUp} value=${st.total} /> questionário(s) enviado(s) no período.</p>
            <div class="stat" style="max-width:260px" title="Do momento em que o paciente abre o link até enviar as respostas (valor típico: metade preenche mais rápido, metade mais devagar).">
              <div class="stat-label">Tempo para preencher</div><div class="stat-value small-value">${st.fillCount ? durationText(st.fillMedianHours) : '–'}</div>
              <div class="stat-sub">${st.fillCount ? `de abrir o link a enviar · ${st.fillCount} resposta(s)` : 'conta a partir das próximas respostas'}</div></div>
          </div>
        </div>
        <p class="muted small">Contam todos os questionários enviados no período (inclusive as 2ª tentativas). A taxa de cada paciente fica na ficha dele.</p>`}
    </section>`;
}

const STATUS_FILTERS = [['todos', 'Todos'], ['respondido', '🟢 Respondidos'], ['pendente', '🟡 Pendentes'], ['vencido', '⚪ Sem resposta']];
const WHEN_FILTERS = [['mes', 'Mês'], ['all', 'Tudo']];
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const WEEKDAY = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const AHEAD = 14; // dá para olhar até 14 dias para frente (previsão de envios)
const statusOf = (s) => (sendStatus(s) === 'sem_resposta' ? 'vencido' : sendStatus(s));

/** Questionários já enviados, com filtro de situação e de período. "📋 Copiar de novo" para os pendentes. */
export function SentList({ data }) {
  const [viewing, setViewing] = useState(null);
  const [status, setStatus] = useState('todos');
  const [when, setWhen] = useState('dia'); // 'dia' (com setinhas; abre em hoje) · 'mes' · 'all'
  const [day, setDay] = useState(todayISO());
  const [ym, setYm] = useState(todayISO().slice(0, 7));
  const [q, setQ] = useState(''); // busca por nome: procura em todos os envios (ignora o período)
  const [copied, setCopied] = useState(null);
  const [patch, setPatch] = useState({}); // envios atualizados agora (canal), sem recarregar
  const [phones, setPhones] = useState({}); // telefones digitados agora
  const [phoneErr, setPhoneErr] = useState(null);
  const pById = useMemo(() => new Map(data.patients.map((p) => [p.id, { ...p, phone: phones[p.id] ?? p.phone }])), [data, phones]);
  const qById = useMemo(() => new Map(data.questionnaires.map((q) => [q.id, q])), [data]);
  const today = todayISO();
  const message = data.settings.whatsapp_message || DEFAULT_MESSAGE;
  // Meses com envios (mais recente primeiro), para a lista do filtro "Mês".
  const sendMonths = useMemo(() => [...new Set([today.slice(0, 7), ...data.sends.map((s) => dateOf(s.sent_at).slice(0, 7))])].sort().reverse(), [data]);
  const inWhen = (s) => {
    const d = dateOf(s.sent_at);
    return when === 'all' ? true : when === 'dia' ? d === day : d.slice(0, 7) === ym;
  };
  // Dia no futuro: previsão de quem vai precisar receber naquele dia (mesmas regras da lista "a enviar").
  const future = when === 'dia' && day > today && !q.trim();
  const forecast = useMemo(() => {
    if (!future) return null;
    const todayIds = new Set(sendPlan(data).due.map((d) => d.patient.id));
    return sendPlan(data, day).due.map((d) => ({ ...d, already: todayIds.has(d.patient.id) }));
  }, [future, day, data]);
  const goDay = (d) => { setWhen('dia'); setDay(d < addDays(today, AHEAD) ? d : addDays(today, AHEAD)); };
  const sends = data.sends.map((x) => (patch[x.id] ? { ...x, ...patch[x.id] } : x));
  const words = norm(q).split(' ').filter(Boolean);
  const byName = (x) => { const hay = norm(pById.get(x.patient_id)?.name || ''); return words.every((w) => hay.includes(w)); };
  const inPeriod = words.length ? sends.filter(byName) : sends.filter(inWhen);
  const secondIds = useMemo(() => secondTryIds(data.sends), [data]);
  const matches = (x, k) => (k === 'todos' ? true : statusOf(x) === k);
  const count = (k) => inPeriod.filter((x) => matches(x, k)).length;
  const rows = inPeriod.filter((x) => matches(x, status));
  const [shown, more] = usePaged(rows, status + when + day + ym + q);

  // Mandar de novo o mesmo link (não é envio novo), anotando o canal: ✉️ Nutrium ou 📲 WhatsApp.
  async function sendAgain(s, p, via) {
    const text = fillMessage(message, p.name, formLink(s.token, via));
    if (via === 'whatsapp') window.open(whatsappUrl(p.phone, text), '_blank');
    else {
      await deliverNutrium({ name: p.name, kind: 'questionario', text });
      setCopied(s.id);
      setTimeout(() => setCopied((x) => (x === s.id ? null : x)), 3000);
    }
    const now = new Date().toISOString();
    const col = channelColumn(via);
    setPatch((m) => ({ ...m, [s.id]: { ...(m[s.id] || {}), [col]: now } }));
    await run(supabase.from('questionnaire_sends').update({ [col]: now }).eq('id', s.id)).catch(() => {});
  }
  async function savePhone(p) {
    const v = (phones['new_' + p.id] || '').trim();
    if (!whatsappNumber(v)) { setPhoneErr(new Error(`Telefone de ${p.name} incompleto: use DDD + número (ex.: 11 98765-4321).`)); return; }
    setPhoneErr(null);
    try {
      await run(supabase.from('patients').update({ phone: v }).eq('id', p.id));
      setPhones((m) => ({ ...m, [p.id]: v }));
    } catch (err) { setPhoneErr(err); }
  }
  const chan = (x) => html`
    ${x.nutrium_at ? html`<span class="chan" title="Mandado pela Nutrium">✉️ ${fmtDate(dateOf(x.nutrium_at)).slice(0, 5)}</span>` : ''}
    ${x.whatsapp_at ? html`<span class="chan" title="Mandado pelo WhatsApp">📲 ${fmtDate(dateOf(x.whatsapp_at)).slice(0, 5)}</span>` : ''}`;

  return html`
    <section class="card">
      <div class="card-title-row">
        <h2 class="card-title">📋 Questionários enviados <span class="muted small">(${forecast ? forecast.length + " previstos" : rows.length})</span></h2>
        <div class="period-pick">
          <${TextTabs} options=${[['dia', 'Dia'], ['mes', 'Mês'], ['all', 'Tudo']]} value=${when} onChange=${setWhen} />
          ${when === 'dia' && html`<${Stepper} kind="date" value=${day} onChange=${goDay} max=${addDays(today, AHEAD)} back=${{ text: 'voltar para hoje', to: today }} />`}
          ${when === 'mes' && html`<${Stepper} kind="month" value=${ym} onChange=${setYm} min=${sendMonths[sendMonths.length - 1]} max=${today.slice(0, 7)} />`}
        </div>
      </div>
      <div class="sent-search">
        <input type="search" placeholder="🔍 Buscar paciente pelo nome (procura em todos os envios)" value=${q} onInput=${(e) => setQ(e.target.value)} aria-label="Buscar paciente" />
        ${words.length > 0 && html`<span class="muted small">Mostrando todos os envios de “${q.trim()}”, de qualquer data.</span>`}
      </div>
      ${forecast && html`
        <div class="forecast">
          <p class="small"><strong>Previsão para ${fmtDate(day)} (${WEEKDAY[new Date(day + 'T12:00:00Z').getUTCDay()]}):</strong> ${forecast.length
            ? `${forecast.length} paciente(s) para receber o questionário, se nada mudar até lá (nova consulta, resposta, envio de hoje).`
            : 'ninguém previsto para esse dia.'}</p>
          ${forecast.length > 0 && html`<ul class="forecast-list">${forecast.map((d) => html`<li>
            <a href=${'#/paciente/' + d.patient.id}>${d.patient.name}</a>
            ${d.secondTry ? html` <span class="badge badge-warn">2ª tentativa</span>` : ''}
            ${d.already ? html` <span class="muted small">(já está na lista de hoje)</span>` : ''}
          </li>`)}</ul>`}
        </div>`}
      ${!forecast && html`<div class="seg" style="margin-bottom:8px">${STATUS_FILTERS.map(([k, l]) => html`<button class=${status === k ? 'on' : ''} onClick=${() => setStatus(k)}>${l} (${count(k)})</button>`)}</div>`}
      <${ErrorBox} error=${phoneErr} />
      ${!forecast && rows.length === 0 && html`<p class="muted">${words.length ? 'Nenhum questionário enviado para esse nome. Se você mandou e a pessoa diz que o link é inválido, o envio não ficou registrado: ela deve aparecer de novo na lista “a enviar”, lá em cima, para mandar um link novo.' : 'Nenhum envio com esse filtro.'}</p>`}
      ${!forecast && rows.length > 0 && html`
        <div class="table-scroll">
          <table class="table">
            <thead><tr><th>Paciente</th><th>Enviado em</th><th>Situação</th><th></th></tr></thead>
            <tbody>
              ${shown.map((s) => {
                const p = pById.get(s.patient_id);
                const sent = dateOf(s.sent_at);
                const st = statusOf(s);
                return html`
                  <tr>
                    <td>${p ? html`<a href=${'#/paciente/' + p.id}>${p.name}</a><${CopyName} name=${p.name} patient=${p} />` : '—'}<div class="muted small">${qById.get(s.questionnaire_id)?.name || ''}${p?.last_consult ? html` · ${SinceTag(sinceConsult(data.sends, p.id, p.last_consult), true)}` : ''}</div></td>
                    <td>${sent === today ? 'hoje' : fmtDate(sent)}${secondIds.has(s.id) ? html` <span class="badge badge-warn" title="O questionário anterior ficou sem resposta">2ª tentativa</span>` : ''}
                      <div>${chan(s)}</div></td>
                    <td>
                      ${st === 'respondido'
                        ? html`<button class="badge badge-green as-link" title=${s.answered_via === 'whatsapp' ? 'Respondeu pelo link mandado no WhatsApp' : s.answered_via === 'nutrium' ? 'Respondeu pelo link mandado na Nutrium' : ''} onClick=${() => setViewing(s)}>🟢 Respondido (${daysAgoLabel(dateOf(s.answered_at)).toLowerCase()})${s.answered_via === 'whatsapp' ? ' · 📲' : s.answered_via === 'nutrium' ? ' · ✉️' : ''} · ver</button>`
                        : st === 'vencido'
                          ? html`<span class="badge">⚪ Sem resposta${s.expired_at ? ' (link vencido)' : ''}</span>`
                          : html`<span class="badge badge-warn">🟡 Pendente${sent === today ? '' : ` (há ${daysBetween(sent, today)} dia(s))`}</span>`}
                    </td>
                    <td class="row-actions">${st === 'pendente' && p && html`
                      <button class="btn btn-sm btn-ghost" title="Copia de novo a mensagem com o mesmo link, para colar na Nutrium (não conta como novo envio)" onClick=${() => sendAgain(s, p, 'copy')}>${copied === s.id ? '✓ Copiada' : '📋 Copiar de novo'}</button>
                      ${whatsappNumber(p.phone)
                        ? html`<button class="btn btn-sm btn-ghost" title="Abre o WhatsApp com a mensagem e o mesmo link (não conta como novo envio)" onClick=${() => sendAgain(s, p, 'whatsapp')}>📲 WhatsApp</button>`
                        : html`<span class="phone-inline">
                            <input type="tel" class="phone-input" placeholder="📞 DDD + número" aria-label=${'Telefone de ' + p.name} value=${phones['new_' + p.id] || ''}
                              onInput=${(e) => setPhones((m) => ({ ...m, ['new_' + p.id]: e.target.value }))} onKeyDown=${(e) => e.key === 'Enter' && savePhone(p)} />
                            <button class="btn btn-sm" disabled=${!(phones['new_' + p.id] || '').trim()} onClick=${() => savePhone(p)}>Salvar</button>
                          </span>`}`}</td>
                  </tr>`;
              })}
            </tbody>
          </table>
        </div>
        ${more}`}
    </section>
    ${viewing && html`<${ResponseModal} send=${viewing} questionnaire=${qById.get(viewing.questionnaire_id)} patient=${pById.get(viewing.patient_id)} onClose=${() => setViewing(null)} />`}`;
}

export function AnswersView({ questionnaire, answers }) {
  const qs = questionnaire?.questions || [];
  return html`${qs.map((q) => {
    const v = answers?.[q.id];
    if (v == null || v === '') return null;
    return html`<div class="qa"><div class="qa-q">${q.label}</div><div class="qa-a">${q.type === 'scale' ? html`<strong>${v}</strong> <span class="muted small">(de ${q.min} a ${q.max})</span>` : v}</div></div>`;
  })}`;
}

function ResponseModal({ send, questionnaire, patient, onClose }) {
  const [resp, setResp] = useState(null);
  useEffect(() => {
    run(supabase.from('questionnaire_responses').select('*').eq('send_id', send.id)).then((r) => setResp(r[0] || {}));
  }, [send.id]);
  return html`
    <${Modal} title=${`${patient?.name || ''} · ${fmtDate(dateOf(send.answered_at))}`} onClose=${onClose}>
      ${!resp ? html`<${Loading} />` : html`<${AnswersView} questionnaire=${questionnaire} answers=${resp.answers} />`}
    <//>`;
}

// ---------------------------------------------------------------- Modelos

const EXAMPLE = {
  name: 'Acompanhamento semanal',
  questions: [
    { type: 'scale', label: 'Como funcionou seu intestino nesta semana?', min: 0, max: 5, min_label: 'Não funcionou', max_label: 'Funcionou super bem' },
    { type: 'scale', label: 'Como foi a qualidade do seu sono?', min: 0, max: 5, min_label: 'Muito ruim', max_label: 'Excelente' },
    { type: 'scale', label: 'Quanto você conseguiu seguir o plano alimentar?', min: 0, max: 5, min_label: 'Nada', max_label: 'Totalmente' },
    { type: 'choice', label: 'Quanta água você bebeu por dia, em média?', options: ['Menos de 1 litro', '1 a 2 litros', 'Mais de 2 litros'] },
    { type: 'text', label: 'Conte como foi a sua semana (alimentação, rotina, dificuldades, conquistas)' },
  ],
};
const qid = () => 'q' + Math.random().toString(36).slice(2, 8);

function ModelsTab({ data, reload }) {
  const [editing, setEditing] = useState(null); // questionário (novo ou existente)
  const [error, setError] = useState(null);
  const sendCount = useMemo(() => {
    const m = new Map();
    for (const s of data.sends) m.set(s.questionnaire_id, (m.get(s.questionnaire_id) || 0) + 1);
    return m;
  }, [data]);

  async function act(fn) {
    setError(null);
    try { await fn(); await reload(); } catch (err) { setError(err); }
  }
  const makeDefault = (q) => act(async () => {
    await run(supabase.from('questionnaires').update({ is_default: false }).eq('is_default', true));
    await run(supabase.from('questionnaires').update({ is_default: true, active: true }).eq('id', q.id));
  });
  const toggleActive = (q) => act(() => run(supabase.from('questionnaires').update({ active: !q.active, is_default: q.active ? false : q.is_default }).eq('id', q.id)));
  const remove = (q) => confirm(`Apagar o modelo "${q.name}"?`) && act(() => run(supabase.from('questionnaires').delete().eq('id', q.id)));
  const duplicate = (q) => setEditing({ name: q.name + ' (nova versão)', questions: q.questions.map((x) => ({ ...x, id: qid() })) });

  return html`
    <${ErrorBox} error=${error} />
    <section class="card">
      <div class="card-title-row">
        <h2 class="card-title">Modelos de questionário</h2>
        <div class="row-actions">
          ${data.questionnaires.length === 0 && html`<button class="btn" onClick=${() => setEditing({ ...EXAMPLE, questions: EXAMPLE.questions.map((x) => ({ ...x, id: qid() })) })}>✨ Começar pelo exemplo</button>`}
          <button class="btn btn-primary" onClick=${() => setEditing({ name: '', questions: [] })}>➕ Criar novo questionário</button>
        </div>
      </div>
      <p class="muted small">Só um modelo é o <strong>padrão</strong> (é o que vai para todos). Um modelo que já foi enviado não pode ser editado, para não bagunçar o histórico:
        use “Nova versão a partir deste”, marque a nova como padrão e desative a antiga. As respostas antigas continuam guardadas.</p>
      ${data.questionnaires.length === 0 && html`<p class="muted">Nenhum modelo ainda.</p>`}
      <ul class="history">
        ${data.questionnaires.map((q) => {
          const used = sendCount.get(q.id) || 0;
          return html`
            <li class="history-item">
              <div class="history-row" style="cursor:default">
                <span>
                  <strong>${q.name}</strong>
                  ${q.is_default && html` <span class="badge badge-green">padrão</span>`}
                  ${!q.active && html` <span class="badge">inativo</span>`}
                  <span class="muted small"> · ${q.questions.length} pergunta(s) · ${used} envio(s)</span>
                </span>
                <span class="row-actions">
                  ${!q.is_default && q.active && html`<button class="btn btn-sm" onClick=${() => makeDefault(q)}>Definir como padrão</button>`}
                  ${used === 0
                    ? html`<button class="btn btn-sm" onClick=${() => setEditing(q)}>✏️ Editar</button>`
                    : html`<button class="btn btn-sm" onClick=${() => setEditing({ ...q, readOnly: true })}>👁️ Ver</button>`}
                  <button class="btn btn-sm" onClick=${() => duplicate(q)}>Nova versão a partir deste</button>
                  <button class="btn btn-sm btn-ghost" onClick=${() => toggleActive(q)}>${q.active ? 'Desativar' : 'Ativar'}</button>
                  ${used === 0 && html`<button class="btn btn-sm btn-danger-ghost" onClick=${() => remove(q)}>Apagar</button>`}
                </span>
              </div>
            </li>`;
        })}
      </ul>
    </section>
    ${editing && html`<${Editor} initial=${editing} isFirst=${data.questionnaires.length === 0} onClose=${() => setEditing(null)} onSaved=${async () => { setEditing(null); await reload(); }} />`}`;
}

function Editor({ initial, isFirst, onClose, onSaved }) {
  const [name, setName] = useState(initial.name || '');
  const [questions, setQuestions] = useState((initial.questions || []).map((q) => ({ ...q, id: q.id || qid() })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const ro = !!initial.readOnly;

  const upd = (i, patch) => setQuestions(questions.map((q, j) => (j === i ? { ...q, ...patch } : q)));
  const add = (type) => setQuestions([...questions, {
    id: qid(), type, label: '',
    ...(type === 'scale' ? { min: 0, max: 5, min_label: '', max_label: '' } : {}),
    ...(type === 'choice' ? { options: ['', ''] } : {}),
  }]);
  const move = (i, d) => { const n = [...questions]; [n[i], n[i + d]] = [n[i + d], n[i]]; setQuestions(n); };

  async function save() {
    setError(null);
    const clean = questions.map((q) => ({
      ...q,
      label: q.label.trim(),
      ...(q.type === 'scale' ? { min: Number(q.min), max: Number(q.max) } : {}),
      ...(q.type === 'choice' ? { options: q.options.map((o) => o.trim()).filter(Boolean) } : {}),
    }));
    if (!name.trim()) return setError(new Error('Dê um nome ao questionário.'));
    if (!clean.length) return setError(new Error('Adicione pelo menos uma pergunta.'));
    if (clean.some((q) => !q.label)) return setError(new Error('Há pergunta sem texto.'));
    if (clean.some((q) => q.type === 'scale' && !(Number.isInteger(q.min) && Number.isInteger(q.max) && q.max > q.min && q.max - q.min <= 10))) {
      return setError(new Error('Nas escalas, use números inteiros com o máximo maior que o mínimo (até 10 pontos).'));
    }
    if (clean.some((q) => q.type === 'choice' && q.options.length < 2)) return setError(new Error('Múltipla escolha precisa de pelo menos 2 opções.'));
    setBusy(true);
    try {
      if (initial.id) await run(supabase.from('questionnaires').update({ name: name.trim(), questions: clean }).eq('id', initial.id));
      else await run(supabase.from('questionnaires').insert({ name: name.trim(), questions: clean, is_default: isFirst }));
      await onSaved();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return html`
    <${Modal} title=${ro ? 'Questionário (somente leitura)' : initial.id ? 'Editar questionário' : 'Novo questionário'} onClose=${onClose} wide>
      ${ro && html`<div class="alert">Este modelo já foi enviado e não pode ser editado. Use “Nova versão a partir deste”.</div>`}
      <${Field} label="Nome do questionário"><input value=${name} disabled=${ro} onInput=${(e) => setName(e.target.value)} placeholder="Ex.: Acompanhamento semanal" /><//>
      ${questions.map((q, i) => html`
        <div class="q-edit">
          <div class="q-edit-head">
            <span class="badge">${i + 1}. ${QUESTION_TYPES[q.type]}</span>
            ${!ro && html`
              <span class="row-actions">
                <button class="btn btn-sm btn-ghost" disabled=${i === 0} onClick=${() => move(i, -1)}>↑</button>
                <button class="btn btn-sm btn-ghost" disabled=${i === questions.length - 1} onClick=${() => move(i, 1)}>↓</button>
                <button class="btn btn-sm btn-danger-ghost" onClick=${() => setQuestions(questions.filter((_, j) => j !== i))}>Remover</button>
              </span>`}
          </div>
          <input value=${q.label} disabled=${ro} placeholder="Texto da pergunta" onInput=${(e) => upd(i, { label: e.target.value })} />
          ${q.type === 'scale' && html`
            <div class="q-scale">
              <label>De <input type="number" value=${q.min} disabled=${ro} onInput=${(e) => upd(i, { min: e.target.value })} /></label>
              <label>a <input type="number" value=${q.max} disabled=${ro} onInput=${(e) => upd(i, { max: e.target.value })} /></label>
              <input value=${q.min_label || ''} disabled=${ro} placeholder="Legenda do mínimo (ex.: não funcionou)" onInput=${(e) => upd(i, { min_label: e.target.value })} />
              <input value=${q.max_label || ''} disabled=${ro} placeholder="Legenda do máximo (ex.: funcionou super bem)" onInput=${(e) => upd(i, { max_label: e.target.value })} />
            </div>`}
          ${q.type === 'choice' && html`
            <div class="q-options">
              ${q.options.map((o, k) => html`
                <div class="q-option">
                  <input value=${o} disabled=${ro} placeholder=${'Opção ' + (k + 1)} onInput=${(e) => upd(i, { options: q.options.map((x, m) => (m === k ? e.target.value : x)) })} />
                  ${!ro && q.options.length > 2 && html`<button class="btn btn-sm btn-ghost" onClick=${() => upd(i, { options: q.options.filter((_, m) => m !== k) })}>✕</button>`}
                </div>`)}
              ${!ro && html`<button class="btn btn-sm btn-ghost" onClick=${() => upd(i, { options: [...q.options, ''] })}>+ opção</button>`}
            </div>`}
        </div>`)}
      ${!ro && html`
        <div class="row-actions" style="justify-content:flex-start;margin:8px 0 4px">
          <button class="btn btn-sm" onClick=${() => add('scale')}>+ Escala (0 a 5)</button>
          <button class="btn btn-sm" onClick=${() => add('text')}>+ Texto livre</button>
          <button class="btn btn-sm" onClick=${() => add('choice')}>+ Múltipla escolha</button>
        </div>`}
      <${ErrorBox} error=${error} />
      <div class="actions">
        <button class="btn" onClick=${onClose}>${ro ? 'Fechar' : 'Cancelar'}</button>
        ${!ro && html`<button class="btn btn-primary" disabled=${busy} onClick=${save}>${busy ? 'Salvando…' : '💾 Salvar questionário'}</button>`}
      </div>
    <//>`;
}

// ---------------------------------------------------------------- Configurações de envio

function ConfigTab({ data, reload }) {
  const [freq, setFreq] = useState(String(data.settings.questionnaire_frequency_days || DEFAULT_FREQUENCY));
  const [start, setStart] = useState(data.settings.questionnaire_start_date || DEFAULT_START_DATE);
  const [msg, setMsg] = useState(data.settings.whatsapp_message || DEFAULT_MESSAGE);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState(null);

  async function save() {
    setError(null);
    const f = Number(freq);
    if (!Number.isInteger(f) || f < 1 || f > 60) return setError(new Error('A frequência deve ser um número de dias entre 1 e 60.'));
    const hasLink = (t) => /\[(link|inserir link do question[aá]rio)\]/i.test(t);
    if (!hasLink(msg)) return setError(new Error('A mensagem precisa ter [Link] no lugar onde vai o link do questionário.'));
    try {
      await run(supabase.from('app_settings').upsert([
        { key: 'questionnaire_frequency_days', value: f },
        { key: 'questionnaire_start_date', value: start || DEFAULT_START_DATE },
        { key: 'whatsapp_message', value: msg },
      ]));
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
      reload();
    } catch (err) {
      setError(err);
    }
  }

  return html`
    <section class="card">
      <h2 class="card-title">Frequência</h2>
      <label class="adjust-row">Enviar a cada <input type="number" min="1" max="60" value=${freq} onInput=${(e) => setFreq(e.target.value)} /> dias, contados a partir da última consulta ou do último questionário.</label>
      <label class="adjust-row">Começar a contar a partir de <input type="date" style="width:auto" value=${start} onInput=${(e) => setStart(e.target.value)} /> <span class="muted small">(só recebe questionário quem foi atendido a partir desta data; o primeiro envio sai ${freq} dias depois da consulta)</span></label>
      <p class="muted small">Envia N dias depois da última consulta ou do último questionário, até a véspera da próxima consulta; no dia da consulta não envia. A consulta zera a contagem. Se o paciente não responde, o envio seguinte aparece como “2ª tentativa”; quem não responde a 2ª tentativa para de receber até a próxima consulta.</p>
    </section>
    <section class="card">
      <h2 class="card-title">Mensagem do WhatsApp</h2>
      <p class="muted small">Use <strong>[Nome]</strong> para o primeiro nome do paciente e <strong>[Link]</strong> para o link do questionário.</p>
      <${AutoText} rich rows=${8} value=${msg} onInput=${setMsg} />
      <h3 class="calc-step">Como fica</h3>
      <div class="quote">${fillMessage(msg, 'Maria Silva', formLink('exemplo-de-link'))}</div>
      <${ErrorBox} error=${error} />
      <div class="actions" style="justify-content:flex-start">
        <button class="btn btn-primary" onClick=${save}>💾 Salvar</button>
        ${saved && html`<span class="muted small">✓ Salvo</span>`}
        <button class="btn btn-ghost btn-sm" onClick=${() => setMsg(DEFAULT_MESSAGE)}>Voltar ao texto original</button>
      </div>
    </section>`;
}
