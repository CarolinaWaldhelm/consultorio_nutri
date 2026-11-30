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
  return false;
});
