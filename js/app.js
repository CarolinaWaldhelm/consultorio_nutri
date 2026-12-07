import { html, render, useState, useEffect } from './lib/preact.js';
import { supabase } from './lib/db.js';
import { Loading } from './views/common.js';
import { Login } from './views/login.js';
import { Home } from './views/home.js';
import { PatientPage } from './views/patient.js';
import { ImportPage } from './views/import.js';
import { SettingsPage } from './views/settings.js';
import { QuestionnairesPage } from './views/questionnaires.js';
import { AppointmentsPage } from './views/appointments.js';
import { RecommendationsPage } from './views/recommendations.js';

function parseRoute(hash) {
  const parts = hash.replace(/^#\/?/, '').split('/');
  if (parts[0] === 'paciente' && parts[1]) return { name: 'patient', id: parts[1] };
  if (parts[0] === 'importar') return { name: 'import' };
  if (parts[0] === 'config') return { name: 'config' };
  if (parts[0] === 'questionarios') return { name: 'questionnaires' };
  if (parts[0] === 'recomendacoes') return { name: 'recommendations' };
  if (parts[0] === 'condutas') return { name: 'conducts' };
  if (parts[0] === 'combinados') return { name: 'combos' };
  if (parts[0] === 'textos') return { name: 'texts' };
  if (parts[0] === 'lembretes') return { name: 'appointments', tab: parts[1] || null };
  return { name: 'home' };
}

const ICON_KEY = 'cn-tab-icon';
function setTabIcon(href) {
  let link = document.querySelector('link[rel="icon"]');
  if (!link) { link = document.createElement('link'); link.rel = 'icon'; document.head.appendChild(link); }
  link.href = href;
}
try { const saved = localStorage.getItem(ICON_KEY); if (saved) setTabIcon(saved); } catch (_) { /* sem armazenamento: fica o ícone padrão */ }
/** Miniatura (64 px, fundo transparente) da logo salva em Configurações → ícone da aba. */
async function loadLogoIcon() {
  try {
    const { data } = await supabase.from('app_settings').select('value').eq('key', 'report_logo');
    const logo = data?.[0]?.value;
    if (!logo) return;
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = logo; });
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    const k = Math.min(64 / img.width, 64 / img.height);
    const w = img.width * k, h = img.height * k;
    c.getContext('2d').drawImage(img, (64 - w) / 2, (64 - h) / 2, w, h);
    const icon = c.toDataURL('image/png');
    setTabIcon(icon);
    try { localStorage.setItem(ICON_KEY, icon); } catch (_) { /* sem armazenamento */ }
  } catch (_) { /* fica o ícone padrão */ }
}

function App() {
  const [session, setSession] = useState(undefined);
  const [route, setRoute] = useState(parseRoute(location.hash));

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    const onHash = () => { setRoute(parseRoute(location.hash)); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', onHash);
    return () => { data.subscription.unsubscribe(); window.removeEventListener('hashchange', onHash); };
  }, []);

  // Ícone da aba: a logo (Configurações), em miniatura. Depois do login lê do banco; a miniatura fica guardada neste
  // navegador para já aparecer na próxima vez (inclusive na tela de login).
  useEffect(() => { if (session) loadLogoIcon(); }, [session]);

  if (session === undefined) return html`<${Loading} />`;
  if (!session) return html`<${Login} />`;

  let page;
  if (route.name === 'patient') page = html`<${PatientPage} key=${route.id} id=${route.id} />`;
  else if (route.name === 'import') page = html`<${ImportPage} />`;
  else if (route.name === 'config') page = html`<${SettingsPage} />`;
  else if (route.name === 'questionnaires') page = html`<${QuestionnairesPage} />`;
  else if (route.name === 'recommendations') page = html`<${RecommendationsPage} key="rec" kind="recomendacao" />`;
  else if (route.name === 'conducts') page = html`<${RecommendationsPage} key="cond" kind="conduta" />`;
  else if (route.name === 'combos') page = html`<${RecommendationsPage} key="comb" kind="combinado" />`;
  else if (route.name === 'texts') page = html`<${RecommendationsPage} key="txt" kind="texto" />`;
  else if (route.name === 'appointments') page = html`<${AppointmentsPage} key=${route.tab || ''} initialTab=${route.tab || 'enviar'} />`;
  else page = html`<${Home} />`;

  return html`
    <div class="topbar">
      <a class="brand" href="#/">Consultório Nutri</a>
      <nav>
        <a href="#/lembretes" class=${route.name === 'appointments' ? 'active' : ''}>Lembretes de consulta</a>
        <a href="#/questionarios" class=${route.name === 'questionnaires' ? 'active' : ''}>Questionários</a>
        <a href="#/recomendacoes" class=${route.name === 'recommendations' ? 'active' : ''}>Recomendações</a>
        <a href="#/combinados" class=${route.name === 'combos' ? 'active' : ''}>Combinados</a>
        <a href="#/condutas" class=${route.name === 'conducts' ? 'active' : ''}>Condutas</a>
        <a href="#/textos" class=${route.name === 'texts' ? 'active' : ''}>Textos prontos</a>
        <a href="#/importar" class=${route.name === 'import' ? 'active' : ''}>Importar Nutrium</a>
        <a href="#/config" class=${route.name === 'config' ? 'active' : ''}>⚙️ Configurações</a>
      </nav>
      <button class="btn btn-ghost btn-sm" onClick=${() => supabase.auth.signOut()}>Sair</button>
    </div>
    <main class="container wide">${page}</main>`;
}

render(html`<${App} />`, document.getElementById('app'));
