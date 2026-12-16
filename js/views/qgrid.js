// Quadro da evolução semanal das perguntas de múltipla escolha dos questionários: uma coluna por resposta (as mais
// recentes), ✓ verde para a primeira opção ("dentro do esperado") e, em cores, o que pede atenção.
// Usado no relatório em PDF e na ficha do paciente (seção Questionários).
import { html } from '../lib/preact.js';
import { fmtDate } from '../lib/util.js';
import { dateOf } from '../lib/questionnaires.js';

const TONES = ['#55654f', '#c4622f', '#6a7596', '#c99a3a'];
const short = (t) => { const x = String(t).split(/\s+\/\s+|\s*\(/)[0].trim(); return x.length > 26 ? x.slice(0, 25) + '…' : x; };

/** Perguntas de múltipla escolha respondidas em alguma das respostas. */
export const choiceQuestions = (questionnaire, rs) => (questionnaire?.questions || []).filter((q) => q.label && q.type === 'choice' && rs.some((r) => r.answers?.[q.id]));

/** rs: respostas de um questionário, da mais antiga para a mais recente. */
export function ChoiceGrid({ questions, rs, weeks = 8 }) {
  const cols = rs.slice(-weeks);
  if (!questions.length || !cols.length) return null;
  return html`
    <table class="rpt-qgrid">
      <colgroup><col style="width:24%" />${cols.map(() => html`<col style=${`width:${64 / cols.length}%`} />`)}<col style="width:12%" /></colgroup>
      <thead><tr><th></th>${cols.map((r) => html`<th>${fmtDate(dateOf(r.submitted_at)).slice(0, 5)}</th>`)}<th class="num">Dentro do esperado</th></tr></thead>
      <tbody>${questions.map((q) => {
        const opts = q.options || [];
        const answered = cols.filter((r) => r.answers?.[q.id]);
        const good = answered.filter((r) => r.answers[q.id] === opts[0]).length;
        return html`<tr>
          <td class="rpt-qgrid-q">${q.label.replace(/^\d+\.\s*/, '').replace(/:\s*$/, '')}</td>
          ${cols.map((r) => {
            const v = r.answers?.[q.id];
            if (!v) return html`<td class="rpt-muted">—</td>`;
            const k = Math.max(0, opts.indexOf(v));
            if (k === 0) return html`<td><span class="rpt-ok" title=${v}>✓</span></td>`;
            const tone = TONES[k % TONES.length];
            return html`<td><span class="rpt-chip" style=${`background:${tone}1a;color:${tone};border-color:${tone}66`} title=${v}>${short(v)}</span></td>`;
          })}
          <td class="num"><strong>${good}</strong> de ${answered.length}</td>
        </tr>`;
      })}</tbody>
    </table>
    <p class="rpt-note"><span class="rpt-ok sm">✓</span> resposta dentro do esperado · em cores, as respostas que pedem atenção.${rs.length > cols.length ? ` Mostrando as ${cols.length} semanas mais recentes.` : ''}</p>`;
}
