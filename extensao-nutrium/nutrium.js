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
    if (top) toast('Consultório Nutri: preparando a mensagem…');
    const open = await waitFor(findOpenButton, 30000);
    if (!open) {
      if (top) {
        await sleep(1500);
        const again = await chrome.runtime.sendMessage({ type: 'peek' });
        if (again && !again.claimed) toast('Não achei o botão “Enviar mensagem” nesta tela. A mensagem está copiada: abra o “Enviar mensagem” e cole com Ctrl+V.', true);
      }
      return;
    }
    if (!(await chrome.runtime.sendMessage({ type: 'claim', id: p.id }))) return;
    try { await fill(p, open); } catch (err) { toast(`Não consegui preencher sozinha (${err.message}). A mensagem está copiada: cole com Ctrl+V.`, true); }
    await chrome.runtime.sendMessage({ type: 'done' });
  } finally { running = false; }
}
start();
chrome.runtime.onMessage.addListener((msg) => { if (msg.type === 'go') start(); });

/** O botão "Enviar mensagem" da tela de Mensagens (o de fora do quadro). */
function findOpenButton() {
  const els = [...document.querySelectorAll('button, a, [role=button], span, div')]
    .filter((e) => visible(e) && /^enviar mensagem\b/i.test(e.textContent.trim()) && e.textContent.trim().length < 30);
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

async function fill(p, open) {
  press(open);
  // O quadro "Enviar mensagem": o pedaço da página que tem "Enviar para", "Assunto" e a caixa de mensagem.
  const modal = await waitFor(() => {
    const ta = [...document.querySelectorAll('textarea')].find(visible);
    for (let a = ta; a; a = a.parentElement) if (/Enviar para/.test(a.textContent) && /Assunto/.test(a.textContent)) return a;
    return null;
  });
  if (!modal) throw new Error('quadro "Enviar mensagem" não abriu');

  // 1. Paciente ("Enviar para"): abre a lista, digita o nome e escolhe a opção com esse nome.
  let picked = false;
  if (p.name) {
    const ctrl = fieldNear(modal, /^Enviar para$/i, 'input:not([type=hidden]), [role=combobox], select, [class*=select], [class*=multiselect]');
    if (ctrl) {
      press(ctrl);
      await sleep(250);
      const input = (document.activeElement && document.activeElement.tagName === 'INPUT' && modal.contains(document.activeElement))
        ? document.activeElement
        : (ctrl.tagName === 'INPUT' ? ctrl : ctrl.querySelector('input'));
      if (input) {
        input.focus();
        setValue(input, p.name);
        input.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
      }
      const want = norm(p.name).split(' ');
      const opt = await waitFor(() => [...document.querySelectorAll('[role=option], li, [class*=option], [class*=item]')]
        .filter((o) => visible(o) && o.children.length < 8)
        .find((o) => { const t = norm(o.textContent); return t.includes(want[0]) && t.includes(want[want.length - 1]); }), 6000);
      if (opt) { press(opt); picked = true; await sleep(300); }
    }
  }
  // 2. Assunto e 3. Mensagem.
  const subject = fieldNear(modal, /^Assunto$/i, 'input:not([type=hidden]):not([type=checkbox]):not([type=radio])');
  if (subject && p.subject) setValue(subject, p.subject);
  const msg = fieldNear(modal, /^Mensagem$/i, 'textarea') || modal.querySelector('textarea');
  if (msg && p.text) { setValue(msg, p.text); msg.focus(); }
  toast(!p.text ? (picked ? 'Paciente escolhido. Escreva ou cole a mensagem e clique em “Enviar mensagem”.' : `Escolha o paciente em “Enviar para”: ${p.name}.`) : picked
    ? 'Pronto: confira o paciente, o assunto e a mensagem e clique em “Enviar mensagem”.'
    : `Assunto e mensagem preenchidos. Escolha o paciente em “Enviar para”: ${p.name}.`, !picked);
}

function toast(text, warn = false) {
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
  el._t = setTimeout(() => el.remove(), 9000);
}
