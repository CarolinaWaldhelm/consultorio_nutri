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
  const $ = window.jQuery;
  if (!$) return { err: 'página sem jQuery' };
  const el = document.querySelector('select[name="conversation[recipient_id]"], input[name="conversation[recipient_id]"], .conversation_recipient_id select');
  if (!el || !$(el).data('select2')) return { err: 'Select2 não encontrado no campo' };
  const $el = $(el);
  $el.select2('open');
  await sleep(300);
  const drop = () => $('.select2-drop-active').length ? $('.select2-drop-active') : $('.select2-drop:visible');
  const searchFor = async (q) => {
    const search = drop().find('.select2-input');
    search.val(q).trigger('input').trigger('keyup');
    for (let i = 0; i < 40; i++) { // até ~8 s esperando o servidor
      await sleep(200);
      const li = drop().find('.select2-result-selectable').filter((_, x) => match(x.textContent));
      if (li.length) {
        // Prefere o nome exato (ex.: "Anne" e não "Annelise").
        const exact = li.filter((_, x) => norm(x.textContent) === norm(name));
        return (exact.length ? exact : li).first();
      }
      if (drop().find('.select2-no-results').length && i > 10) break;
    }
    return null;
  };
  let li = await searchFor(name);
  if (!li && want.length > 2) li = await searchFor(`${want[0]} ${want[want.length - 1]}`);
  if (!li) li = await searchFor(want[0]);
  const count = drop().find('.select2-result').length;
  if (!li) { $el.select2('close'); return { ok: false, err: `nenhum resultado com o nome (resultados na lista: ${count})` }; }
  const target = li.find('.select2-result-label').length ? li.find('.select2-result-label') : li;
  target.trigger('mousemove').trigger('mouseup');
  await sleep(500);
  if (!$el.val()) { li.addClass('select2-highlighted'); drop().find('.select2-input').trigger($.Event('keydown', { which: 13, keyCode: 13 })); await sleep(400); }
  const shown = $el.closest('.form-group').find('.select2-chosen').text() || $(el).parent().find('.select2-chosen').text();
  return { ok: !!$el.val() && match(shown || li.text()), how: $el.val() ? 'ok' : 'sem valor' };
}
