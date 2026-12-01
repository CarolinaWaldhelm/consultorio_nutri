// Roda na Nutrium: abre "Enviar mensagem", escolhe o paciente em "Enviar para" e preenche Assunto e Mensagem.
// Não clica em enviar: a nutricionista confere e envia.
// Roda na página (e nos quadros internos) da Nutrium. Começa ao carregar e também quando a extensão avisa ("go").
let running = false;
async function start() {
  if (running || !location.hostname.endsWith('nutrium.com')) return;
  running = true;
  try {
    const p = await chrome.runtime.sendMessage({ type: 'peek' });
    if (!p || p.claimed) return;
    const top = window === window.top;
    if (top) toast('Consultório Nutri · 1/4: procurando o botão “Enviar mensagem”…', false, true);
    const open = await waitFor(findOpenButton, 30000);
    if (!open) {
      if (top) {
        await sleep(1500);
        const again = await chrome.runtime.sendMessage({ type: 'peek' });
        if (again && !again.claimed) failToast('não achei o botão “Enviar mensagem” nesta tela');
      }
      return;
    }
    if (!(await chrome.runtime.sendMessage({ type: 'claim', id: p.id }))) return;
    try { await fill(p, open); } catch (err) { failToast(err.message, open); }
    await chrome.runtime.sendMessage({ type: 'done' });
  } finally { running = false; }
}
start();
lookup();
chrome.runtime.onMessage.addListener((msg) => { if (msg.type === 'go') { start(); lookup(); watchProfile(); } });

/** Caminho rápido: pergunta o nome direto ao endereço de busca da Nutrium (aprendido na busca do "Enviar para"). */
async function fetchLookup(p) {
  if (!(await chrome.runtime.sendMessage({ type: 'pair-claim' }))) return;
  toast(`Consultório Nutri: procurando ${p.name} na Nutrium…`, false, true);
  const want = norm(p.name).split(' ').filter(Boolean);
  const tries = [p.name, `${want[0]} ${want[want.length - 1]}`, want[0]];
  try {
    for (const q of [...new Set(tries)]) {
      const url = p.searchUrl.replace('__Q__', encodeURIComponent(q));
      const res = await fetch(url, { credentials: 'include', headers: { Accept: 'application/json, text/javascript, */*' } });
      if (!res.ok) throw new Error('busca ' + res.status);
      const data = await res.json();
      const ids = idsFromResults(data, p.name);
      if (ids.length) { await chrome.runtime.sendMessage({ type: 'pair-cands', cands: ids.slice(0, 4) }); return; }
    }
    throw new Error('sem resultado');
  } catch (_) {
    await chrome.runtime.sendMessage({ type: 'pair-fallback' }); // tenta pelo caminho das mensagens
  }
}
/** Procura, na resposta da busca, os itens com o nome do paciente e devolve os números deles (nome exato primeiro). */
function idsFromResults(data, name) {
  const want = norm(name).split(' ').filter(Boolean);
  const exact = [], partial = [];
  const walk = (o, depth) => {
    if (!o || typeof o !== 'object' || depth > 6) return;
    if (Array.isArray(o)) { o.forEach((x) => walk(x, depth + 1)); return; }
    const strs = Object.values(o).filter((v) => typeof v === 'string');
    const nums = Object.entries(o).filter(([k, v]) => /^\d{3,}$/.test(String(v)) && /id$/i.test(k)).map(([, v]) => String(v));
    if (nums.length && strs.some((t) => nameMatch(t, want))) (strs.some((t) => norm(t) === norm(name)) ? exact : partial).push(...nums);
    Object.values(o).forEach((v) => walk(v, depth + 1));
  };
  walk(data, 0);
  return [...new Set([...exact, ...partial])];
}

/** 👤 de um paciente ainda desconhecido: abre o "Enviar mensagem", busca o nome no "Enviar para" e vai para o perfil
 *  com o número encontrado (a página do perfil confere o nome antes de guardar). */
let looking = false;
async function lookup() {
  if (looking || !location.hostname.endsWith('nutrium.com') || profileId()) return;
  looking = true;
  try {
    const p = await chrome.runtime.sendMessage({ type: 'pair-peek' });
    if (p && p.mode === 'fetch' && !p.claimed && window === window.top) { await fetchLookup(p); return; }
    if (!p || p.mode !== 'lookup' || p.claimed) return;
    const top = window === window.top;
    if (top) toast(`Consultório Nutri: procurando ${p.name} na Nutrium…`, false, true);
    const open = await waitFor(findOpenButton, 30000);
    if (!open) return;
    if (!(await chrome.runtime.sendMessage({ type: 'pair-claim' }))) return;
    toast(`Consultório Nutri: procurando ${p.name} na Nutrium…`, false, true);
    press(open);
    if (!(await waitFor(findModal, 3000))) open.click();
    if (!(await waitFor(findModal, 10000))) { await chrome.runtime.sendMessage({ type: 'pair-cands', cands: [] }); return; }
    await sleep(900);
    lastIds = [];
    const picked = await pickPatient(p.name);
    let ids = lastIds.slice();
    const sel = findModal() && findModal().querySelector('select[name*="recipient"], input[name*="recipient"]');
    if (picked && sel && /^\d+$/.test(sel.value) && !ids.includes(sel.value)) ids.unshift(sel.value);
    if (!picked) ids = [];
    if (!ids.length) toast(`Consultório Nutri: não achei ${p.name} na busca. Abra o perfil dele(a) e eu guardo o link.`, true, true);
    await chrome.runtime.sendMessage({ type: 'pair-cands', cands: ids.slice(0, 4) });
  } catch (_) {
    chrome.runtime.sendMessage({ type: 'pair-cands', cands: [] });
  } finally { looking = false; }
}

// ---------- Aprender o número do perfil de cada paciente ----------
// Ao abrir o perfil de um paciente (…/patients/NÚMERO/…), anota o número junto com os nomes do topo da página.
// Se o Consultório pediu ("entre no perfil de Fulano"), avisa o site e leva para a aba Informações.
const NAME_LINE = /^[A-ZÀ-Ý][A-Za-zÀ-ÿ'’.-]+(?: [A-Za-zÀ-ÿ'’.-]+){1,8}$/;
const profileId = () => { const m = location.pathname.match(/^\/(?:professionals\/)?patients\/(\d+)(?:\/|$)/); return m ? m[1] : null; };
function nameLines() {
  const lines = ((document.body && document.body.innerText) || '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 80);
  return [...new Set(lines.filter((l) => l.length <= 80 && NAME_LINE.test(l)).map(norm))].slice(0, 15);
}
const isErrorPage = () => /^erro\b|not found|404/i.test(document.title) || /p[áa]gina n[ãa]o encontrada/i.test(((document.body && document.body.innerText) || '').slice(0, 2000));
let learnedPath = '';
let prevPath = ''; // página anterior dentro da Nutrium (quando ela troca de página sem recarregar)
async function learnHere() {
  if (window !== window.top || !location.hostname.endsWith('nutrium.com')) return;
  const id = profileId();
  const pair = await chrome.runtime.sendMessage({ type: 'pair-peek' });
  if (!id) {
    // Página de erro (404): se a extensão tinha guardado este endereço como "lista de pacientes", esquece e vai para o início.
    if (isErrorPage()) {
      await chrome.runtime.sendMessage({ type: 'bad-path', path: location.pathname + location.search });
      if (pair) { location.replace('/'); return; }
    }
    if (pair && pair.mode === 'manual' && learnedPath !== location.pathname) { learnedPath = location.pathname; toast(`Consultório Nutri: abra o perfil de ${pair.name} e eu guardo o link para as próximas vezes.`, false, true); }
    return;
  }
  if (learnedPath === location.pathname) return;
  learnedPath = location.pathname;
  // De onde ela veio (a lista de pacientes): pela troca de página dentro da Nutrium ou pelo endereço anterior.
  let from = prevPath;
  try { if (!from && document.referrer && new URL(document.referrer).hostname === location.hostname) from = new URL(document.referrer).pathname + new URL(document.referrer).search; } catch (_) {}
  if (from) chrome.runtime.sendMessage({ type: 'list-path', path: from });
  const want = pair ? norm(pair.name) : '';
  let names = [], has = false;
  for (let i = 0; i < 24; i++) { // espera a página mostrar o nome (até ~12 s)
    names = nameLines();
    has = !!want && norm(document.body.innerText).includes(want);
    if (isErrorPage() && i >= 2) break;
    if ((names.length && (!want || has)) || (i >= 6 && names.length && !want)) break;
    await sleep(500);
  }
  if (isErrorPage()) { // esse número não é um perfil
    if (pair && pair.mode === 'try') {
      const n = await chrome.runtime.sendMessage({ type: 'pair-next' });
      if (n && n.manual) toast(`Consultório Nutri: não consegui abrir o perfil de ${pair.name} sozinha. Abra o perfil dele(a) e eu guardo o link.`, true, true);
    }
    return;
  }
  const r = await chrome.runtime.sendMessage({ type: 'learn', id, names, hasPairName: has });
  if (r && r.pairedName) {
    toast(`Guardei o perfil de ${r.pairedName}. Da próxima vez, o 👤 do Consultório abre direto aqui.`);
    if (r.goInfo && !/\/information/.test(location.pathname)) location.assign(`/patients/${id}/information`);
  } else if (pair && !has && pair.mode === 'try') {
    // O número testado não era o perfil dessa pessoa: tenta o próximo (ou passa a esperar que ela abra o perfil).
    const n = await chrome.runtime.sendMessage({ type: 'pair-next' });
    if (n && n.manual) toast(`Consultório Nutri: não consegui abrir o perfil de ${pair.name} sozinha. Abra o perfil dele(a) e eu guardo o link.`, true, true);
  } else if (pair && !has) {
    learnedPath = ''; // não era o paciente pedido: continua esperando
    toast(`Consultório Nutri: este não parece ser o perfil de ${pair.name}. Abra o perfil dele(a) e eu guardo o link.`, true, true);
  }
}
function watchProfile() { learnHere().catch(() => {}); }
watchProfile();
// A Nutrium pode trocar de página sem recarregar: confere o endereço de vez em quando.
if (window === window.top) { let last = location.pathname + location.search; setInterval(() => { const now = location.pathname + location.search; if (now !== last) { prevPath = last; last = now; watchProfile(); } }, 1000); }

/** O quadro "Enviar mensagem": o pedaço da página que tem "Enviar para", "Assunto" e a caixa de mensagem. */
function findModal() {
  const ta = [...document.querySelectorAll('textarea, [contenteditable=true]')].find(visible);
  for (let a = ta; a; a = a.parentElement) if (/Enviar para/.test(a.textContent) && /Assunto/.test(a.textContent)) return a;
  return null;
}

/** O botão "Enviar mensagem" da tela de Mensagens (o de fora do quadro). */
function findOpenButton() {
  const els = [...document.querySelectorAll('button, a, [role=button], span, div')]
    // Sem "\b": o ícone da seta tem um nome escondido grudado no texto (ex.: "Enviar mensagemarrow_forward").
    .filter((e) => visible(e) && /^enviar mensagem/i.test(e.textContent.trim()) && e.textContent.trim().length < 40);
  // Prefere o elemento mais interno com esse texto e sobe até algo clicável.
  const el = els.find((e) => ![...e.children].some((c) => /enviar mensagem/i.test(c.textContent))) || els[0];
  if (!el) return null;
  if (el.closest('[role=dialog], .modal')) return null; // não é o botão de dentro do quadro
  return el.closest('button, a, [role=button]') || el;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const visible = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

async function waitFor(fn, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(200); }
  return null;
}
function byText(selector, re, root = document) {
  return [...root.querySelectorAll(selector)].find((e) => visible(e) && re.test(e.textContent.trim()));
}
/** Valor que os frameworks (Vue/React) percebem: usa o "setter" nativo e dispara input/change. */
function setValue(el, value) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}
function press(el) {
  for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window }));
}
/** O primeiro campo (selector) que vem depois do rótulo (labelRe) dentro do quadro. */
function fieldNear(root, labelRe, selector) {
  const label = [...root.querySelectorAll('label, span, div, p, h4, h5, h6')].find((e) => e.children.length === 0 && labelRe.test(e.textContent.trim()));
  if (!label) return null;
  for (let a = label.parentElement; a && a !== root.parentElement; a = a.parentElement) {
    const c = [...a.querySelectorAll(selector)].filter(visible).find((x) => label.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (c) return c;
  }
  return null;
}

// O que aconteceu em cada etapa (vai no "Copiar informações para o Claude").
const info = {};
let lastIds = []; // números do paciente escolhido no "Enviar para" (para achar o perfil)

/** Escreve como se fosse digitado (funciona com qualquer framework); se não pegar, usa o jeito direto. */
function typeInto(el, value) {
  el.focus();
  try { el.select?.(); } catch { /* alguns campos não deixam */ }
  const ok = document.execCommand && document.execCommand('insertText', false, value);
  if (!ok || el.value !== value) setValue(el, value);
}

const nameMatch = (t, want) => { const x = norm(t); return x.includes(want[0]) && x.includes(want[want.length - 1]); };
const OPTION_SEL = '[role=option], li, [class*=option], [class*=item], [class*=result], [class*=dropdown] div, [class*=menu] div';

/**
 * "Enviar para" da Nutrium = Select2 (v3) sobre um <select name="conversation[recipient_id]"> escondido.
 * 1º jeito: escolher direto no <select> escondido e avisar (evento "change"); o Select2 atualiza o campo visível.
 * 2º jeito: abrir o Select2 ("a.select2-choice"), digitar na busca dele e clicar no resultado.
 */
async function pickSelect2(name) {
  const want = norm(name).split(' ').filter(Boolean);
  const modal = findModal();
  const cands = modal ? [...modal.querySelectorAll('select[name*="recipient"], input[name*="recipient"]')] : [];
  const hasBox = (x) => (x.closest('.form-group') || x.parentElement)?.querySelector('.select2-container');
  const sel = cands.find((x) => visible(hasBox(x) || x)) || cands.find(hasBox) || cands[0] || (modal && [...modal.querySelectorAll('select')].find((x) => x.closest('.recipient-select')));
  if (!sel) { info.select2 = 'sem campo do destinatário'; return null; }
  const options = sel.options ? [...sel.options] : [];
  const shownName = () => norm(sel.closest('.recipient-select, .form-group')?.querySelector('.select2-chosen')?.innerText || '');
  const isChosen = () => !!sel.value && (want.every((w) => shownName().includes(w)) || nameMatch((sel.options && sel.options[sel.selectedIndex]?.textContent) || '', want));
  const opts = options.filter((o) => o.value && nameMatch(o.textContent, want));
  const exact = opts.find((o) => norm(o.textContent) === norm(name)) || opts.sort((x, y) => x.textContent.length - y.textContent.length)[0];
  info.select2 = `${cands.length} campo(s); <${sel.tagName.toLowerCase()}> com ${options.length} opções; com o nome: ${opts.length}`;
  if (exact) {
    sel.value = exact.value;
    exact.selected = true;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    await sleep(500);
    if (isChosen()) { info.select2 += ' · escolhido pelo <select>'; return true; }
  }
  // 2º jeito: os comandos do próprio Select2, dentro da página (a Nutrium busca os pacientes no servidor ao digitar).
  const r = await chrome.runtime.sendMessage({ type: 'select2', name });
  lastIds = (r && r.ids) || [];
  if (r && r.ok && r.searchUrl) chrome.runtime.sendMessage({ type: 'search-url', url: r.searchUrl });
  info.select2 += ` · Select2 da página: ${r && r.ok ? 'escolhido' : (r && r.err) || 'não escolhido'}`;
  await sleep(300);
  if (isChosen() || (r && r.ok)) return true;
  // 3º jeito: pela própria lista do Select2, simulando o mouse.
  const choice = sel.closest('.recipient-select, .form-group')?.querySelector('a.select2-choice, .select2-choice');
  if (!choice) return isChosen();
  for (const t of ['mousedown', 'mouseup', 'click']) choice.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window, button: 0 }));
  await sleep(400);
  const search = [...document.querySelectorAll('.select2-drop-active .select2-input, .select2-input')].find(visible);
  if (search) {
    search.focus();
    setValue(search, name);
    for (const t of ['keydown', 'keyup']) search.dispatchEvent(new KeyboardEvent(t, { bubbles: true, key: 'a', keyCode: 65 }));
  }
  const li = await waitFor(() => [...document.querySelectorAll('.select2-drop-active .select2-result-selectable, .select2-results .select2-result-selectable')]
    .filter(visible).find((x) => nameMatch(x.textContent, want)), 8000);
  info.select2 += ` · busca do Select2: ${search ? 'ok' : 'não achei'}; resultado com o nome: ${li ? 'sim' : 'não'}`;
  if (li) {
    const target = li.querySelector('.select2-result-label') || li;
    for (const t of ['mouseover', 'mousemove', 'mousedown', 'mouseup', 'click']) target.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window, button: 0 }));
    await sleep(600);
  }
  return isChosen();
}

async function pickPatient(name) {
  const viaSelect2 = await pickSelect2(name);
  if (viaSelect2 !== null) { info.picked = viaSelect2 ? 'sim (Select2)' : 'não (Select2)'; return viaSelect2; }
  const want = norm(name).split(' ').filter(Boolean);
  const modal = findModal();
  const ctrl = fieldNear(modal, /^Enviar para$/i, 'input:not([type=hidden]), [role=combobox], select, [class*=select], [class*=multiselect], [class*=dropdown]');
  info.ctrl = ctrl ? chain(ctrl, 3) : '(não achei o campo)';
  if (!ctrl) return false;
  // Lista nativa (<select>): escolhe a opção com o nome.
  if (ctrl.tagName === 'SELECT') {
    const o = [...ctrl.options].find((x) => nameMatch(x.textContent, want));
    if (o) { ctrl.value = o.value; ctrl.dispatchEvent(new Event('change', { bubbles: true })); }
    return !!o;
  }
  // O nome também aparece na lista de conversas atrás do quadro: essas não contam.
  const before = new Set([...document.querySelectorAll(OPTION_SEL)].filter((o) => visible(o) && nameMatch(o.textContent, want)));
  press(ctrl); ctrl.click();
  await sleep(400);
  const active = document.activeElement;
  const input = (active && active.tagName === 'INPUT' && findModal()?.contains(active)) ? active
    : (ctrl.tagName === 'INPUT' ? ctrl : ctrl.querySelector('input'))
      || [...document.querySelectorAll('input')].find((i) => visible(i) && !before.has(i) && i !== active && !i.name && /buscar|pesquis|search|nome/i.test(i.placeholder || ''));
  info.input = input ? describe(input) : '(sem campo de digitar)';
  if (input) typeInto(input, name);
  const opt = await waitFor(() => [...document.querySelectorAll(OPTION_SEL)]
    .filter((o) => visible(o) && !before.has(o) && o.children.length < 10 && nameMatch(o.textContent, want) && !(input && (o === input || o.contains(input))))
    .sort((x, y) => x.textContent.length - y.textContent.length)[0], 8000);
  const shown = [...document.querySelectorAll(OPTION_SEL)].filter((o) => visible(o) && !before.has(o) && !findModal()?.contains(o)).slice(0, 5);
  info.options = opt ? chain(opt, 3) : `(nenhuma opção com o nome; itens novos na tela: ${shown.map((o) => describe(o)).join(' | ') || 'nenhum'})`;
  const openOptions = () => [...document.querySelectorAll(OPTION_SEL)].filter((o) => visible(o) && !before.has(o) && nameMatch(o.textContent, want) && !(input && o.contains(input)));
  // Confere: a lista fechou e o nome escolhido aparece no campo (innerText ignora o que está escondido).
  const chosen = () => {
    if (openOptions().length) return false;
    const c = fieldNear(findModal(), /^Enviar para$/i, 'input:not([type=hidden]), [role=combobox], select, [class*=select], [class*=multiselect], [class*=dropdown]');
    if (!c) return false;
    const box = c.closest('[class*=select], [class*=multiselect], [class*=dropdown], [role=combobox]') || c.parentElement || c;
    return nameMatch(box.innerText || '', want) || nameMatch(c.innerText || '', want);
  };
  const tries = [];
  if (opt) {
    // 1º: clique na opção (e no "dono" do clique, caso o texto esteja num pedaço interno).
    press(opt); opt.click();
    await sleep(600);
    tries.push('clique');
    if (!chosen()) {
      const holder = opt.closest('[role=option], li, [class*=option], [class*=item]');
      if (holder && holder !== opt) { press(holder); holder.click(); await sleep(600); tries.push('clique no item'); }
    }
  }
  // 2º: teclado (seta para baixo + Enter), como se faz à mão.
  if (!chosen() && input) {
    input.focus();
    for (const key of ['ArrowDown', 'Enter']) {
      for (const t of ['keydown', 'keypress', 'keyup']) input.dispatchEvent(new KeyboardEvent(t, { bubbles: true, cancelable: true, key, code: key, keyCode: key === 'Enter' ? 13 : 40, which: key === 'Enter' ? 13 : 40 }));
      await sleep(350);
    }
    await sleep(500);
    tries.push('teclado');
  }
  const okPick = chosen();
  info.picked = `${okPick ? 'sim' : 'não'} (tentativas: ${tries.join(', ') || 'nenhuma'})`;
  return okPick;
}

/** Preenche assunto e mensagem e confere se continuaram lá (a Nutrium pode limpar o quadro logo depois de abrir). */
async function fillTexts(p) {
  for (let k = 0; k < 5; k++) {
    const m = findModal();
    if (!m) return false;
    const subj = fieldNear(m, /^Assunto$/i, 'input:not([type=hidden]):not([type=checkbox]):not([type=radio])');
    const msg = fieldNear(m, /^Mensagem$/i, 'textarea') || m.querySelector('textarea');
    if (subj && p.subject && subj.value !== p.subject) typeInto(subj, p.subject);
    if (msg && p.text && msg.value !== p.text) typeInto(msg, p.text);
    await sleep(700);
    const m2 = findModal();
    const s2 = m2 && fieldNear(m2, /^Assunto$/i, 'input:not([type=hidden]):not([type=checkbox]):not([type=radio])');
    const t2 = m2 && (fieldNear(m2, /^Mensagem$/i, 'textarea') || m2.querySelector('textarea'));
    info.subject = s2 ? describe(s2) + (p.subject ? (s2.value === p.subject ? ' ✓' : ' ✗') : '') : '(sem campo Assunto)';
    info.message = t2 ? describe(t2) + (p.text ? (t2.value === p.text ? ' ✓' : ' ✗') : '') : '(sem campo Mensagem)';
    if ((!p.subject || (s2 && s2.value === p.subject)) && (!p.text || (t2 && t2.value === p.text))) return true;
  }
  return false;
}

async function fill(p, open) {
  toast('Consultório Nutri · 2/4: abrindo o “Enviar mensagem”…', false, true);
  press(open);
  if (!(await waitFor(findModal, 3000))) { open.click(); }
  if (!(await waitFor(findModal, 3000)) && open.parentElement) { press(open.parentElement); open.parentElement.click(); }
  if (!(await waitFor(findModal, 10000))) throw new Error('quadro "Enviar mensagem" não abriu');
  await sleep(900); // espera o quadro terminar de abrir (a Nutrium monta o quadro em etapas)

  toast('Consultório Nutri · 3/4: escolhendo o paciente…', false, true);
  const picked = p.name ? await pickPatient(p.name) : false;

  toast('Consultório Nutri · 4/4: preenchendo assunto e mensagem…', false, true);
  const texts = await fillTexts(p);
  findModal() && (fieldNear(findModal(), /^Mensagem$/i, 'textarea') || findModal().querySelector('textarea'))?.focus();

  const problems = [];
  if (p.name && !picked) problems.push(`escolha o paciente em “Enviar para”: ${p.name}`);
  if ((p.subject || p.text) && !texts) problems.push('o assunto/mensagem não ficou gravado: cole a mensagem com Ctrl+V');
  if (!problems.length) {
    toast(p.text ? 'Pronto: confira o paciente, o assunto e a mensagem e clique em “Enviar mensagem”.' : 'Paciente escolhido. Escreva ou cole a mensagem e clique em “Enviar mensagem”.', false, true);
    addDiagButton('tudo certo', null, true);
  } else {
    failToast(problems.join('; '));
  }
}

/** Aviso de erro com o botão que copia a estrutura técnica da tela (sem textos de pacientes) para ajustar a extensão. */
function failToast(reason, openBtn = null) {
  toast(`Não consegui terminar sozinha (${reason}). A mensagem está copiada: cole com Ctrl+V. `, true, true);
  addDiagButton(reason, openBtn);
}
function addDiagButton(reason, openBtn = null, small = false) {
  const el = document.getElementById('cn-toast');
  if (small) setTimeout(() => el?.remove(), 15000);
  const b = document.createElement('button');
  b.textContent = small ? 'ℹ️ informações' : '📋 Copiar informações para o Claude';
  b.style.cssText = 'margin-left:8px;padding:3px 10px;border-radius:6px;border:1px solid #c98a2e;background:#fff;cursor:pointer;font:13px system-ui';
  b.onclick = async () => { try { await navigator.clipboard.writeText(diagnostics(reason, openBtn)); b.textContent = '✓ Copiado: cole na conversa com o Claude'; } catch { prompt('Copie (Ctrl+C):', diagnostics(reason, openBtn)); } };
  const x = document.createElement('button');
  x.textContent = '✕'; x.style.cssText = 'margin-left:6px;border:0;background:none;cursor:pointer';
  x.onclick = () => el.remove();
  el.append(b, x);
}
/** Só a estrutura: etiquetas, classes, tipos e textos fixos da interface (curtos). Nunca o conteúdo digitado. */
function describe(e) {
  if (!e) return '(nada)';
  const attrs = ['role', 'type', 'disabled', 'aria-haspopup', 'aria-expanded', 'data-testid', 'placeholder', 'name', 'href'].filter((a) => e.hasAttribute(a))
    .map((a) => `${a}="${String(e.getAttribute(a)).slice(0, 40)}"`).join(' ');
  return `<${e.tagName.toLowerCase()} class="${String(e.className && e.className.baseVal !== undefined ? e.className.baseVal : e.className).slice(0, 120)}" ${attrs}>`;
}
function chain(e, n = 4) { const out = []; for (let a = e; a && out.length < n; a = a.parentElement) out.push(describe(a)); return out.join(' < '); }
function diagnostics(reason, openBtn) {
  const lines = [`Consultório Nutri → Nutrium ${chrome.runtime.getManifest().version} · ${location.pathname} · motivo: ${reason}`];
  const cands = [...document.querySelectorAll('button, a, [role=button], span, div')].filter((e) => visible(e) && /^enviar mensagem/i.test(e.textContent.trim()) && e.textContent.trim().length < 30).slice(0, 6);
  lines.push('Botões "Enviar mensagem": ' + (cands.length ? '' : 'nenhum'));
  cands.forEach((c) => lines.push('  ' + chain(c)));
  if (openBtn) lines.push('Clicado: ' + chain(openBtn));
  Object.entries(info).forEach(([k, v]) => lines.push(`etapa ${k}: ${v}`));
  const frames = document.querySelectorAll('iframe').length;
  lines.push(`iframes na página: ${frames} · quadro aberto: ${findModal() ? 'sim' : 'não'}`);
  const dlg = findModal() || document.querySelector('[role=dialog], .modal, [class*=modal], [class*=dialog]');
  if (dlg) {
    lines.push('Quadro: ' + describe(dlg));
    [...dlg.querySelectorAll('input, textarea, select, [role=combobox], [contenteditable=true], [class*=select]')].slice(0, 15)
      .forEach((f) => lines.push('  campo: ' + chain(f, 3)));
    [...dlg.querySelectorAll('label, h4, h5, h6, span')].filter((e) => e.children.length === 0 && /^(Enviar para|Categoria|Assunto|Mensagem|Arquivar|Notificar por email)$/i.test(e.textContent.trim()))
      .forEach((l) => lines.push(`  rótulo "${l.textContent.trim()}": ` + chain(l, 3)));
  }
  return lines.join('\n');
}

function toast(text, warn = false, sticky = false) {
  let el = document.getElementById('cn-toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'cn-toast';
    el.style.cssText = 'position:fixed;z-index:2147483647;left:50%;top:14px;transform:translateX(-50%);max-width:560px;padding:10px 16px;border-radius:10px;font:14px system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.18);';
    document.body.appendChild(el);
  }
  el.style.background = warn ? '#fff4e5' : '#e8f4ec';
  el.style.color = warn ? '#8a4b00' : '#1f5e3a';
  el.style.border = '1px solid ' + (warn ? '#f0c07a' : '#a9d5b8');
  el.textContent = '🥗 ' + text;
  clearTimeout(el._t);
  if (!sticky) el._t = setTimeout(() => el.remove(), 12000);
}
