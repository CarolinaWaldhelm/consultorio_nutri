// Evolução de fotos do corpo (dentro de "Composição corporal"): colar ou escolher fotos por data e posição
// (frente, lado, costas), comparar "antes × depois" e ver a linha do tempo. As fotos ficam na tabela body_photos.
import { html, useState, useEffect, useMemo } from '../lib/preact.js';
import { supabase, run } from '../lib/db.js';
import { fmtDate, todayISO } from '../lib/util.js';
import { shrink } from '../lib/textimages.js';
import { Modal, ErrorBox } from './common.js';

const POSES = [['frente', 'Frente'], ['lado', 'Lado'], ['costas', 'Costas'], ['outra', 'Outra']];
const POSE_LABEL = Object.fromEntries(POSES);
const MAX = 1400; // lado maior da foto guardada, em pixels
const dataCache = new Map(); // id → data URL

async function loadData(ids) {
  const want = ids.filter((id) => !dataCache.has(id));
  for (let i = 0; i < want.length; i += 8) {
    const rows = await run(supabase.from('body_photos').select('id, data').in('id', want.slice(i, i + 8)));
    for (const r of rows) dataCache.set(r.id, r.data);
  }
}

async function updatePhoto(id, patch) {
  await run(supabase.from('body_photos').update(patch).eq('id', id));
  return { id, ...patch };
}
const deletePhoto = (id) => run(supabase.from('body_photos').delete().eq('id', id));

/** Foto grande, com data e posição para corrigir, e o botão de apagar. */
function EditPhoto({ photo, onClose, onSaved, onDelete }) {
  const [date, setDate] = useState(photo.taken_on);
  const [pose, setPose] = useState(photo.pose);
  const [err, setErr] = useState(null);
  const dirty = date !== photo.taken_on || pose !== photo.pose;
  async function save() {
    if (!date) return;
    try { onSaved(await updatePhoto(photo.id, { taken_on: date, pose })); } catch (e) { setErr(e); }
  }
  return html`
    <${Modal} title=${`📸 ${POSE_LABEL[photo.pose]} · ${fmtDate(photo.taken_on)}`} onClose=${onClose} wide>
      <div class="ph-zoom"><img src=${dataCache.get(photo.id)} alt="" /></div>
      <div class="ph-edit">
        <label>Data da foto <input type="date" value=${date} max=${todayISO()} onInput=${(e) => setDate(e.target.value)} /></label>
        <span class="ph-poses">${POSES.map(([k, l]) => html`<button type="button" class=${pose === k ? 'on' : ''} onClick=${() => setPose(k)}>${l}</button>`)}</span>
      </div>
      <${ErrorBox} error=${err} />
      <div class="actions">
        <button class="btn btn-danger-ghost" onClick=${onDelete}>🗑️ Apagar foto</button>
        <button class="btn" onClick=${onClose}>Fechar</button>
        <button class="btn btn-primary" disabled=${!dirty} onClick=${save}>Salvar correção</button>
      </div>
    <//>`;
}

export function PhotoEvolution({ patientId }) {
  const [list, setList] = useState(null); // sem a imagem (só id, data, posição): leve
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [view, setView] = useState('comparar');
  const [zoom, setZoom] = useState(null);
  const [, bump] = useState(0);
  const [err, setErr] = useState(null);

  useEffect(() => {
    run(supabase.from('body_photos').select('id, taken_on, pose, width, height').eq('patient_id', patientId).order('taken_on').order('created_at'))
      .then(setList).catch((e) => { setErr(e); setList([]); });
  }, [patientId]);

  const dates = useMemo(() => [...new Set((list || []).map((p) => p.taken_on))].sort(), [list]);
  const [a, setA] = useState(null), [b, setB] = useState(null);
  const dA = a && dates.includes(a) ? a : dates[0], dB = b && dates.includes(b) ? b : dates[dates.length - 1];

  // Busca as imagens só quando o quadro está aberto.
  useEffect(() => {
    if (!open || !list?.length) return;
    loadData(list.map((p) => p.id)).then(() => bump((n) => n + 1)).catch(setErr);
  }, [open, list]);

  const byDate = (d) => (list || []).filter((p) => p.taken_on === d);
  const posesUsed = POSES.filter(([k]) => (list || []).some((p) => p.pose === k));

  async function remove(p) {
    if (!confirm(`Apagar esta foto (${POSE_LABEL[p.pose]}, ${fmtDate(p.taken_on)})?`)) return;
    await deletePhoto(p.id);
    setList((l) => l.filter((x) => x.id !== p.id));
    setZoom(null);
  }
  const changed = (row) => setList((l) => l.map((x) => (x.id === row.id ? { ...x, ...row } : x)).sort((x, y) => x.taken_on.localeCompare(y.taken_on)));

  const Img = (p) => {
    const src = dataCache.get(p.id);
    return html`<div class="ph-photo">
      <button type="button" class="ph-img" onClick=${() => setZoom(p)} title="Ampliar">
        ${src ? html`<img src=${src} alt=${`${POSE_LABEL[p.pose]} em ${fmtDate(p.taken_on)}`} />` : html`<span class="muted small">carregando…</span>`}
      </button>
      <div class="ph-tools">
        <button type="button" onClick=${() => setZoom(p)} title="Corrigir data ou posição">✏️ Corrigir</button>
        <button type="button" class="ph-del" onClick=${() => remove(p).catch(setErr)} title="Apagar esta foto">🗑️ Apagar</button>
      </div>
    </div>`;
  };
  const DatePick = (value, onChange) => html`
    <select class="ph-date" value=${value} onChange=${(e) => onChange(e.target.value)}>
      ${dates.map((d) => html`<option value=${d}>${fmtDate(d)}</option>`)}
    </select>`;

  const n = list?.length || 0;
  return html`
    <div class="ph-wrap">
      <div class="ph-head">
        <button class="btn btn-sm btn-ghost" onClick=${() => setOpen(!open)}>${open ? '▾' : '▸'} 📸 Evolução de fotos (${list ? n : '…'})</button>
        ${open && html`<button class="btn btn-sm" onClick=${() => setAdding(true)}>➕ Adicionar fotos</button>`}
      </div>
      <${ErrorBox} error=${err} />
      ${open && n === 0 && html`<p class="muted small">Nenhuma foto ainda. Clique em “Adicionar fotos” e cole (Ctrl+V) ou escolha as fotos do computador.</p>`}
      ${open && n > 0 && html`
        <div class="ph-tabs">
          <button class=${view === 'comparar' ? 'on' : ''} onClick=${() => setView('comparar')}>Antes × depois</button>
          <button class=${view === 'linha' ? 'on' : ''} onClick=${() => setView('linha')}>Linha do tempo</button>
        </div>
        ${view === 'comparar' && html`
          ${dates.length < 2 && html`<p class="muted small">Com fotos de duas datas diferentes, elas aparecem lado a lado aqui.</p>`}
          <div class="ph-compare">
            <div class="ph-col-head"><span class="muted small">Antes</span> ${DatePick(dA, setA)}</div>
            <div class="ph-col-head"><span class="muted small">Depois</span> ${DatePick(dB, setB)}</div>
            ${posesUsed.map(([k, label]) => {
              const left = byDate(dA).filter((p) => p.pose === k), right = byDate(dB).filter((p) => p.pose === k);
              if (!left.length && !right.length) return null;
              return html`
                <div class="ph-pose-label">${label}</div>
                <div class="ph-cell">${left.length ? left.map((p) => Img(p)) : html`<span class="ph-empty">sem foto</span>`}</div>
                <div class="ph-cell">${right.length ? right.map((p) => Img(p)) : html`<span class="ph-empty">sem foto</span>`}</div>`;
            })}
          </div>`}
        ${view === 'linha' && html`
          <div class="ph-timeline">
            ${dates.map((d) => html`
              <div class="ph-day">
                <div class="ph-day-date">${fmtDate(d)}</div>
                ${POSES.map(([k, label]) => byDate(d).filter((p) => p.pose === k).map((p) => html`<div class="ph-tl-item">${Img(p)}<span class="muted small">${label}</span></div>`))}
              </div>`)}
          </div>`}`}
      ${adding && html`<${AddPhotos} patientId=${patientId} onClose=${() => setAdding(false)}
        onSaved=${(row) => { setList((l) => [...(l || []), row].sort((x, y) => x.taken_on.localeCompare(y.taken_on))); setOpen(true); }}
        onChanged=${changed} onRemoved=${(id) => setList((l) => l.filter((x) => x.id !== id))} />`}
      ${zoom && html`<${EditPhoto} photo=${zoom} onClose=${() => setZoom(null)} onSaved=${(row) => { changed(row); setZoom(null); }} onDelete=${() => remove(zoom).catch(setErr)} />`}
    </div>`;
}

/** Janela de adicionar: escolhe a data e a posição, depois cola (Ctrl+V) ou escolhe arquivos. Cada foto é salva na hora. */
function AddPhotos({ patientId, onClose, onSaved, onChanged, onRemoved }) {
  const [date, setDate] = useState(todayISO());
  const [pose, setPose] = useState('frente');
  const [busy, setBusy] = useState(0);
  const [done, setDone] = useState([]);
  const [err, setErr] = useState(null);

  async function add(files) {
    const imgs = [...files].filter((f) => f.type.startsWith('image/'));
    if (!imgs.length) return;
    setErr(null);
    setBusy((n) => n + imgs.length);
    for (const f of imgs) {
      try {
        const img = await shrink(f, MAX);
        const [row] = await run(supabase.from('body_photos').insert({ patient_id: patientId, taken_on: date, pose, ...img }).select('id, taken_on, pose, width, height'));
        dataCache.set(row.id, img.data);
        onSaved(row);
        setDone((d) => [...d, row]);
      } catch (e) { setErr(e); }
      setBusy((n) => n - 1);
    }
  }
  // Ctrl+V em qualquer lugar da janela.
  useEffect(() => {
    const onPaste = (e) => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) { e.preventDefault(); add(fs); } };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  });

  return html`
    <${Modal} title="📸 Adicionar fotos" onClose=${onClose}>
      <div class="ph-add-row">
        <label>Data da foto <input type="date" value=${date} max=${todayISO()} onInput=${(e) => setDate(e.target.value)} /></label>
      </div>
      <div class="ph-add-row">
        <span>Posição</span>
        <span class="ph-poses">${POSES.map(([k, l]) => html`<button type="button" class=${pose === k ? 'on' : ''} onClick=${() => setPose(k)}>${l}</button>`)}</span>
      </div>
      <label class="ph-drop" onDragOver=${(e) => e.preventDefault()} onDrop=${(e) => { e.preventDefault(); add(e.dataTransfer.files); }}>
        <strong>Cole a foto aqui (Ctrl+V)</strong>
        <span class="muted small">ou clique para escolher do computador · pode arrastar também · várias de uma vez</span>
        <input type="file" accept="image/*" multiple hidden onChange=${(e) => { add(e.target.files); e.target.value = ''; }} />
      </label>
      <p class="muted small">Troque a posição antes de colar a próxima (ex.: cole a de frente, clique em “Lado”, cole a de lado). Dá para corrigir depois clicando na foto.</p>
      ${busy > 0 && html`<p class="muted small">Salvando ${busy} foto(s)…</p>`}
      <${ErrorBox} error=${err} />
      ${done.length > 0 && html`
        <p class="muted small" style="margin:12px 0 4px">Fotos salvas agora (dá para trocar a posição ou tirar):</p>
        <div class="ph-added">${done.map((p) => html`<figure>
          <img src=${dataCache.get(p.id)} alt="" />
          <figcaption>
            <select value=${p.pose} aria-label="Posição" onChange=${async (e) => {
              try { const row = await updatePhoto(p.id, { pose: e.target.value }); setDone((d) => d.map((x) => (x.id === p.id ? { ...x, ...row } : x))); onChanged(row); } catch (er) { setErr(er); }
            }}>${POSES.map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select>
            <button type="button" class="ph-x" title="Tirar esta foto" onClick=${async () => {
              if (!confirm('Tirar esta foto?')) return;
              try { await deletePhoto(p.id); setDone((d) => d.filter((x) => x.id !== p.id)); onRemoved(p.id); } catch (er) { setErr(er); }
            }}>🗑️</button>
          </figcaption>
          <span class="muted small">${fmtDate(p.taken_on)}</span>
        </figure>`)}</div>`}
      <div class="actions"><button class="btn btn-primary" onClick=${onClose}>${done.length ? 'Pronto' : 'Fechar'}</button></div>
    <//>`;
}
