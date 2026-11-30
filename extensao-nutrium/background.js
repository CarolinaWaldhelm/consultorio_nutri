// Guarda o pedido (paciente, assunto, mensagem) e abre a aba de conversas da Nutrium; a página da Nutrium busca o
// pedido ao carregar. Nada é enviado sozinho: quem clica em "Enviar mensagem" é a nutricionista.
const NUTRIUM = 'https://app.nutrium.com/professionals/conversations';
const MAX_AGE = 2 * 60 * 1000; // pedidos com mais de 2 minutos são descartados

async function openNutrium() {
  const tabs = await chrome.tabs.query({ url: 'https://app.nutrium.com/*' });
  if (tabs.length) {
    const t = tabs[0];
    await chrome.tabs.update(t.id, { active: true, url: NUTRIUM });
    await chrome.windows.update(t.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url: NUTRIUM });
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg.type === 'send') {
    chrome.storage.session.set({ pending: { ...msg.payload, at: Date.now() } }).then(openNutrium);
    return false;
  }
  if (msg.type === 'take') {
    chrome.storage.session.get('pending').then(({ pending }) => {
      chrome.storage.session.remove('pending');
      reply(pending && Date.now() - pending.at < MAX_AGE ? pending : null);
    });
    return true; // resposta assíncrona
  }
  return false;
});
