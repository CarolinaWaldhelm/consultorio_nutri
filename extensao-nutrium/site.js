// Roda no site do Consultório Nutri: avisa que a extensão está instalada e repassa os pedidos para a extensão.
document.documentElement.dataset.cnNutriumExt = '1';
document.documentElement.dataset.cnNutriumLearn = '1';
document.documentElement.dataset.cnNutriumOpen = '1'; // sabe abrir um endereço da Nutrium na aba da Nutrium // sabe guardar o número do perfil de cada paciente na Nutrium
const reply = (data) => window.postMessage({ source: 'consultorio-nutri-ext', ...data }, location.origin);
window.addEventListener('message', async (e) => {
  if (e.source !== window || !e.data || e.data.source !== 'consultorio-nutri') return;
  const d = e.data;
  if (d.type === 'nutrium-send') {
    chrome.runtime.sendMessage({ type: 'send', payload: { name: d.name, subject: d.subject, text: d.text } });
  } else if (d.type === 'nutrium-find') {
    // O site pergunta: você já sabe o número do perfil deste paciente na Nutrium?
    const r = await chrome.runtime.sendMessage({ type: 'find', name: d.name });
    reply({ type: 'nutrium-found', req: d.req, id: (r && r.id) || null });
  } else if (d.type === 'nutrium-open') {
    if (/^https:\/\/app\.nutrium\.com\/patients\/\d+\/information$/.test(String(d.url || ''))) chrome.runtime.sendMessage({ type: 'open', url: d.url });
  } else if (d.type === 'nutrium-pair') {
    // Ainda não sabe: abre a Nutrium; quando ela entrar no perfil desse paciente, a extensão avisa o número.
    chrome.runtime.sendMessage({ type: 'pair', name: d.name, pid: d.pid });
  }
});
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'nutrium-id') reply({ type: 'nutrium-id', pid: msg.pid, id: msg.id });
});
