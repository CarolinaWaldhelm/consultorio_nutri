// Ficha do paciente: questionários respondidos, gráficos das escalas e ativar/pausar.
import { html, useState, useMemo } from '../lib/preact.js';
import { supabase, run } from '../lib/db.js';
import { fmtDate } from '../lib/util.js';
import { dateOf, responseStats, durationLabel, durationText, sinceConsult } from '../lib/questionnaires.js';
import { MetricChart } from './charts.js';
import { AnswersView } from './questionnaires.js';
import { ChoiceGrid, choiceQuestions } from './qgrid.js';

export function QuestionnaireCard({ patient, responses, questionnaires, sends, onToggle, lastConsult = null }) {
  const since = useMemo(() => sinceConsult(sends.map((s) => ({ ...s, patient_id: patient.id })), patient.id, lastConsult), [sends, lastConsult]);
  const [expanded, setExpanded] = useState(null);
  const qById = useMemo(() => new Map(questionnaires.map((q) => [q.id, q])), [questionnaires]);
  const pending = sends.find((s) => !s.answered_at && !s.expired_at);
  const stats = useMemo(() => responseStats(sends), [sends]);

  // Um gráfico por pergunta de escala, separado por modelo de questionário.
  const charts = useMemo(() => {
    const out = [];
    for (const q of questionnaires) {
      const mine = responses.filter((r) => r.questionnaire_id === q.id).sort((a, b) => a.submitted_at.localeCompare(b.submitted_at));
      for (const question of q.questions.filter((x) => x.type === 'scale')) {
        const points = mine.filter((r) => typeof r.answers?.[question.id] === 'number')
          .map((r) => ({ date: dateOf(r.submitted_at), value: r.answers[question.id] }));
        if (points.length >= 2) out.push({ key: q.id + question.id, label: question.label, model: q.name, points });
      }
    }
    return out;
  }, [responses, questionnaires]);

  // Quadro da evolução semanal das perguntas de múltipla escolha (o mesmo do PDF), por modelo de questionário.
  const grids = useMemo(() => questionnaires.map((q) => {
    const rs = responses.filter((r) => r.questionnaire_id === q.id).sort((a, b) => a.submitted_at.localeCompare(b.submitted_at));
    // Respostas escritas pela própria pessoa (perguntas abertas), por pergunta, da mais recente para a mais antiga.
    const texts = (q.questions || []).filter((x) => x.label && x.type !== 'scale' && x.type !== 'choice')
      .map((x) => ({ x, list: rs.filter((r) => r.answers?.[x.id] != null && String(r.answers[x.id]).trim() !== '').reverse() }))
      .filter((t) => t.list.length);
    return { q, rs, questions: choiceQuestions(q, rs), texts };
  }).filter((g) => g.questions.length || g.texts.length), [responses, questionnaires]);

  async function toggle() {
    const next = !patient.questionnaires_active;
    await run(supabase.from('patients').update({ questionnaires_active: next }).eq('id', patient.id));
    onToggle(next);
  }

  return html`
    <section class="card">
      <div class="card-title-row">
        <h2 class="card-title">📝 Questionários</h2>
        <span class="row-actions">
          <span class=${'badge ' + (patient.questionnaires_active ? 'badge-green' : '')}>${patient.questionnaires_active ? 'Envio ativo' : 'Envio pausado'}</span>
          <button class="btn btn-sm" onClick=${toggle}>${patient.questionnaires_active ? 'Pausar envio' : 'Reativar envio'}</button>
        </span>
      </div>
      ${stats.closed > 0 && html`
        <p class="small"><strong>Taxa de resposta: ${stats.rate}%</strong> <span class="muted">(${stats.answered} de ${stats.closed} questionário(s)${stats.fillCount ? ` · costuma preencher em ${durationText(stats.fillMedianHours)}` : ''})</span></p>`}
      ${since && html`<p class="small q-since">📬 Desde a última consulta (${fmtDate(since.since)}): <strong>${since.answered} respondido${since.answered === 1 ? '' : 's'}</strong> de ${since.sent} enviado${since.sent === 1 ? '' : 's'}${since.sent === 0 ? ' (nenhum enviado ainda)' : ''}</p>`}
      ${pending && html`<p class="muted small">🟡 Questionário enviado em ${fmtDate(dateOf(pending.sent_at))}, aguardando resposta.</p>`}
      ${!responses.length && html`<p class="muted">Nenhum questionário respondido ainda.</p>`}
      ${grids.map((g) => html`
        <div class="q-grid-box" key=${g.q.id}>
          <div class="q-grid-head">${g.questions.length > 0 ? html`<strong>Evolução semanal</strong>` : ''}${grids.length > 1 ? html` <span class="muted small">· ${g.q.name}</span>` : ''}</div>
          ${g.questions.length > 0 && html`<div class="q-grid-scroll"><${ChoiceGrid} questions=${g.questions} rs=${g.rs} weeks=${12} /></div>`}
          ${g.texts.length > 0 && html`
            <div class="q-texts">
              <div class="q-grid-head"><strong>Respostas escritas</strong></div>
              ${g.texts.map((t) => html`
                <div class="q-text-q">${t.x.label}</div>
                <ul class="q-text-list">${t.list.map((r) => html`<li><span class="q-text-when">${fmtDate(dateOf(r.submitted_at)).slice(0, 5)}</span><span>${Array.isArray(r.answers[t.x.id]) ? r.answers[t.x.id].join(', ') : String(r.answers[t.x.id])}</span></li>`)}</ul>`)}
            </div>`}
        </div>`)}
      ${charts.length > 0 && html`
        <div class="charts">${charts.map((c) => html`<${MetricChart} key=${c.key} label=${c.label} unit="" points=${c.points} />`)}</div>`}
      ${responses.length > 0 && charts.length === 0 && grids.length === 0 && html`<p class="muted small" style="margin-top:10px">Os gráficos aparecem a partir de 2 respostas.</p>`}
      ${responses.length > 1 && html`
        <details class="q-history">
          <summary>Histórico de respostas (${responses.length})</summary>
          <ul class="history">
            ${responses.map((r) => html`
              <li class="history-item">
                <div class="history-row" onClick=${() => setExpanded(expanded === r.id ? null : r.id)}>
                  <span>${expanded === r.id ? '▾' : '▸'} <strong>${fmtDate(dateOf(r.submitted_at))}</strong> · ${qById.get(r.questionnaire_id)?.name || ''}</span>
                </div>
                ${expanded === r.id && html`<div class="history-body"><${AnswersView} questionnaire=${qById.get(r.questionnaire_id)} answers=${r.answers} /></div>`}
              </li>`)}
          </ul>
        </details>`}
    </section>`;
}
