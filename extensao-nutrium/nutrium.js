// Roda na Nutrium: abre "Enviar mensagem", escolhe o paciente em "Enviar para" e preenche Assunto e Mensagem.
// Não clica em enviar: a nutricionista confere e envia.
(async () => {
  if (!location.pathname.startsWith('/professionals')) return;
  const p = await chrome.runtime.sendMessage({ type: 'take' });
  if (!p) return;
  try { await fill(p); } catch (err) { toast(`Não consegui preencher sozinha (${err.message}). A mensagem está copiada: cole com Ctrl+V.`, true); }
})();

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

async function fill(p) {
  toast('Consultório Nutri: preparando a mensagem…');
  const open = await waitFor(() => byText('button, a', /^Enviar mensagem/i));
  if (!open) throw new Error('botão "Enviar mensagem" não encontrado');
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
  if (msg) { setValue(msg, p.text); msg.focus(); }
  toast(picked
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
