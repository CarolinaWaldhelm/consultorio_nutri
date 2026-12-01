// Guarda o pedido (paciente, assunto, mensagem) e abre a aba de conversas da Nutrium; a página da Nutrium preenche o
// "Enviar mensagem". Nada é enviado sozinho: quem clica em enviar é a nutricionista.
const NUTRIUM = 'https://app.nutrium.com/professionals/conversations';
const MAX_AGE = 2 * 60 * 1000; // pedidos com mais de 2 minutos são descartados
const HOME = 'https://app.nutrium.com/'; // a lista de pacientes é aprendida (página de onde ela entra nos perfis)
const PAIR_AGE = 10 * 60 * 1000; // "entre no perfil de Fulano" vale por 10 minutos

async function openNutrium(url = NUTRIUM) {
  const tabs = await chrome.tabs.query({ url: 'https://app.nutrium.com/*' });
  let tab;
  if (tabs.length) {
    tab = tabs[0];
    await chrome.tabs.update(tab.id, { active: true, url });
    await chrome.windows.update(tab.windowId, { focused: true });
  } else {
    tab = await chrome.tabs.create({ url });
  }
  // Reforço: quando a aba terminar de carregar, avisa a página (caso ela não tenha recarregado).
  const onUpdated = (id, info) => {
    if (id !== tab.id || info.status !== 'complete') return;
    chrome.tabs.onUpdated.removeListener(onUpdated);
    setTimeout(() => chrome.tabs.sendMessage(tab.id, { type: 'go' }).catch(() => {}), 500);
  };
  chrome.tabs.onUpdated.addListener(onUpdated);
  setTimeout(() => chrome.tabs.sendMessage(tab.id, { type: 'go' }).catch(() => {}), 4000);
}

async function getPending() {
  const { pending } = await chrome.storage.session.get('pending');
  return pending && Date.now() - pending.at < MAX_AGE ? pending : null;
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg.type === 'send') {
    chrome.storage.session.set({ pending: { ...msg.payload, at: Date.now(), id: Math.random().toString(36).slice(2), claimed: false } }).then(openNutrium);
    return false;
  }
  if (msg.type === 'peek') { getPending().then(reply); return true; }
  // ---- Número do perfil de cada paciente na Nutrium (aprendido sozinho) ----
  if (msg.type === 'open') { if (/^https:\/\/app\.nutrium\.com\/patients\/\d+\/information$/.test(String(msg.url || ''))) openNutrium(msg.url); return false; }
  if (msg.type === 'find') { findProfile(msg.name).then((id) => reply({ id })); return true; }
  if (msg.type === 'pair') {
    // Procura sozinha: abre as conversas, busca o nome no "Enviar para" e tenta o perfil com o número encontrado.
    // Se já sabe o endereço da busca, pergunta direto de qualquer página da Nutrium (mais rápido); senão, pelas mensagens.
    chrome.storage.local.get('searchUrl').then(({ searchUrl }) =>
      chrome.storage.session.set({ pair: { name: msg.name, pid: msg.pid, siteTab: _sender.tab && _sender.tab.id, at: Date.now(), mode: searchUrl ? 'fetch' : 'lookup', claimed: false, searchUrl: searchUrl || null } })
        .then(() => openNutrium(searchUrl ? HOME : NUTRIUM)));
    return false;
  }
  if (msg.type === 'pair-peek') { getPair().then((p) => reply(p ? { name: p.name, mode: p.mode, claimed: p.claimed, cands: p.cands || null, searchUrl: p.searchUrl || null } : null)); return true; }
  if (msg.type === 'search-url') { if (msg.url) chrome.storage.local.set({ searchUrl: msg.url }); return false; }
  // A pergunta direta falhou: esquece o endereço e faz pelo caminho das mensagens.
  if (msg.type === 'pair-fallback') {
    getPair().then(async (p) => {
      await chrome.storage.local.remove('searchUrl');
      if (p) await chrome.storage.session.set({ pair: { ...p, mode: 'lookup', claimed: false, searchUrl: null } });
      if (_sender.tab) chrome.tabs.update(_sender.tab.id, { url: NUTRIUM });
      reply(true);
    });
    return true;
  }
  if (msg.type === 'pair-claim') {
    getPair().then(async (p) => {
      if (!p || (p.mode !== 'lookup' && p.mode !== 'fetch') || p.claimed) return reply(false);
      await chrome.storage.session.set({ pair: { ...p, claimed: true } });
      reply(true);
    });
    return true;
  }
  // Números para testar como perfil: vai para o primeiro; os outros ficam para depois.
  if (msg.type === 'pair-cands' || msg.type === 'pair-next') {
    getPair().then(async (p) => {
      if (!p) return reply(null);
      const list = msg.type === 'pair-cands' ? (msg.cands || []) : (p.cands || []);
      const next = list[0];
      // Sem número para testar: passa a esperar que ela abra o perfil (lista de pacientes ou página inicial).
      if (!next) {
        await chrome.storage.session.set({ pair: { ...p, mode: 'manual', cands: [] } });
        const { listUrl, badPaths } = await chrome.storage.local.get(['listUrl', 'badPaths']);
        const url = listUrl && !(badPaths || []).includes(listUrl) && listUrl !== 'https://app.nutrium.com/patients' ? listUrl : HOME;
        if (_sender.tab) chrome.tabs.update(_sender.tab.id, { url });
        return reply({ manual: true });
      }
      await chrome.storage.session.set({ pair: { ...p, mode: 'try', cands: list.slice(1) } });
      if (_sender.tab) chrome.tabs.update(_sender.tab.id, { url: `https://app.nutrium.com/patients/${next}/information` });
      reply({ id: next });
    });
    return true;
  }
  if (msg.type === 'learn') { learnProfile(msg).then(reply); return true; }
  // Página de onde ela entrou num perfil (normalmente a lista de pacientes): vira o lugar que o 👤 abre.
  if (msg.type === 'bad-path') {
    // Endereço que deu erro: nunca mais vale como lista de pacientes.
    chrome.storage.local.get(['listUrl', 'badPaths']).then(({ listUrl, badPaths }) => {
      const url = 'https://app.nutrium.com' + String(msg.path || '');
      const bad = [...new Set([...(badPaths || []), url])].slice(-20);
      const upd = { badPaths: bad };
      chrome.storage.local.set(upd);
      if (listUrl === url) chrome.storage.local.remove('listUrl');
    }).then(() => reply(true));
    return true;
  }
  if (msg.type === 'list-path') {
    const path = String(msg.path || '');
    if (path.startsWith('/') && path !== '/patients' && !/^\/(?:professionals\/)?patients\/\d+/.test(path) && !/conversations/.test(path)) {
      chrome.storage.local.get(['listUrl', 'badPaths']).then(({ listUrl, badPaths }) => {
        if ((badPaths || []).includes('https://app.nutrium.com' + path)) return;
        const keep = listUrl && /patient|client/i.test(listUrl) && !/patient|client/i.test(path);
        if (!keep) chrome.storage.local.set({ listUrl: 'https://app.nutrium.com' + path });
      });
    }
    return false;
  }
  // A primeira parte da página que achar o botão "Enviar mensagem" assume o pedido (as outras ficam quietas).
  if (msg.type === 'claim') {
    getPending().then(async (p) => {
      if (!p || p.id !== msg.id || p.claimed) return reply(false);
      await chrome.storage.session.set({ pending: { ...p, claimed: true } });
      reply(true);
    });
    return true;
  }
  if (msg.type === 'done') { chrome.storage.session.remove('pending').then(() => reply(true)); return true; }
  // Escolher o paciente usando os comandos do próprio Select2 da Nutrium (roda dentro da página, no "mundo" dela).
  if (msg.type === 'select2') {
    chrome.scripting.executeScript({ target: { tabId: _sender.tab.id, frameIds: [_sender.frameId] }, world: 'MAIN', func: select2Pick, args: [msg.name] })
      .then((r) => reply(r && r[0] ? r[0].result : { err: 'sem resposta' }))
      .catch((e) => reply({ err: String(e && e.message || e) }));
    return true;
  }
  return false;
});

/** Roda na página da Nutrium: abre o Select2 do "Enviar para", busca o nome e escolhe o resultado. Só devolve sim/não
 *  e um resumo técnico (sem dados do paciente) para o diagnóstico. */
async function select2Pick(name) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const want = norm(name).split(' ').filter(Boolean);
  const match = (t) => { const x = norm(t); return x.includes(want[0]) && x.includes(want[want.length - 1]); };
  const shown = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none';
  const notes = [];
  // A Nutrium monta o Select2 do "Enviar para" um pouco depois de a janela abrir (e pode até trocar o campo):
  // procura de novo a cada 200 ms, por até ~8 s, até o campo ter o Select2 pronto.
  const boxOf = (e) => { const g = e.closest('.form-group') || e.parentElement; return g && g.querySelector('.select2-container'); };
  const jqs = [];
  const findJq = () => { try { for (const k of Object.getOwnPropertyNames(window)) { try { const v = window[k]; if (v && v.fn && v.fn.jquery && !jqs.includes(v)) jqs.push(v); } catch (_) {} } } catch (_) {} };
  const instOf = (nodes) => {
    for (const j of jqs) for (const n of nodes) { try { const d = n && j(n).data('select2'); if (d && d.open) return d; } catch (_) {} }
    for (const n of nodes) {
      if (!n) continue;
      for (const k of Object.keys(n)) { if (!/^jQuery/.test(k)) continue; const v = n[k]; if (v && typeof v === 'object' && v.select2 && v.select2.open) return v.select2; }
    }
    return null;
  };
  let all = [], el = null, box = null, ownDrop = null, inst = null, waited = 0;
  for (; waited < 40; waited++) {
    if (waited % 5 === 0) findJq();
    all = [...document.querySelectorAll('select[name="conversation[recipient_id]"], input[name="conversation[recipient_id]"]')];
    el = all.find((e) => shown(boxOf(e))) || all.find((e) => boxOf(e)) || all[0] || null;
    box = el && boxOf(el);
    ownDrop = box && box.querySelector('.select2-drop');
    inst = el && instOf([el, box, ownDrop]);
    if (box && inst && shown(box)) break;
    if (box && shown(box) && waited >= 15) break; // tem a caixa mas não achou a instância: segue imitando a pessoa
    await sleep(200);
  }
  const expandos = [];
  for (const n of [el, box, ownDrop]) if (n) for (const k of Object.keys(n)) if (/^jQuery/.test(k)) expandos.push(typeof n[k]);
  notes.push(`campos: ${all.length} · esperou: ${(waited * 0.2).toFixed(1)} s`);
  if (!el) return { err: ['sem campo do destinatário', ...notes].join(' · ') };
  const choice = box && (box.querySelector('a.select2-choice') || box);
  const focusser = box && box.querySelector('.select2-focusser');
  notes.push(`jQuery: ${jqs.map((j) => j.fn.jquery + (j.fn.select2 ? '+s2' : '')).join(',') || 'nenhum'}${expandos.length ? ` · dados no campo: ${expandos.join(',')}` : ''} · Select2 achado: ${inst ? 'sim' : 'não'}`);
  // Números ligados ao paciente escolhido (valor do campo e números dos dados do resultado): um deles costuma ser o do perfil.
  const idsOf = () => {
    const out = [String(el.value || '')];
    try { const d = inst && inst.data && inst.data(); if (d && typeof d === 'object') for (const v of Object.values(d)) if (/^\d{3,}$/.test(String(v))) out.push(String(v)); } catch (_) {}
    try { const o = el.selectedOptions && el.selectedOptions[0]; if (o) for (const v of Object.values(o.dataset || {})) if (/^\d{3,}$/.test(String(v))) out.push(String(v)); } catch (_) {}
    return [...new Set(out.filter((x) => /^\d+$/.test(x)))];
  };
  // Endereço que a Nutrium consulta ao buscar um nome (para a extensão poder perguntar direto, sem abrir as mensagens).
  const searchUrlOf = () => {
    try {
      const q1 = want[0];
      const hit = performance.getEntriesByType('resource').map((e) => e.name).reverse()
        .find((u) => { try { const x = new URL(u, location.href); return x.origin === location.origin && [...x.searchParams.values()].some((v) => norm(v) === q1 || norm(v) === norm(name) || norm(v) === `${want[0]} ${want[want.length - 1]}`); } catch (_) { return false; } });
      if (!hit) return null;
      const x = new URL(hit, location.href);
      for (const [k, v] of [...x.searchParams.entries()]) {
        const nv = norm(v);
        if (nv === q1 || nv === norm(name) || nv === `${want[0]} ${want[want.length - 1]}`) x.searchParams.set(k, '__Q__');
      }
      if (/^\d+$/.test(x.searchParams.get('_') || '')) x.searchParams.delete('_'); // "anti-cache" do jQuery
      return x.pathname + x.search;
    } catch (_) { return null; }
  };
  const done = (ok, extra) => ({ ok, ids: ok ? idsOf() : [], searchUrl: searchUrlOf(), err: ok ? '' : [extra, ...notes].filter(Boolean).join(' · ') });

  const chosenText = () => (box && box.querySelector('.select2-chosen') || {}).textContent || '';
  const isOk = () => !!el.value && match(chosenText() || '');
  const mouse = (t, type) => t && t.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window, button: 0 }));
  const key = (t, type, code) => {
    if (!t) return;
    const e = new KeyboardEvent(type, { bubbles: true, cancelable: true, key: code === 13 ? 'Enter' : code === 40 ? 'ArrowDown' : 'a' });
    Object.defineProperty(e, 'keyCode', { get: () => code }); Object.defineProperty(e, 'which', { get: () => code });
    t.dispatchEvent(e);
  };
  const drops = () => [...document.querySelectorAll('.select2-drop')].filter(shown);
  const drop = () => drops().find((d) => d.classList.contains('select2-drop-active')) || drops()[0];
  const isOpen = () => (inst && inst.opened && inst.opened()) || (box && box.classList.contains('select2-dropdown-open')) || !!drop();

  // Abre a lista: tenta um jeito de cada vez e anota qual funcionou.
  const ways = [
    ['comando', () => inst && inst.open()],
    ['mousedown', () => mouse(choice, 'mousedown')],
    ['teclado', () => { focusser && focusser.focus(); key(focusser, 'keydown', 40); }],
    ['clique', () => { mouse(choice, 'mousedown'); mouse(choice, 'mouseup'); mouse(choice, 'click'); }],
  ];
  const tried = [];
  for (const [label, fn] of ways) {
    if (label === 'comando' && !inst) continue;
    try { fn(); } catch (e) { tried.push(`${label}: erro`); continue; }
    await sleep(350);
    const open = isOpen();
    tried.push(`${label}: ${open ? 'abriu' : 'não'}`);
    if (open) break;
  }
  notes.push(`abrir: ${tried.join(', ')} · caixa: ${box ? box.className.replace(/\s+/g, '.') : '-'} · listas visíveis: ${drops().length}`);
  if (!isOpen()) return done(false, 'a lista não abriu');

  const searchBox = () => (inst && inst.search && inst.search[0]) || (drop() && drop().querySelector('.select2-input')) || [...document.querySelectorAll('.select2-input')].find(shown);
  const resultItems = () => {
    const root = (inst && inst.results && inst.results[0]) || drop() || document;
    return [...root.querySelectorAll('.select2-result-selectable')];
  };
  const searchFor = async (q) => {
    const search = searchBox();
    if (!search) return null;
    search.focus();
    search.value = q;
    if (inst && inst.search && inst.search.trigger) inst.search.trigger('input');
    else { search.dispatchEvent(new Event('input', { bubbles: true })); key(search, 'keyup', 65); }
    for (let i = 0; i < 40; i++) { // até ~8 s esperando o servidor
      await sleep(200);
      const li = resultItems().filter((x) => match(x.textContent));
      if (li.length) return li.find((x) => norm(x.textContent) === norm(name)) || li[0];
      const root = (inst && inst.results && inst.results[0]) || drop();
      if (root && root.querySelector('.select2-no-results') && i > 10) break;
    }
    return null;
  };
  let li = await searchFor(name);
  if (!li && want.length > 2) li = await searchFor(`${want[0]} ${want[want.length - 1]}`);
  if (!li) li = await searchFor(want[0]);
  notes.push(`busca: ${searchBox() ? 'ok' : 'não achei'} · itens na lista: ${resultItems().length}`);
  if (!li) { try { inst && inst.close(); } catch (_) {} return done(false, 'nenhum resultado com o nome'); }

  // Escolhe: pelo comando do Select2, senão imitando o mouse, senão pelo Enter.
  if (inst && inst.findHighlightableChoices && inst.selectHighlighted) {
    try { const idx = [...inst.findHighlightableChoices()].indexOf(li); if (idx >= 0) { inst.highlight(idx); inst.selectHighlighted(); } } catch (_) {}
    await sleep(400);
  }
  if (!isOk()) {
    const target = li.querySelector('.select2-result-label') || li;
    mouse(target, 'mouseover'); mouse(target, 'mousemove'); mouse(target, 'mousedown'); mouse(target, 'mouseup');
    await sleep(500);
  }
  if (!isOk()) {
    li.classList.add('select2-highlighted');
    key(searchBox(), 'keydown', 13);
    await sleep(400);
  }
  return done(isOk(), `resultado achado, mas não ficou escolhido (valor: ${el.value ? 'sim' : 'não'})`);
}

// ---------- Perfis da Nutrium ----------
// Guardado só neste computador (chrome.storage.local): número do perfil → nomes que aparecem no topo da página dele.
const normName = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
async function getProfiles() { const { profiles } = await chrome.storage.local.get('profiles'); return profiles || {}; }
async function getPair() {
  const { pair } = await chrome.storage.session.get('pair');
  return pair && Date.now() - pair.at < PAIR_AGE ? pair : null;
}
// "Fulano da Silva" bate com a linha "fulano da silva" ou "fulano da silva standard" (nome seguido de etiqueta).
const nameHits = (cand, name) => cand === name || cand.startsWith(name + ' ');
async function findProfile(name) {
  const want = normName(name);
  if (!want) return null;
  const profiles = await getProfiles();
  const ids = Object.keys(profiles);
  // Linhas que aparecem em muitos perfis (o nome da própria nutricionista, menus) não identificam ninguém.
  const freq = {};
  for (const id of ids) for (const c of new Set(profiles[id].names || [])) freq[c] = (freq[c] || 0) + 1;
  const hits = ids.filter((id) => (profiles[id].names || []).some((c) => nameHits(c, want) && (freq[c] < 3 || ids.length < 3)));
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) return hits.sort((a, b) => (profiles[b].at || 0) - (profiles[a].at || 0))[0]; // o visto por último
  return null;
}
async function learnProfile({ id, names, hasPairName }) {
  if (!/^\d+$/.test(String(id))) return {};
  const profiles = await getProfiles();
  profiles[id] = { names: (names || []).slice(0, 15), at: Date.now() };
  const keys = Object.keys(profiles);
  if (keys.length > 4000) keys.sort((a, b) => profiles[a].at - profiles[b].at).slice(0, keys.length - 4000).forEach((k) => delete profiles[k]);
  await chrome.storage.local.set({ profiles });
  const pair = await getPair();
  if (!pair || !hasPairName) return {};
  await chrome.storage.session.remove('pair');
  if (pair.siteTab != null) chrome.tabs.sendMessage(pair.siteTab, { type: 'nutrium-id', pid: pair.pid, id: String(id) }).catch(() => {});
  return { pairedName: pair.name, goInfo: true };
}
