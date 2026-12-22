// Etiquetas dos pacientes (ex.: "Mounjaro", "Diabético"), com cor escolhida por ela, para lembrar de perguntar na consulta.
// Tabelas: tags (nome + cor) e patient_tags (qual paciente tem qual etiqueta). Ficam numa memória só para a página toda.
import { html, useState, useEffect } from '../lib/preact.js';
import { supabase, run } from '../lib/db.js';
import { Modal, ErrorBox } from './common.js';

export const TAG_COLORS = ['#c0392b', '#d35400', '#d4a017', '#5e7f2f', '#1a7f4e', '#16808a', '#2f6db5', '#6c4fb5', '#b5487c', '#7a6a5a'];

let store = { tags: [], links: [], loaded: false, error: null };
const subs = new Set();
const emit = () => subs.forEach((f) => f(store));
let loading = null;

export function reloadTags() {
  loading = Promise.all([
    run(supabase.from('tags').select('*').order('name')),
    run(supabase.from('patient_tags').select('patient_id, tag_id')),
  ]).then(([tags, links]) => { store = { tags, links, loaded: true, error: null }; emit(); })
    .catch((e) => { store = { ...store, loaded: true, error: e }; emit(); });
  return loading;
}

/** { tags, links, loaded, error } sempre atualizado (carrega na primeira vez). */
export function useTags() {
  const [s, set] = useState(store);
  useEffect(() => {
    subs.add(set);
    if (!store.loaded && !loading) reloadTags();
    return () => subs.delete(set);
  }, []);
  return s;
}

export const tagsOf = (s, patientId) => {
  const ids = new Set(s.links.filter((l) => l.patient_id === patientId).map((l) => l.tag_id));
  return s.tags.filter((t) => ids.has(t.id));
};

/** Etiquetas coloridas (só para ver). */
export function TagChips({ tags, small = false }) {
  if (!tags.length) return null;
  return html`<span class=${'tag-chips' + (small ? ' small' : '')}>${tags.map((t) => html`<span class="tag-chip" style=${'--tag:' + t.color} title=${t.name}>${t.name}</span>`)}</span>`;
}

/** Etiquetas de um paciente na ficha, com o botão para marcar/desmarcar e criar novas. */
export function PatientTags({ patientId }) {
  const s = useTags();
  const [open, setOpen] = useState(false);
  const mine = tagsOf(s, patientId);
  return html`
    <div class="patient-tags">
      <${TagChips} tags=${mine} />
      <button type="button" class="btn btn-sm btn-ghost" onClick=${() => setOpen(true)}>🏷️ ${mine.length ? 'Etiquetas' : 'Adicionar etiqueta'}</button>
      ${open && html`<${TagPicker} patientId=${patientId} onClose=${() => setOpen(false)} />`}
    </div>`;
}

function TagPicker({ patientId, onClose }) {
  const s = useTags();
  const [err, setErr] = useState(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState(TAG_COLORS[0]);
  const [editing, setEditing] = useState(null); // { id, name, color }
  const has = new Set(s.links.filter((l) => l.patient_id === patientId).map((l) => l.tag_id));
  const act = (fn) => async (...a) => { setErr(null); try { await fn(...a); await reloadTags(); } catch (e) { setErr(e); } };

  const toggle = act(async (t) => {
    if (has.has(t.id)) await run(supabase.from('patient_tags').delete().eq('patient_id', patientId).eq('tag_id', t.id));
    else await run(supabase.from('patient_tags').insert({ patient_id: patientId, tag_id: t.id }));
  });
  const create = act(async () => {
    const n = name.trim();
    if (!n) return;
    const same = s.tags.find((t) => t.name.toLowerCase() === n.toLowerCase());
    const tag = same || (await run(supabase.from('tags').insert({ name: n, color }).select('*')))[0];
    if (!has.has(tag.id)) await run(supabase.from('patient_tags').insert({ patient_id: patientId, tag_id: tag.id }));
    setName('');
  });
  const saveEdit = act(async () => {
    if (!editing.name.trim()) return;
    await run(supabase.from('tags').update({ name: editing.name.trim(), color: editing.color }).eq('id', editing.id));
    setEditing(null);
  });
  const remove = act(async (t) => {
    const n = s.links.filter((l) => l.tag_id === t.id).length;
    if (!confirm(`Apagar a etiqueta “${t.name}”?${n ? ` Ela sai de ${n} paciente(s).` : ''}`)) return;
    await run(supabase.from('tags').delete().eq('id', t.id));
    setEditing(null);
  });
  const Swatches = (value, onPick) => html`<span class="tag-swatches">${TAG_COLORS.map((c) => html`
    <button type="button" class=${'tag-swatch' + (c === value ? ' on' : '')} style=${'background:' + c} onClick=${() => onPick(c)} aria-label="Escolher esta cor"></button>`)}</span>`;

  return html`
    <${Modal} title="🏷️ Etiquetas do paciente" onClose=${onClose}>
      <p class="muted small">Clique numa etiqueta para marcar ou desmarcar este paciente. As etiquetas aparecem na ficha, na lista de pacientes e no resumo da consulta (no calendário).</p>
      <${ErrorBox} error=${err} />
      ${!s.loaded && html`<p class="muted">Carregando…</p>`}
      ${s.loaded && !s.tags.length && html`<p class="muted small">Nenhuma etiqueta criada ainda. Crie a primeira aqui embaixo.</p>`}
      <div class="tag-list">
        ${s.tags.map((t) => editing?.id === t.id ? html`
          <div class="tag-row editing">
            <input value=${editing.name} onInput=${(e) => setEditing({ ...editing, name: e.target.value })} aria-label="Nome da etiqueta" />
            ${Swatches(editing.color, (c) => setEditing({ ...editing, color: c }))}
            <span class="row-actions">
              <button class="btn btn-sm btn-primary" onClick=${saveEdit}>Salvar</button>
              <button class="btn btn-sm btn-danger-ghost" onClick=${() => remove(t)}>Apagar</button>
              <button class="btn btn-sm btn-ghost" onClick=${() => setEditing(null)}>Cancelar</button>
            </span>
          </div>` : html`
          <div class="tag-row">
            <label class="tag-check">
              <input type="checkbox" checked=${has.has(t.id)} onChange=${() => toggle(t)} />
              <span class="tag-chip" style=${'--tag:' + t.color}>${t.name}</span>
            </label>
            <button type="button" class="link-btn small" onClick=${() => setEditing({ id: t.id, name: t.name, color: t.color })}>editar</button>
          </div>`)}
      </div>
      <div class="tag-new">
        <strong class="small">Nova etiqueta</strong>
        <div class="tag-new-row">
          <input value=${name} onInput=${(e) => setName(e.target.value)} placeholder="Ex.: Mounjaro, Diabético, Gestante" maxlength="40"
            onKeyDown=${(e) => e.key === 'Enter' && create()} aria-label="Nome da nova etiqueta" />
          <button class="btn btn-sm btn-primary" disabled=${!name.trim()} onClick=${create}>Criar e marcar</button>
        </div>
        ${Swatches(color, setColor)}
        ${name.trim() && html`<div class="small" style="margin-top:6px">Vai ficar assim: <span class="tag-chip" style=${'--tag:' + color}>${name.trim()}</span></div>`}
      </div>
      <div class="actions"><button class="btn btn-primary" onClick=${onClose}>Pronto</button></div>
    <//>`;
}
