import { html, useState, useEffect } from '../lib/preact.js';
import { supabase, run } from '../lib/db.js';
import {
  fmtDate, daysAgoLabel, ageFrom, todayISO, patientCode, latestOf, classifyBMI, norm, onlyDigits,
  SEX_LABEL, SOURCE_LABEL, OBJECTIVE_LABEL, unique,
} from '../lib/util.js';
import { Modal, Field, ErrorBox, Loading, go, CopyName, NUTRIUM_PROFILE, nutriumIdFrom, saveNutriumId, openNutriumProfile } from './common.js';
import { AnamnesisDrawer, FIELDS, TYPE_LABEL } from './anamnesis.js';
import { SummaryCard } from './summary.js';
import { dayNotesText, datesWithNotes } from '../lib/daynotes.js';
import { copyText } from '../lib/prompts.js';
import { BodyCard, MeasurementModal } from './body.js';
import { CalcCard } from './calc.js';
import { QuestionnaireCard } from './patientq.js';
import { PatientTags } from './tags.js';
import { LabsCard } from './labs.js';
import { ReportModal } from './report.js';
import { PatientRecs } from './patientrecs.js';
import { ExamRequestFlow, isExamPending, examState, saveExamState, isExamTitle } from './examreq.js';

/** Última consulta que já aconteceu: a mais recente entre as registradas na ficha e a da planilha do Nutrium. */
function lastConsultOf(patient, consultations) {
  const today = todayISO();
  const ds = [patient.last_consult, ...(consultations || []).map((c) => c.date)].filter((d) => d && d <= today).sort();
  return ds[ds.length - 1] || null;
}

export function PatientPage({ id }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [editing, setEditing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [measuring, setMeasuring] = useState(false);
  const [reporting, setReporting] = useState(false);

  async function load() {
    try {
      const [patient, consultations, appointments, measurements, calculations, settingsRows, responses, sends, questionnaires, labExams, labResults, recsAll, patientRecs] = await Promise.all([
        run(supabase.from('patients').select('*').eq('id', id).single()),
        run(supabase.from('consultations').select('*').eq('patient_id', id).order('date', { ascending: false }).order('created_at', { ascending: false })),
        run(supabase.from('nutrium_appointments').select('*').eq('patient_id', id).order('date', { ascending: false })),
        run(supabase.from('measurements').select('*').eq('patient_id', id).order('date', { ascending: false })),
        run(supabase.from('calculations').select('*').eq('patient_id', id).order('created_at', { ascending: false })),
        run(supabase.from('app_settings').select('*')),
        run(supabase.from('questionnaire_responses').select('*').eq('patient_id', id).order('submitted_at', { ascending: false })),
        run(supabase.from('questionnaire_sends').select('*').eq('patient_id', id).order('created_at', { ascending: false })),
        run(supabase.from('questionnaires').select('*')),
        run(supabase.from('lab_exams').select('*').eq('patient_id', id).order('date', { ascending: false })),
        run(supabase.from('lab_results').select('*').eq('patient_id', id).order('date', { ascending: false })),
        run(supabase.from('recommendations').select('*').in('kind', ['recomendacao', 'combinado', 'texto']).order('title')).catch(() => []),
        run(supabase.from('patient_recommendations').select('*').eq('patient_id', id)).catch(() => []),
      ]);
      const settings = Object.fromEntries(settingsRows.map((r) => [r.key, r.value]));
      // Recomendações e combinados prontos vêm da mesma tabela (kind); a ligação com o paciente também é a mesma.
      const recs = recsAll.filter((r) => (r.kind || 'recomendacao') === 'recomendacao');
      const combos = recsAll.filter((r) => r.kind === 'combinado');
      // Prescrições: textos prontos (menos o pedido de exames), escolhidos por paciente como as recomendações.
      const rxTexts = recsAll.filter((r) => r.kind === 'texto' && !isExamTitle(r.title));
      setData({ patient, consultations, appointments, measurements, calculations, settings, responses, sends, questionnaires, labExams, labResults, recs, combos, rxTexts, patientRecs });
    } catch (err) {
      setError(err);
    }
  }
  useEffect(() => { load(); }, [id]);

  if (error) return html`<${ErrorBox} error=${error} />`;
  if (!data) return html`<${Loading} />`;

  const { patient, consultations, appointments, measurements } = data;
  const today = todayISO();
  const pastAppts = appointments.filter((a) => a.date < today);
  const futureAppts = appointments.filter((a) => a.date >= today).reverse();
  const lastConsult = [consultations.find((c) => c.date <= today)?.date, pastAppts[0]?.date]
    .filter(Boolean).sort().pop() || null;
  const open = consultations.find((c) => c.id === openId);

  // Primeira consulta = nenhuma consulta anterior a essa data (no software ou no Nutrium).
  const typeFor = (date) =>
    consultations.some((c) => c.date < date) || appointments.some((a) => a.date < date) ? 'retorno' : 'inicial';

  async function createConsultation(date, type) {
    const same = consultations.find((c) => c.date === date);
    if (same) { setOpenId(same.id); setCreating(false); return; }
    const previous = consultations.filter((c) => c.date < date).sort((a, b) => b.date.localeCompare(a.date))[0];
    try {
      const [row] = await run(supabase.from('consultations').insert({
        patient_id: id,
        date,
        type,
        objective: previous?.objective ?? null,
        anamnesis: {},
      }).select('*'));
      setData((d) => ({
        ...d,
        consultations: [row, ...d.consultations].sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at)),
      }));
      setCreating(false);
      setOpenId(row.id);
    } catch (err) {
      alert('Não foi possível criar a consulta: ' + (err.message || err));
    }
  }

  const startConsultation = () => createConsultation(today, typeFor(today));

  // Copia tudo o que foi anotado numa data (consulta, medidas, cálculo) para colar no Nutrium.
  const noteDates = datesWithNotes(data);
  async function copyDay(date, current) {
    const d = current ? { ...data, consultations: data.consultations.map((c) => (c.id === current.id ? current : c)) } : data;
    const text = dayNotesText(d, date);
    if (await copyText(text)) return true;
    window.prompt('Não consegui copiar sozinho. Copie o texto abaixo (Ctrl+C):', text);
    return false;
  }

  const replaceConsultation = (next) => setData((d) => ({
    ...d,
    consultations: d.consultations.map((c) => (c.id === next.id ? next : c))
      .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at)),
  }));

  return html`
    <div class="patient-layout">
    <aside class="patient-side">
      <${PatientRecs} patientId=${id} patientName=${patient.name} recs=${data.recs || []} selected=${data.patientRecs || []}
        onChange=${(patientRecs) => setData((d) => ({ ...d, patientRecs }))} />
      <${PatientRecs} kind="prescricao" patientId=${id} patientName=${patient.name} recs=${data.rxTexts || []} selected=${data.patientRecs || []}
        onChange=${(patientRecs) => setData((d) => ({ ...d, patientRecs }))} />
    </aside>
    <div class="patient-main">
      <a class="back" href="#/">← Pacientes</a>
      <${Header}
        patient=${patient}
        lastConsult=${lastConsult}
        nextAppt=${futureAppts[0]}
        hasConsultations=${consultations.length > 0}
        onStart=${startConsultation}
        onPast=${() => { setOpenId(null); setCreating(true); }}
        onOpenNotes=${() => setOpenId(consultations[0]?.id)}
        copyDate=${noteDates.includes(today) ? today : noteDates[0]}
        onCopyDay=${copyDay}
        onEdit=${() => setEditing(true)}
        onReport=${() => setReporting(true)}
        onParticular=${(v) => setData((d) => ({ ...d, patient: { ...d.patient, particular: v } }))}
        onProfiles=${(upd) => setData((d) => ({ ...d, patient: { ...d.patient, ...upd } }))}
      />
      <${PendingExamBanner} patient=${patient} consultations=${consultations} onSaved=${replaceConsultation} />
      <${SummaryCard} data=${data} />
      <${BodyCard}
        patientId=${patient.id}
        measurements=${measurements}
        age=${ageFrom(patient.birth_date)}
        sex=${patient.sex}
        onAdd=${() => setMeasuring(true)}
        onEdit=${(gr) => setMeasuring(gr)}
        onDeleted=${(ids) => setData((d) => ({ ...d, measurements: d.measurements.filter((m) => !ids.includes(m.id)) }))}
      />
      <${CalcCard}
        key=${calcKey(data)}
        patient=${patient}
        measurements=${measurements}
        consultations=${consultations}
        calculations=${data.calculations}
        settings=${data.settings}
        onSaved=${(row) => setData((d) => ({ ...d, calculations: [row, ...d.calculations] }))}
        onDeleted=${(cid) => setData((d) => ({ ...d, calculations: d.calculations.filter((c) => c.id !== cid) }))}
        onSettingsSaved=${(settings) => setData((d) => ({ ...d, settings }))}
      />
      <${QuestionnaireCard}
        patient=${patient}
        responses=${data.responses}
        sends=${data.sends}
        lastConsult=${lastConsultOf(patient, consultations)}
        questionnaires=${data.questionnaires}
        onToggle=${(v) => setData((d) => ({ ...d, patient: { ...d.patient, questionnaires_active: v } }))}
      />
      <${History} consultations=${consultations} openId=${openId} onOpen=${setOpenId} />
      <${LabsCard} patientId=${id} patient=${patient} sex=${patient.sex} birthDate=${patient.birth_date} exams=${data.labExams} results=${data.labResults} onChanged=${load} />
      <${NutriumAppointments} past=${pastAppts} future=${futureAppts} />
    </div>
    </div>

    ${open && html`
      <${AnamnesisDrawer}
        key=${open.id}
        consultation=${open}
        patientName=${patient.name}
        otherDates=${consultations.filter((c) => c.id !== open.id).map((c) => c.date)}
        onNew=${() => { setOpenId(null); setCreating(true); }}
        onCopyDay=${copyDay}
        onSaved=${replaceConsultation}
        onDeleted=${(cid) => { setOpenId(null); setData((d) => ({ ...d, consultations: d.consultations.filter((c) => c.id !== cid) })); }}
        onClose=${() => setOpenId(null)}
        patientId=${id}
        combos=${data.combos || []}
        patientRecs=${data.patientRecs || []}
        onPatientRecs=${(patientRecs) => setData((d) => ({ ...d, patientRecs }))}
        patient=${patient}
        lastExamBefore=${(cur) => consultations.filter((x) => x.id !== cur.id && x.anamnesis?.pedido_exames?.at).map((x) => x.anamnesis.pedido_exames.at).sort().pop() || null}
      />`}

    ${reporting && html`<${ReportModal} data=${data} onClose=${() => setReporting(false)} onEditsSaved=${(v) => setData((d) => ({ ...d, patient: { ...d.patient, report_edits: v } }))} />`}

    ${measuring && html`
      <${MeasurementModal}
        patientId=${id}
        editing=${measuring === true ? null : measuring}
        onClose=${() => setMeasuring(false)}
        onSaved=${(rows, metrics, date, removed = []) => {
          setMeasuring(false);
          setData((d) => ({
            ...d,
            measurements: [...rows, ...d.measurements.filter((m) => !removed.includes(m.id) && !(m.source === 'consulta' && m.date === date && metrics.includes(m.metric)))]
              .sort((a, b) => b.date.localeCompare(a.date)),
          }));
        }}
      />`}

    ${creating && html`
      <${NewConsultationModal}
        typeFor=${typeFor}
        existingDates=${consultations.map((c) => c.date)}
        onCreate=${createConsultation}
        onClose=${() => setCreating(false)}
      />`}

    ${editing && html`
      <${EditPatientModal}
        patient=${patient}
        onClose=${() => setEditing(false)}
        onSaved=${(p) => { setData({ ...data, patient: p }); setEditing(false); }}
      />`}`;
}

function Header({ patient, lastConsult, nextAppt, hasConsultations, onStart, onPast, onOpenNotes, onEdit, copyDate, onCopyDay, onReport, onParticular, onProfiles }) {
  const [copied, setCopied] = useState(false);
  const age = ageFrom(patient.birth_date);
  return html`
    <section class="card patient-head">
      <div class="patient-id">
        <h1>${patient.name}<${CopyName} name=${patient.name} phone=${patient.phone} patient=${patient} /><${NutriumProfile} patient=${patient} /></h1>
        <${PatientTags} patientId=${patient.id} />
        <div class="muted">
          ${patientCode(patient.code)}
          ${age != null && html` · ${age} anos`}
          ${patient.birth_date && html` · nasc. ${fmtDate(patient.birth_date)}`}
          ${patient.sex && html` · ${SEX_LABEL[patient.sex]}`}
        </div>
        <div class="patient-contact">
          ${patient.phone
            ? html`<span>📞 ${patient.phone}</span>`
            : html`<button class="badge badge-warn as-link" onClick=${onEdit}>📞 Adicionar telefone</button>`}
          ${patient.email_primary && !patient.email_primary.endsWith('@patients.nutrium.com') && html`<span>✉️ ${patient.email_primary}</span>`}
        </div>
        <div class="patient-status">
          <span><strong>Última consulta:</strong> ${lastConsult ? `${fmtDate(lastConsult)} (${daysAgoLabel(lastConsult).toLowerCase()})` : 'nenhuma'}</span>
          ${nextAppt && html`<span><strong>Próxima:</strong> ${fmtDate(nextAppt.date)} ${nextAppt.start_time || ''}</span>`}
          <span class=${'badge ' + (patient.questionnaires_active ? 'badge-green' : '')}>
            Questionários: ${patient.questionnaires_active ? 'ativos' : 'pausados'}
          </span>
          <${ParticularSwitch} patient=${patient} onChange=${onParticular} />
        </div>
        <${NutriumProfiles} patient=${patient} onChange=${onProfiles} />
      </div>
      <div class="patient-actions">
        <button class="btn btn-primary" title="Abre a consulta com a data de hoje; para outra data, troque a data no painel" onClick=${onStart}>▶ Iniciar consulta</button>
        ${copyDate && html`
          <button class="btn" title="Anamnese, medidas e cálculo do dia num texto só, para colar no Nutrium"
            onClick=${async () => { if (await onCopyDay(copyDate)) { setCopied(true); setTimeout(() => setCopied(false), 3000); } }}>
            ${copied ? '✓ Copiado! Cole no Nutrium' : `📋 Copiar anotações de ${copyDate === todayISO() ? 'hoje' : fmtDate(copyDate)}`}
          </button>`}
        <button class="btn" onClick=${onReport}>🖨️ Relatório em PDF</button>
        <button class="btn btn-ghost" onClick=${onEdit}>✏️ Editar cadastro</button>
      </div>
    </section>`;
}

// O motor de cálculos é recriado quando mudam as medidas usadas como entrada ou o cadastro (sexo, nascimento).
function calcKey({ patient, measurements }) {
  const ids = measurements.filter((m) => ['peso', 'altura', 'massa_magra'].includes(m.metric)).map((m) => m.id).join(',');
  return `${patient.sex}|${patient.birth_date}|${ids}`;
}

function History({ consultations, openId, onOpen }) {
  const [expanded, setExpanded] = useState(null);
  return html`
    <section class="card">
      <h2 class="card-title">🗂️ Histórico de anamneses</h2>
      ${consultations.length === 0 && html`<p class="muted">Nenhuma consulta registrada no software ainda. Use “Iniciar consulta”.</p>`}
      <ul class="history">
        ${consultations.map((c) => {
          const isOpen = expanded === c.id;
          const filled = FIELDS[c.type].filter(([k]) => (k === '@objetivo' ? c.objective : c.anamnesis[k]?.trim()));
          return html`
            <li class=${'history-item' + (openId === c.id ? ' editing' : '')}>
              <div class="history-row" onClick=${() => setExpanded(isOpen ? null : c.id)}>
                <span>${isOpen ? '▾' : '▸'} <strong>${fmtDate(c.date)}</strong> · ${TYPE_LABEL[c.type]}</span>
                <span class="history-right">
                  <span class="muted small">${filled.length} campo(s) preenchido(s)</span>
                  <button class="btn btn-sm btn-ghost" title="Abrir esta consulta no painel de anotações" onClick=${(e) => { e.stopPropagation(); onOpen(c.id); }}>✏️ Abrir</button>
                </span>
              </div>
              ${isOpen && html`
                <div class="history-body">
                  ${filled.length === 0 && html`<p class="muted">Sem anotações.</p>`}
                  ${filled.map(([k, label]) => k === '@objetivo'
                    ? html`<div class="qa"><div class="qa-q">Objetivo</div><div class="qa-a">${OBJECTIVE_LABEL[c.objective]}</div></div>`
                    : html`<div class="qa"><div class="qa-q">${label}</div><div class="qa-a">${c.anamnesis[k]}</div></div>`)}
                  <button class="btn btn-sm" onClick=${() => onOpen(c.id)}>✏️ Editar no painel</button>
                </div>`}
            </li>`;
        })}
      </ul>
    </section>`;
}

function NutriumAppointments({ past, future }) {
  if (!past.length && !future.length) return null;
  return html`
    <section class="card">
      <h2 class="card-title">📆 Consultas no Nutrium</h2>
      ${future.length > 0 && html`<p><strong>Agendadas:</strong> ${future.map((a) => `${fmtDate(a.date)} ${a.start_time || ''}`).join(' · ')}</p>`}
      ${past.length > 0 && html`<p class="muted"><strong>Anteriores (${past.length}):</strong> ${past.map((a) => fmtDate(a.date)).join(' · ')}</p>`}
    </section>`;
}

function EditPatientModal({ patient, onClose, onSaved }) {
  const [form, setForm] = useState({
    name: patient.name || '',
    birth_date: patient.birth_date || '',
    sex: patient.sex || '',
    phone: patient.phone || '',
    email_primary: patient.email_primary || '',
    questionnaires_active: patient.questionnaires_active,
    notes: patient.notes || '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const name = form.name.trim().replace(/\s+/g, ' ');
      const email = form.email_primary.trim().toLowerCase() || null;
      const [row] = await run(supabase.from('patients').update({
        ...form,
        name,
        name_norm: norm(name),
        birth_date: form.birth_date || null,
        sex: form.sex || null,
        phone: onlyDigits(form.phone) ? form.phone.trim() : null,
        email_primary: email,
        emails: unique([email, ...(patient.emails || [])]).filter((e) => !(patient.nutrium_ignored || []).includes(e)),
        notes: form.notes || null,
      }).eq('id', patient.id).select('*'));
      onSaved(row);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  async function remove() {
    if (!confirm(`Apagar ${patient.name} e TODO o histórico (consultas, anotações, medidas)? Isso não pode ser desfeito.`)) return;
    await run(supabase.from('patients').delete().eq('id', patient.id));
    go('/');
  }

  return html`
    <${Modal} title="Editar cadastro" onClose=${onClose}>
      <form onSubmit=${save}>
        <${Field} label="Nome completo"><input required value=${form.name} onInput=${set('name')} /><//>
        <div class="grid-2">
          <${Field} label="Data de nascimento"><input type="date" value=${form.birth_date} onInput=${set('birth_date')} /><//>
          <${Field} label="Sexo" hint="Usado nas fórmulas de gasto energético">
            <select value=${form.sex} onChange=${set('sex')}>
              <option value="">Não informado</option>
              <option value="F">Feminino</option>
              <option value="M">Masculino</option>
            </select>
          <//>
        </div>
        <div class="grid-2">
          <${Field} label="Telefone (WhatsApp)"><input type="tel" value=${form.phone} onInput=${set('phone')} placeholder="11 98765-4321" /><//>
          <${Field} label="E-mail principal"><input type="email" value=${form.email_primary} onInput=${set('email_primary')} /><//>
        </div>
        <div class="grid-2">

          <label class="field checkbox">
            <input type="checkbox" checked=${form.questionnaires_active} onChange=${set('questionnaires_active')} />
            <span>Enviar questionários</span>
          </label>
        </div>
        <${Field} label="Observações gerais"><textarea rows="3" value=${form.notes} onInput=${set('notes')}></textarea><//>
        ${patient.emails?.length > 1 && html`<p class="muted small">Outros e-mails (contas antigas do Nutrium): ${patient.emails.filter((e) => e !== patient.email_primary).join(', ')}</p>`}
        <${ErrorBox} error=${error} />
        <div class="actions">
          <button type="button" class="btn btn-danger-ghost" onClick=${remove}>Apagar paciente</button>
          <span class="spacer"></span>
          <button type="button" class="btn" onClick=${onClose}>Cancelar</button>
          <button class="btn btn-primary" disabled=${busy}>${busy ? 'Salvando…' : 'Salvar'}</button>
        </div>
      </form>
    <//>`;
}

function NewConsultationModal({ typeFor, existingDates, onCreate, onClose }) {
  const [date, setDate] = useState(todayISO());
  const [type, setType] = useState(typeFor(todayISO()));
  const [busy, setBusy] = useState(false);
  const exists = existingDates.includes(date);

  function pick(value) {
    setDate(value);
    if (value) setType(typeFor(value));
  }

  async function submit(e) {
    e.preventDefault();
    if (!date) return;
    setBusy(true);
    await onCreate(date, type);
    setBusy(false);
  }

  return html`
    <${Modal} title="Registrar consulta" onClose=${onClose}>
      <form onSubmit=${submit}>
        <p class="muted">Use para lançar consultas que já aconteceram, cada uma na sua data. Cada consulta fica
          separada no histórico de anamneses.</p>
        <div class="grid-2">
          <${Field} label="Data da consulta">
            <input type="date" required max=${todayISO()} value=${date} onInput=${(e) => pick(e.target.value)} />
          <//>
          <${Field} label="Tipo">
            <select value=${type} onChange=${(e) => setType(e.target.value)}>
              <option value="inicial">Primeira consulta</option>
              <option value="retorno">Retorno</option>
            </select>
          <//>
        </div>
        ${exists && html`<div class="alert">Já existe uma consulta nessa data. Ao continuar, ela será aberta para edição.</div>`}
        <div class="actions">
          <button type="button" class="btn" onClick=${onClose}>Cancelar</button>
          <button class="btn btn-primary" disabled=${busy || !date}>${exists ? 'Abrir consulta' : 'Criar e abrir anotações'}</button>
        </div>
      </form>
    <//>`;
}

// Perfil do paciente na Nutrium. A Nutrium identifica o paciente por um número no endereço (…/patients/3293592/…),
// que não vem na planilha: na primeira vez ela cola o endereço do perfil; depois o botão abre direto a aba Informações.
// O 👤 (abrir o perfil) fica no CopyName (common.js), igual em todas as telas; aqui na ficha só o ✎ para colar/trocar à mão.
function NutriumProfile({ patient }) {
  const [asking, setAsking] = useState(false);
  return html`
    <button type="button" class="copy-name copy-name-mini" title="Colar ou trocar o link do perfil na Nutrium" aria-label="Colar ou trocar o link do perfil na Nutrium" onClick=${() => setAsking(true)}>✎</button>
    ${asking && html`<${NutriumLinkModal} patient=${patient} current=${patient.nutrium_id} onClose=${() => setAsking(false)}
      onSaved=${(v) => { patient.nutrium_id = v; setAsking(false); window.dispatchEvent(new CustomEvent('cn-nutrium-id', { detail: { pid: patient.id, id: v } })); if (v) openNutriumProfile(v); }} />`}`;
}
function NutriumLinkModal({ patient, current, onClose, onSaved }) {
  const [text, setText] = useState(current ? NUTRIUM_PROFILE(current) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const nid = nutriumIdFrom(text);
  async function save(v) {
    setBusy(true); setError(null);
    try { await saveNutriumId(patient.id, v); onSaved(v); }
    catch (err) {
      setBusy(false);
      setError(/nutrium_id/.test(err?.message || '') ? new Error('Falta atualizar o banco: copie todo o supabase/schema.sql do GitHub, cole no SQL Editor do Supabase e clique em Run. Depois aperte Ctrl + Shift + R.') : err);
    }
  }
  return html`
    <${Modal} title="Perfil na Nutrium" onClose=${onClose}>
      <ol class="small">
        <li><a href="https://app.nutrium.com/" target="nutrium" rel="noopener">Abra a Nutrium</a> e entre no perfil de <b>${patient.name}</b>.</li>
        <li>Clique na barra de endereço lá em cima, copie o endereço (Ctrl + C) e cole aqui (Ctrl + V).</li>
      </ol>
      <${Field} label="Endereço do perfil na Nutrium">
        <input value=${text} onInput=${(e) => setText(e.target.value)} placeholder="https://app.nutrium.com/patients/1234567/information" autofocus />
      <//>
      ${text.trim() && !nid && html`<p class="small" style="color:var(--danger, #b4532a)">Não reconheci esse endereço. Ele precisa ter "/patients/" e um número.</p>`}
      <${ErrorBox} error=${error} />
      <div class="actions">
        ${current && html`<button class="btn btn-ghost" disabled=${busy} onClick=${() => save(null)}>Apagar link</button>`}
        <button class="btn" onClick=${onClose}>Cancelar</button>
        <button class="btn btn-primary" disabled=${busy || !nid} onClick=${() => save(nid)}>${busy ? 'Salvando…' : 'Salvar e abrir'}</button>
      </div>
    <//>`;
}

// Paciente particular (marcado à mão): etiqueta onde o nome aparece e contagem própria no "Atendimentos do mês".
function ParticularSwitch({ patient, onChange }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  async function toggle() {
    const v = !patient.particular;
    setBusy(true); setError(null);
    try { await run(supabase.from('patients').update({ particular: v }).eq('id', patient.id)); onChange(v); }
    catch (err) { setError(/particular/.test(err?.message || '') ? 'Falta atualizar o banco: rode o supabase/schema.sql de novo no SQL Editor do Supabase.' : (err?.message || String(err))); }
    finally { setBusy(false); }
  }
  return html`<label class="rec-switch" title="Marque se este paciente é particular (fora da Nutrium)">
    <input type="checkbox" class="switch" checked=${!!patient.particular} disabled=${busy} onChange=${toggle} />
    <span>Particular</span>
    ${error && html`<span class="text-warn small"> ${error}</span>`}
  </label>`;
}

// Perfis da Nutrium ligados a esta ficha (cada perfil = um e-mail na planilha; sem e-mail, a Nutrium usa
// "k<ID>@patients.nutrium.com", com o mesmo ID que aparece no perfil). "Não usar este perfil" tira o perfil de todas as
// importações seguintes (cadastro, consultas e peso/altura); a próxima importação refaz os dados só com os perfis em uso.
const profileLabel = (e) => { const m = /^k(\d+)@patients\.nutrium\.com$/i.exec(e); return m ? `ID ${m[1]} (sem e-mail)` : e; };
function NutriumProfiles({ patient, onChange }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const ignored = patient.nutrium_ignored || [];
  const linked = unique([patient.email_primary, ...(patient.emails || [])]).filter((e) => e && !ignored.includes(e));
  if (!linked.length && !ignored.length) return null;
  async function save(upd) {
    setBusy(true); setError(null);
    try { await run(supabase.from('patients').update(upd).eq('id', patient.id)); onChange(upd); }
    catch (err) { setError(/nutrium_ignored/.test(err?.message || '') ? 'Falta atualizar o banco: rode o supabase/schema.sql de novo no SQL Editor do Supabase.' : (err?.message || String(err))); }
    finally { setBusy(false); }
  }
  function drop(e) {
    if (linked.length <= 1) return;
    if (!confirm(`Não usar o perfil ${profileLabel(e)} da Nutrium para ${patient.name}?\n\nNa próxima importação, as consultas e o peso/altura desse perfil saem desta ficha e ele não volta mais.`)) return;
    const emails = (patient.emails || []).filter((x) => x !== e);
    const primary = patient.email_primary === e ? linked.find((x) => x !== e) : patient.email_primary;
    save({ emails, email_primary: primary, nutrium_ignored: unique([...ignored, e]) });
  }
  const undo = (e) => save({ emails: unique([...(patient.emails || []), e]), nutrium_ignored: ignored.filter((x) => x !== e) });
  return html`
    <div class="nutrium-profiles muted small">
      <strong>${linked.length > 1 ? 'Perfis da Nutrium nesta ficha:' : 'Perfil da Nutrium:'}</strong>
      ${linked.map((e) => html`<span class="np-item">${profileLabel(e)}${e === patient.email_primary ? ' (principal)' : ''}
        ${linked.length > 1 && html`<button class="btn btn-sm btn-ghost" disabled=${busy} title="Tira este perfil das próximas importações" onClick=${() => drop(e)}>Não usar este perfil</button>`}</span>`)}
      ${ignored.length > 0 && html`<span class="np-item np-off">Fora das importações: ${ignored.map((e) => html`<span>${profileLabel(e)} <button class="btn btn-sm btn-ghost" disabled=${busy} onClick=${() => undo(e)}>voltar a usar</button></span>`)}</span>`}
      ${linked.length > 1 && html`<div>Os dados (consultas, peso e altura) dos perfis acima são somados nesta ficha a cada importação.</div>`}
      ${error && html`<div class="text-warn">${error}</div>`}
    </div>`;
}

// Topo da ficha: pedido de exames marcado para fazer depois ("📌 Pedir exames depois" no painel).
function PendingExamBanner({ patient, consultations, onSaved }) {
  const [doing, setDoing] = useState(null);
  const pend = consultations.filter(isExamPending);
  if (!pend.length) return null;
  return html`
    <div class="alert exreq-banner">
      ${pend.map((c) => html`<div class="exreq-banner-row">
        <span>🧪 <strong>Pedido de exames pendente</strong> (consulta de ${fmtDate(c.date)})${examState(c).note ? html` · 📝 ${examState(c).note}` : ''}</span>
        <button class="btn btn-sm btn-primary" onClick=${() => setDoing(c)}>Fazer pedido</button>
      </div>`)}
      ${doing && html`<${ExamRequestFlow} patient=${patient} consultation=${doing} note=${examState(doing).note || ''}
        onClose=${() => setDoing(null)} onSaved=${async (v) => onSaved(await saveExamState(doing, v))} />`}
    </div>`;
}
