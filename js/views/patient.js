import { html, useState, useEffect } from '../lib/preact.js';
import { supabase, run } from '../lib/db.js';
import {
  fmtDate, daysAgoLabel, ageFrom, todayISO, patientCode, latestOf, classifyBMI, norm, onlyDigits,
  SEX_LABEL, SOURCE_LABEL, OBJECTIVE_LABEL, unique,
} from '../lib/util.js';
import { Modal, Field, ErrorBox, Loading, go, CopyName } from './common.js';
import { AnamnesisDrawer, FIELDS, TYPE_LABEL } from './anamnesis.js';
import { SummaryCard } from './summary.js';
import { dayNotesText, datesWithNotes } from '../lib/daynotes.js';
import { copyText } from '../lib/prompts.js';
import { BodyCard, MeasurementModal } from './body.js';
import { CalcCard } from './calc.js';
import { QuestionnaireCard } from './patientq.js';
import { LabsCard } from './labs.js';
import { ReportModal } from './report.js';
import { PatientRecs } from './patientrecs.js';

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
      const [patient, consultations, appointments, measurements, calculations, settingsRows, responses, sends, questionnaires, labExams, labResults, recs, patientRecs] = await Promise.all([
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
        run(supabase.from('recommendations').select('*').eq('kind', 'recomendacao').order('title')).catch(() => []),
        run(supabase.from('patient_recommendations').select('*').eq('patient_id', id)).catch(() => []),
      ]);
      const settings = Object.fromEntries(settingsRows.map((r) => [r.key, r.value]));
      setData({ patient, consultations, appointments, measurements, calculations, settings, responses, sends, questionnaires, labExams, labResults, recs, patientRecs });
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
      />
      <${SummaryCard} data=${data} />
      <${BodyCard}
        measurements=${measurements}
        age=${ageFrom(patient.birth_date)}
        onAdd=${() => setMeasuring(true)}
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
      />`}

    ${reporting && html`<${ReportModal} data=${data} onClose=${() => setReporting(false)} />`}

    ${measuring && html`
      <${MeasurementModal}
        patientId=${id}
        onClose=${() => setMeasuring(false)}
        onSaved=${(rows, metrics, date) => {
          setMeasuring(false);
          setData((d) => ({
            ...d,
            measurements: [...rows, ...d.measurements.filter((m) => !(m.source === 'consulta' && m.date === date && metrics.includes(m.metric)))]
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

function Header({ patient, lastConsult, nextAppt, hasConsultations, onStart, onPast, onOpenNotes, onEdit, copyDate, onCopyDay, onReport }) {
  const [copied, setCopied] = useState(false);
  const age = ageFrom(patient.birth_date);
  return html`
    <section class="card patient-head">
      <div class="patient-id">
        <h1>${patient.name}<${CopyName} name=${patient.name} phone=${patient.phone} /><${NutriumProfile} patient=${patient} /></h1>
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
        </div>
      </div>
      <div class="patient-actions">
        <button class="btn btn-primary" onClick=${onStart}>▶ Iniciar consulta de hoje</button>
        <button class="btn" onClick=${onPast}>➕ Registrar consulta em outra data</button>
        ${copyDate && html`
          <button class="btn" title="Anamnese, medidas e cálculo do dia num texto só, para colar no Nutrium"
            onClick=${async () => { if (await onCopyDay(copyDate)) { setCopied(true); setTimeout(() => setCopied(false), 3000); } }}>
            ${copied ? '✓ Copiado! Cole no Nutrium' : `📋 Copiar anotações de ${copyDate === todayISO() ? 'hoje' : fmtDate(copyDate)}`}
          </button>`}
        ${hasConsultations && html`<button class="btn" onClick=${onOpenNotes}>📋 Painel de anotações</button>`}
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
                <span class="muted small">${filled.length} campo(s) preenchido(s)</span>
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
        emails: unique([email, ...(patient.emails || [])]),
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
const NUTRIUM_PROFILE = (id) => `https://app.nutrium.com/patients/${id}/information`;
export function nutriumIdFrom(text) {
  const t = String(text || '').trim();
  const m = t.match(/nutrium\.com\/(?:professionals\/)?patients\/(\d+)/i) || t.match(/^(\d{4,})$/);
  return m ? m[1] : null;
}
// Com a extensão 1.6+, o número é aprendido sozinho: a extensão anota o perfil sempre que ela abre um paciente na Nutrium.
const learnable = () => !!document.documentElement.dataset.cnNutriumLearn;
const saveNutriumId = (pid, v) => run(supabase.from('patients').update({ nutrium_id: v }).eq('id', pid));
// Resposta da extensão depois de "entre no perfil de Fulano": salva mesmo se ela já saiu da ficha.
window.addEventListener('message', (e) => {
  const d = e.data;
  if (e.source !== window || !d || d.source !== 'consultorio-nutri-ext' || d.type !== 'nutrium-id' || !d.pid || !d.id) return;
  saveNutriumId(d.pid, d.id).catch(() => {});
  window.dispatchEvent(new CustomEvent('cn-nutrium-id', { detail: { pid: d.pid, id: d.id } }));
});
function askExtension(name) {
  return new Promise((resolve) => {
    const req = Math.random().toString(36).slice(2);
    const on = (e) => {
      const d = e.data;
      if (e.source !== window || !d || d.source !== 'consultorio-nutri-ext' || d.type !== 'nutrium-found' || d.req !== req) return;
      window.removeEventListener('message', on); resolve(d.id || null);
    };
    window.addEventListener('message', on);
    window.postMessage({ source: 'consultorio-nutri', type: 'nutrium-find', name, req }, location.origin);
    setTimeout(() => { window.removeEventListener('message', on); resolve(null); }, 3000);
  });
}
function NutriumProfile({ patient }) {
  const [id, setId] = useState(patient.nutrium_id || null);
  const [asking, setAsking] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const learned = (v) => { setId(v); patient.nutrium_id = v; setWaiting(false); };
  useEffect(() => {
    setId(patient.nutrium_id || null);
    setWaiting(false);
    const on = (e) => { if (e.detail.pid === patient.id) learned(e.detail.id); };
    window.addEventListener('cn-nutrium-id', on);
    // Ainda sem número: pergunta à extensão se ela já viu o perfil desse paciente.
    if (!patient.nutrium_id && learnable()) {
      askExtension(patient.name).then((v) => { if (v && !patient.nutrium_id) saveNutriumId(patient.id, v).then(() => learned(v)).catch(() => {}); });
    }
    return () => window.removeEventListener('cn-nutrium-id', on);
  }, [patient.id]);
  function openUnknown() {
    if (!learnable()) { setAsking(true); return; }
    setWaiting(true);
    window.postMessage({ source: 'consultorio-nutri', type: 'nutrium-pair', name: patient.name, pid: patient.id }, location.origin);
  }
  return html`
    ${id
      ? html`<a class="copy-name" href=${NUTRIUM_PROFILE(id)} target="nutrium" rel="noopener" title="Abrir o perfil na Nutrium (aba Informações)" aria-label=${'Abrir o perfil de ' + patient.name + ' na Nutrium'}>👤</a>`
      : html`<button type="button" class=${'copy-name' + (waiting ? ' ok' : '')} title=${learnable() ? 'Abrir a Nutrium: entre no perfil deste paciente uma vez e a extensão guarda o link' : 'Abrir o perfil na Nutrium (na primeira vez, cole o endereço do perfil)'}
          aria-label=${'Vincular o perfil de ' + patient.name + ' na Nutrium'} onClick=${openUnknown}>${waiting ? '👤 abra o perfil na Nutrium…' : '👤'}</button>`}
    <button type="button" class="copy-name copy-name-mini" title="Colar ou trocar o link do perfil na Nutrium" aria-label="Colar ou trocar o link do perfil na Nutrium" onClick=${() => setAsking(true)}>✎</button>
    ${asking && html`<${NutriumLinkModal} patient=${patient} current=${id} onClose=${() => setAsking(false)}
      onSaved=${(v) => { learned(v); setAsking(false); if (v) window.open(NUTRIUM_PROFILE(v), 'nutrium'); }} />`}`;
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
        <li><a href="https://app.nutrium.com/patients" target="nutrium" rel="noopener">Abra a Nutrium</a> e entre no perfil de <b>${patient.name}</b>.</li>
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
