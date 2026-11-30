// Guarda o pedido (paciente, assunto, mensagem) e abre a aba de conversas da Nutrium; a página da Nutrium preenche o
// "Enviar mensagem". Nada é enviado sozinho: quem clica em enviar é a nutricionista.
const NUTRIUM = 'https://app.nutrium.com/professionals/conversations';
const MAX_AGE = 2 * 60 * 1000; // pedidos com mais de 2 minutos são descartados

async function openNutrium() {
  const tabs = await chrome.tabs.query({ url: 'https://app.nutrium.com/*' });
  let tab;
  if (tabs.length) {
    tab = tabs[0];
    await chrome.tabs.update(tab.id, { active: true, url: NUTRIUM });
    await chrome.windows.update(tab.windowId, { focused: true });
  } else {
    tab = await chrome.tabs.create({ url: NUTRIUM });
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

/** Roda na página da Nutrium: abre o Select2 do "Enviar para", busca o nome e escolhe o resultado. Só devolve sim/não. */
async function select2Pick(name) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const want = norm(name).split(' ').filter(Boolean);
  const match = (t) => { const x = norm(t); return x.includes(want[0]) && x.includes(want[want.length - 1]); };
  const shown = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  // Pode haver mais de um campo "recipient_id" na página: fica com o que tem o Select2 visível.
  const all = [...document.querySelectorAll('select[name="conversation[recipient_id]"], input[name="conversation[recipient_id]"]')];
  const boxOf = (el) => { const g = el.closest('.form-group') || el.parentElement; return g && g.querySelector('.select2-container'); };
  const el = all.find((e) => shown(boxOf(e))) || all.find((e) => boxOf(e)) || all[0];
  const notes = [`campos: ${all.length}`];
  if (!el) return { err: 'sem campo do destinatário' };
  const box = boxOf(el);
  // Pode haver mais de um jQuery na página: usa o que guarda o Select2 deste campo.
  const jqs = [...new Set([window.jQuery, window.$].filter((j) => j && j.fn))];
  const $ = jqs.find((j) => j(el).data('select2'));
  notes.push(`jQuery: ${jqs.length}${$ ? ' (com o Select2)' : ''}`);
  const done = (ok, extra) => ({ ok, err: ok ? '' : [extra, ...notes].filter(Boolean).join(' · ') });
  const chosenText = () => (box && box.querySelector('.select2-chosen') || {}).textContent || '';
  const isOk = () => !!el.value && match(chosenText() || '');
  const fire = (t, type, Cls = MouseEvent, o = {}) => t.dispatchEvent(new Cls(type, { bubbles: true, cancelable: true, view: window, button: 0, ...o }));
  // A lista aberta continua com a classe "select2-display-none": vale o que aparece na tela.
  const drop = () => [...document.querySelectorAll('.select2-drop-active')].find(shown) || [...document.querySelectorAll('.select2-drop')].find(shown);

  // Abre a lista.
  if ($) $(el).select2('open');
  else if (box) { const c = box.querySelector('a.select2-choice') || box; fire(c, 'mousedown'); fire(c, 'mouseup'); fire(c, 'click'); }
  await sleep(400);
  if (!drop()) return done(false, 'a lista não abriu');

  const searchFor = async (q) => {
    const d = drop(); if (!d) return null;
    const search = d.querySelector('.select2-input');
    if (!search) return null;
    search.focus();
    search.value = q;
    if ($) $(search).trigger('input').trigger('keyup');
    else { fire(search, 'input', Event); fire(search, 'keydown', KeyboardEvent, { key: 'a', keyCode: 65, which: 65 }); fire(search, 'keyup', KeyboardEvent, { key: 'a', keyCode: 65, which: 65 }); }
    for (let i = 0; i < 40; i++) { // até ~8 s esperando o servidor
      await sleep(200);
      const dd = drop(); if (!dd) return null;
      const li = [...dd.querySelectorAll('.select2-result-selectable')].filter((x) => match(x.textContent));
      if (li.length) return li.find((x) => norm(x.textContent) === norm(name)) || li[0];
      if (dd.querySelector('.select2-no-results') && i > 10) break;
    }
    return null;
  };
  let li = await searchFor(name);
  if (!li && want.length > 2) li = await searchFor(`${want[0]} ${want[want.length - 1]}`);
  if (!li) li = await searchFor(want[0]);
  if (!li) {
    const n = drop() ? drop().querySelectorAll('.select2-result').length : 0;
    if ($) $(el).select2('close');
    return done(false, `nenhum resultado com o nome (itens na lista: ${n})`);
  }
  const target = li.querySelector('.select2-result-label') || li;
  fire(target, 'mouseover'); fire(target, 'mousemove'); fire(target, 'mousedown'); fire(target, 'mouseup');
  await sleep(500);
  if (!isOk()) {
    li.classList.add('select2-highlighted');
    const s = drop() && drop().querySelector('.select2-input');
    if (s) fire(s, 'keydown', KeyboardEvent, { key: 'Enter', keyCode: 13, which: 13 });
    await sleep(400);
  }
  return done(isOk(), isOk() ? '' : `resultado achado, mas não ficou escolhido (valor: ${el.value ? 'sim' : 'não'})`);
}
