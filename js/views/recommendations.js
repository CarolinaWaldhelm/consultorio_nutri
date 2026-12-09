// Páginas "Recomendações" (textos prontos para mandar ao paciente) e "Condutas" (anotações dela: doses de
// suplementação etc.). Mesma tela, mesma tabela (coluna kind), lista por categoria com busca.
import { html, useState, useEffect, useMemo } from '../lib/preact.js';
import { supabase, run } from '../lib/db.js';
import { norm } from '../lib/util.js';
import { copyOrShow } from '../lib/prompts.js';
import { RichText, toPlain } from '../lib/richtext.js';
import { Modal, Field, ErrorBox, Loading, AutoText } from './common.js';
import { isExamTitle } from './examreq.js';

const KINDS = {
  recomendacao: {
    switch: true,
    title: 'Recomendações', one: 'recomendação', fem: true, newLabel: '+ Nova recomendação',
    search: '🔍 Buscar (ex.: creatina, whey, intestino…)',
    empty: 'Crie seus textos prontos (uso de creatina, como comprar e usar whey protein…) e depois é só copiar e colar para o paciente.',
    titlePh: 'Ex.: Creatina — como usar', catPh: 'Ex.: Suplementos', bodyLabel: 'Texto que vai para o paciente',
    bodyPh: 'Escreva aqui exatamente o que você quer mandar.',
  },
  texto: {
    docSwitch: true,
    title: 'Textos prontos', one: 'texto pronto', newLabel: '+ Novo texto pronto',
    search: '🔍 Buscar (ex.: boas-vindas, exames, horários…)',
    empty: 'Guarde os textos que você cola sempre (mensagem de boas-vindas, pedido de exames, orientações de agendamento…) e depois é só copiar.',
    titlePh: 'Ex.: Mensagem de boas-vindas', catPh: 'Ex.: Mensagens', bodyLabel: 'Texto',
    bodyPh: 'Escreva aqui o texto que você cola sempre.',
  },
  combinado: {
    switch: true,
    title: 'Combinados', one: 'combinado', newLabel: '+ Novo combinado',
    search: '🔍 Buscar (ex.: hidratação, lanche, treino…)',
    empty: 'Salve os combinados que você sempre usa (hidratação, lanches, treino…). Os ativos aparecem na lateral da ficha para ligar em cada paciente, e os ligados entram nos Combinados do relatório em PDF.',
    titlePh: 'Ex.: Hidratação', catPh: 'Ex.: Rotina', bodyLabel: 'Texto do combinado (vai para o PDF)',
    bodyPh: 'Ex.: - Beber **2 litros** de água por dia…',
  },
  conduta: {
    title: 'Condutas', one: 'conduta', fem: true, newLabel: '+ Nova conduta',
    search: '🔍 Buscar (ex.: vitamina D, ferro, magnésio…)',
    empty: 'Salve suas condutas (doses de suplementação, protocolos, ajustes…) para consultar e copiar quando precisar.',
    titlePh: 'Ex.: Vitamina D — reposição', catPh: 'Ex.: Suplementação', bodyLabel: 'Conduta (dose, forma de uso, duração, observações)',
    bodyPh: 'Ex.: 25(OH)D abaixo de 20 ng/mL: … UI/dia por 8 semanas, depois manutenção de …',
  },
};

// Abas para onde um texto pode ser movido (campo "Onde fica" do editor).
const WHERE = [['recomendacao', 'Recomendações (vão para a ficha e o PDF)'], ['combinado', 'Combinados (vão para a ficha e o PDF)'], ['texto', 'Textos prontos (para copiar; ativos viram prescrição ou pedido de exames)'], ['conduta', 'Condutas (anotações suas)']];

// Aviso quando o banco ainda não tem a coluna "active" (falta rodar o supabase/schema.sql de novo).
const SCHEMA_KIND_MSG = 'Para usar Textos prontos, falta atualizar o banco: rode no SQL Editor do Supabase o trecho que eu mandei (constraint recommendations_kind_check). Depois aperte Ctrl + Shift + R.';
const SCHEMA_MSG = 'Para o botão Ativa/Inativa funcionar, falta rodar o arquivo do Supabase de novo: copie todo o supabase/schema.sql do GitHub, cole no SQL Editor do Supabase e clique em Run. Depois aperte Ctrl + Shift + R.';

export function RecommendationsPage({ kind = 'recomendacao' }) {
  const K = KINDS[kind];
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [editing, setEditing] = useState(null); // {} = nova; objeto = editar
  const [copied, setCopied] = useState(null);
  const [open, setOpen] = useState({}); // cartões com o texto inteiro aberto

  const load = () => run(supabase.from('recommendations').select('*').eq('kind', kind).order('title')).then(setItems).catch(setError);
  useEffect(() => { load(); }, []);

  const categories = useMemo(() => [...new Set((items || []).map((r) => r.category).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [items]);
  const shown = useMemo(() => {
    const words = norm(q).split(' ').filter(Boolean);
    return (items || [])
      .filter((r) => !cat || r.category === cat)
      .filter((r) => { const hay = norm(`${r.title} ${r.category || ''} ${r.body}`); return words.every((w) => hay.includes(w)); })
      .sort((a, b) => (a.category || '~').localeCompare(b.category || '~') || a.title.localeCompare(b.title));
  }, [items, q, cat]);

  async function copy(r) {
    await copyOrShow(toPlain(r.body)); // texto simples (serve para colar em qualquer lugar)
    setCopied(r.id);
    setTimeout(() => setCopied((x) => (x === r.id ? null : x)), 2500);
  }
  // Ativa / Inativa: só as ativas aparecem para escolher na ficha do paciente.
  async function toggleActive(r) {
    const active = r.active === false;
    setItems((l) => l.map((x) => (x.id === r.id ? { ...x, active } : x)));
    try { await run(supabase.from('recommendations').update({ active }).eq('id', r.id)); }
    catch (err) {
      setError(/active/.test(err?.message || '') ? new Error(SCHEMA_MSG) : err);
      load();
    }
  }
  // Textos prontos: Ativo = vira documento (com "exame" no título → pedido de exames; os outros → Prescrições da ficha).
  async function toggleDoc(r) {
    const doc_active = !r.doc_active;
    setItems((l) => l.map((x) => (x.id === r.id ? { ...x, doc_active } : x)));
    try { await run(supabase.from('recommendations').update({ doc_active }).eq('id', r.id)); }
    catch (err) {
      setError(/doc_active/.test(err?.message || '') ? new Error(SCHEMA_MSG) : err);
      load();
    }
  }
  async function remove(r) {
    if (!confirm(`Apagar ${K.fem ? 'a' : 'o'} ${K.one} "${r.title}"?`)) return;
    try { await run(supabase.from('recommendations').delete().eq('id', r.id)); load(); } catch (err) { setError(err); }
  }

  if (!items && !error) return html`<${Loading} />`;
  return html`
    <div class="page-head">
      <h1>${K.title}</h1>
      <button class="btn btn-primary" onClick=${() => setEditing({})}>${K.newLabel}</button>
    </div>
    <${ErrorBox} error=${error} />
    ${K.switch && items && items.length > 0 && !('active' in items[0]) && html`<div class="alert">⚠️ ${SCHEMA_MSG}</div>`}
    ${K.docSwitch && items && items.length > 0 && !('doc_active' in items[0]) && html`<div class="alert">⚠️ ${SCHEMA_MSG}</div>`}
    ${K.docSwitch && html`<p class="muted small">Ligue <strong>Ativo</strong> nos textos que viram documento: o que tem “exame” no título vira o${' '}<strong>pedido de exames</strong>; os outros (magnésio, melatonina, vitaminas…) aparecem no quadro${' '}<strong>💊 Prescrições</strong>${' '}da ficha, para gerar a folha de prescrição. Os inativos (boas-vindas, mensagens…) ficam só para copiar.</p>`}
    <section class="card rec-toolbar">
      <input type="search" class="rec-search" placeholder=${K.search} value=${q} onInput=${(e) => setQ(e.target.value)} aria-label=${'Buscar ' + K.one} />
      ${categories.length > 0 && html`
        <div class="seg rec-cats">
          <button class=${!cat ? 'on' : ''} onClick=${() => setCat('')}>Todas (${items.length})</button>
          ${categories.map((c) => html`<button class=${cat === c ? 'on' : ''} onClick=${() => setCat(cat === c ? '' : c)}>${c} (${items.filter((r) => r.category === c).length})</button>`)}
        </div>`}
    </section>

    ${items && items.length === 0 && html`
      <section class="card empty">
        <h2>${K.fem ? 'Nenhuma' : 'Nenhum'} ${K.one} ainda</h2>
        <p>${K.empty}</p>
        <button class="btn btn-primary" onClick=${() => setEditing({})}>${K.newLabel}</button>
      </section>`}
    ${items && items.length > 0 && shown.length === 0 && html`<p class="muted">Nada encontrado para “${q}”.</p>`}

    ${shown.length > 0 && html`
      <section class="card rec-list">
        ${shown.map((r, i) => {
          const isOpen = open[r.id];
          const newCat = i === 0 || (shown[i - 1].category || '') !== (r.category || '');
          return html`
            ${newCat && html`<div class="rec-cat-head">${r.category || 'Sem categoria'}</div>`}
            <div class=${'rec-row' + (isOpen ? ' open' : '') + (K.switch && r.active === false ? ' inactive' : '')} key=${r.id}>
              <div class="rec-row-main">
                <button class="rec-row-title" onClick=${() => setOpen({ ...open, [r.id]: !isOpen })} aria-expanded=${!!isOpen}>
                  <span class="muted">${isOpen ? '▾' : '▸'}</span> ${r.title}
                </button>
                ${!isOpen && html`<div class="rec-row-preview muted small">${toPlain(r.body).replace(/\s+/g, ' ').slice(0, 160)}${r.body.length > 160 ? '…' : ''}</div>`}
                ${isOpen && html`<div class="rec-body"><${RichText} text=${r.body} /></div>`}
              </div>
              <span class="row-actions rec-row-actions">
                ${K.switch && html`<label class=${'rec-switch' + (r.active === false ? ' off' : '')}
                  title=${r.active === false ? 'Inativa: não aparece para escolher na ficha do paciente.' : 'Ativa: aparece para escolher na ficha do paciente.'}>
                  <input type="checkbox" class="switch" checked=${r.active !== false} onChange=${() => toggleActive(r)} />
                  <span>${r.active === false ? 'Inativa' : 'Ativa'}</span>
                </label>`}
                ${K.docSwitch && html`<label class=${'rec-switch' + (r.doc_active ? '' : ' off')}
                  title=${r.doc_active ? 'Ativo: ' + (isExamTitle(r.title) ? 'é o seu pedido de exames.' : 'aparece em Prescrições, na ficha do paciente.') : 'Inativo: só para copiar.'}>
                  <input type="checkbox" class="switch" checked=${!!r.doc_active} onChange=${() => toggleDoc(r)} />
                  <span>${r.doc_active ? (isExamTitle(r.title) ? 'Ativo · 🧪 Pedido de exames' : 'Ativo · 💊 Prescrição') : 'Inativo'}</span>
                </label>`}
                <button class=${'btn btn-sm ' + (copied === r.id ? 'btn-primary' : '')} onClick=${() => copy(r)}>${copied === r.id ? '✓ Copiado' : '📋 Copiar'}</button>
                <button class="btn btn-sm btn-ghost" onClick=${() => setEditing(r)}>✏️ Editar</button>
                <button class="btn btn-sm btn-ghost" onClick=${() => remove(r)}>Apagar</button>
              </span>
            </div>`;
        })}
      </section>`}

    ${editing && html`<${RecEditor} rec=${editing} kind=${kind} categories=${categories} onClose=${() => setEditing(null)} onSaved=${() => { setEditing(null); load(); }} />`}`;
}

function RecEditor({ rec, kind, categories, onClose, onSaved }) {
  const K = KINDS[kind];
  const [title, setTitle] = useState(rec.title || '');
  const [category, setCategory] = useState(rec.category || '');
  const [body, setBody] = useState(rec.body || '');
  const [where, setWhere] = useState(kind); // aba onde o texto fica (dá para mover entre as abas)
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function save() {
    setBusy(true);
    setError(null);
    const row = { kind: where, title: title.trim(), category: category.trim() || null, body: body.trim(), updated_at: new Date().toISOString() };
    try {
      if (rec.id) await run(supabase.from('recommendations').update(row).eq('id', rec.id));
      else await run(supabase.from('recommendations').insert(row));
      onSaved();
    } catch (err) { setError(/kind_check/.test(err?.message || '') ? new Error(SCHEMA_KIND_MSG) : err); setBusy(false); }
  }

  return html`
    <${Modal} title=${(rec.id ? 'Editar ' : K.fem ? 'Nova ' : 'Novo ') + K.one} onClose=${onClose} wide>
      <${Field} label="Título">
        <input value=${title} onInput=${(e) => setTitle(e.target.value)} placeholder=${K.titlePh} maxlength="200" />
      <//>
      <${Field} label="Onde fica">
        <select value=${where} onChange=${(e) => setWhere(e.target.value)}>
          ${WHERE.map(([k, l]) => html`<option value=${k}>${l}</option>`)}
        </select>
        ${where !== kind && html`<span class="muted small">Ao salvar, este texto sai de “${K.title}” e vai para “${KINDS[where].title}”.</span>`}
      <//>
      <${Field} label="Categoria (opcional, para filtrar)">
        <input value=${category} onInput=${(e) => setCategory(e.target.value)} list="rec-cats" placeholder=${K.catPh} maxlength="80" />
        <datalist id="rec-cats">${categories.map((c) => html`<option value=${c} />`)}</datalist>
      <//>
      <${Field} label=${K.bodyLabel}>
        <${AutoText} rich images rows=${10} value=${body} onInput=${setBody} placeholder=${K.bodyPh} />
      <//>
      <${ErrorBox} error=${error} />
      <div class="actions">
        <button class="btn" onClick=${onClose}>Cancelar</button>
        <button class="btn btn-primary" disabled=${busy || !title.trim() || !body.trim()} onClick=${save}>${busy ? 'Salvando…' : '💾 Salvar'}</button>
      </div>
    <//>`;
}
