// Roda no site do Consultório Nutri: avisa que a extensão está instalada e repassa os pedidos de envio.
document.documentElement.dataset.cnNutriumExt = '1';
window.addEventListener('message', (e) => {
  if (e.source !== window || !e.data || e.data.source !== 'consultorio-nutri' || e.data.type !== 'nutrium-send') return;
  const { name, subject, text } = e.data;
  chrome.runtime.sendMessage({ type: 'send', payload: { name, subject, text } });
});
