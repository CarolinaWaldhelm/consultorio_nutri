// Configurações: endereço secreto iCal do Google Agenda.
import { html, useState, useEffect } from '../lib/preact.js';
import { supabase, run } from '../lib/db.js';
import { fmtDate } from '../lib/util.js';
import { loadAgenda, clearAgendaCache, consultationEvents, windowDays } from '../lib/agenda.js';
import { ErrorBox, Loading } from './common.js';
import { downloadBackup } from '../lib/backup.js';
import { DEFAULT_SUBJECTS, SUBJECT_LABELS, setSubjectsCache, hasNutriumExt } from '../lib/nutriumext.js';

export function SettingsPage() {
  const [url, setUrl] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [test, setTest] = useState(null);

  useEffect(() => {
    run(supabase.from('app_settings').select('*').eq('key', 'calendar_ics_url'))
      .then((rows) => setUrl(rows[0]?.value || ''))
      .catch((err) => { setError(err); setUrl(''); });
  }, []);

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setTest(null);
    try {
      const clean = url.trim();
      if (clean && !/^https:\/\/calendar\.google\.com\/calendar\/ical\//.test(clean)) {
        throw new Error('Esse não parece ser o "Endereço secreto no formato iCal". Ele começa com https://calendar.google.com/calendar/ical/ e termina com .ics');
      }
      await run(supabase.from('app_settings').upsert({ key: 'calendar_ics_url', value: clean }));
      clearAgendaCache();
      if (clean) {
        const events = await loadAgenda({ force: true });
        const { from, to } = windowDays(30);
        const next = consultationEvents(events || [], from, to);
        setTest({ total: events?.length || 0, next });
      }
    } catch (err) {
      setError(err);
    }
    setBusy(false);
  }

  if (url == null) return html`<${Loading} />`;

  return html`
    <div class="page-head"><h1>Configurações</h1></div>
    <${ReportIdentity} />
    <${NutriumSubjects} />
    <section class="card">
      <h2 class="card-title">📅 Google Agenda</h2>
      <p>Para as consultas aparecerem na tela inicial, cole aqui o <strong>endereço secreto</strong> da agenda onde a Nutrium marca as consultas.</p>
      <ol class="steps">
        <li>Abra o <strong>Google Agenda</strong> no computador (calendar.google.com).</li>
        <li>Clique na <strong>engrenagem ⚙️</strong> (canto superior direito) → <strong>Configurações</strong>.</li>
        <li>Na coluna da esquerda, em <strong>“Configurações das minhas agendas”</strong>, clique na sua agenda.</li>
        <li>Desça até <strong>“Integrar agenda”</strong> e copie o <strong>“Endereço secreto no formato iCal”</strong> (clique no ícone de copiar).</li>
        <li>Cole abaixo e clique em <strong>Salvar e testar</strong>.</li>
      </ol>
      <p class="muted small">Esse endereço permite ler a agenda: não compartilhe com ninguém. O sistema só lê, nunca altera nada na agenda.</p>
      <form onSubmit=${save}>
        <label class="field">
          <span class="field-label">Endereço secreto no formato iCal</span>
          <input value=${url} onInput=${(e) => setUrl(e.target.value)} placeholder="https://calendar.google.com/calendar/ical/…/private-…/basic.ics" />
        </label>
        <${ErrorBox} error=${error} />
        <div class="actions" style="justify-content:flex-start">
          <button class="btn btn-primary" disabled=${busy}>${busy ? 'Testando…' : 'Salvar e testar'}</button>
        </div>
      </form>
      ${test && html`
        <div class="alert">
          ✅ Agenda conectada: ${test.total} evento(s) lidos.
          ${test.next.length
            ? html` Próximas consultas encontradas (30 dias): <strong>${test.next.length}</strong>.
                <ul>${test.next.slice(0, 5).map((e) => html`<li>${fmtDate(e.start)} ${e.time || ''} — ${e.patientName}</li>`)}</ul>`
            : html` Nenhum evento “Consulta de nutrição – …” nos próximos 30 dias. Confira se é a agenda certa.`}
        </div>`}
    </section>
    <${StorageSection} />
    <${BackupSection} />`;
}

function BackupSection() {
  const [last, setLast] = useState(undefined);
  const [busy, setBusy] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    run(supabase.from('app_settings').select('*').eq('key', 'last_backup_at')).then((r) => setLast(r[0]?.value || null)).catch(() => setLast(null));
  }, []);

  async function go() {
    setError(null);
    setResult(null);
    try {
      const counts = await downloadBackup((t) => setBusy(t));
      setResult(counts);
      setLast(new Date().toISOString());
    } catch (err) {
      setError(err);
    }
    setBusy('');
  }

  return html`
    <section class="card">
      <h2 class="card-title">💾 Backup</h2>
      <p>O plano gratuito do Supabase não guarda cópias de segurança. Baixe um backup <strong>uma vez por semana</strong>
        e guarde o arquivo numa pasta do seu Google Drive (ou outro lugar seguro).</p>
      <p class="muted small">Último backup: ${last === undefined ? '…' : last ? fmtDate(last.slice(0, 10)) : 'nunca'}.
        O arquivo tem todos os dados (pacientes, consultas, medidas, cálculos, questionários e exames); os laudos anexados
        continuam no Supabase. O endereço secreto da agenda não vai para o arquivo.</p>
      <${ErrorBox} error=${error} />
      <div class="actions" style="justify-content:flex-start">
        <button class="btn btn-primary" disabled=${!!busy} onClick=${go}>${busy ? 'Preparando…' : '⬇️ Baixar backup agora'}</button>
        ${result && html`<span class="muted small">✓ Backup baixado: ${result.patients} paciente(s), ${result.consultations} consulta(s).</span>`}
      </div>
    </section>`;
}

const LIMIT_MB = 500; // banco de dados do plano gratuito do Supabase
const mb = (b) => (b / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 });

function StorageSection() {
  const [u, setU] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    supabase.rpc('db_usage').then(({ data, error: err }) => (err ? setError(err) : setU(data)));
  }, []);
  const pct = u ? Math.min(100, (u.db_bytes / (LIMIT_MB * 1024 * 1024)) * 100) : 0;
  return html`
    <section class="card">
      <h2 class="card-title">📦 Espaço usado</h2>
      <${ErrorBox} error=${error} />
      ${!u && !error && html`<p class="muted">Calculando…</p>`}
      ${u && html`
        <p><strong>${mb(u.db_bytes)} MB</strong> de ${LIMIT_MB} MB do plano gratuito (${pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%).</p>
        <div class="meter" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.round(pct)}><div style=${`width:${Math.max(pct, 1)}%`} class=${pct > 80 ? 'warn' : ''}></div></div>
        <p class="muted small">Os seus dados (${u.patients} paciente(s)) ocupam ${mb(u.data_bytes)} MB; o restante é a estrutura fixa do próprio banco.
          Texto ocupa pouquíssimo espaço: cada paciente acompanhado por um ano usa cerca de 0,2 a 0,5 MB.</p>`}
    </section>`;
}

// ---------------------------------------------------------------- Identidade do relatório em PDF
// Logo e dados do rodapé ficam no banco (app_settings), não no código (o repositório é público).
export const REPORT_KEYS = ['report_logo', 'report_name', 'report_title', 'report_crn', 'report_instagram', 'report_contact', 'signature_stamp'];

/** Reduz a imagem para no máximo 480 px (PNG, mantém o fundo transparente). */
function shrinkImage(file, max = 480) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('Não consegui abrir essa imagem. Use um arquivo PNG ou JPG.'));
    img.src = URL.createObjectURL(file);
  });
}

/**
 * Foto do carimbo + assinatura: tira o fundo do papel (fica transparente), corta as sobras e reduz (até 900 px de
 * largura). Guardada só no banco (app_settings), nunca no código do site.
 */
function cleanSignature(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 900 / img.width);
      const w = Math.round(img.width * k), h = Math.round(img.height * k);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      const d = ctx.getImageData(0, 0, w, h);
      const px = d.data;
      // Fundo = tom mais claro da foto; o que estiver perto dele vira transparente (com borda suave).
      let bg = 0;
      for (let i = 0; i < px.length; i += 4 * 7) bg = Math.max(bg, 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]);
      const hi = bg - 25, lo = bg - 75;
      let x0 = w, y0 = h, x1 = -1, y1 = -1;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const l = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
        const a = l >= hi ? 0 : l <= lo ? 255 : Math.round(255 * (hi - l) / (hi - lo));
        px[i + 3] = a;
        if (a > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
      ctx.putImageData(d, 0, 0);
      if (x1 < 0) return reject(new Error('Não encontrei a assinatura na imagem. Use uma foto com fundo claro.'));
      const pad = 6;
      const cx = Math.max(0, x0 - pad), cy = Math.max(0, y0 - pad), cw = Math.min(w, x1 + pad) - cx, ch = Math.min(h, y1 + pad) - cy;
      const out = document.createElement('canvas');
      out.width = cw; out.height = ch;
      out.getContext('2d').drawImage(c, cx, cy, cw, ch, 0, 0, cw, ch);
      resolve(out.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('Não consegui abrir essa imagem. Use um arquivo PNG ou JPG.'));
    img.src = URL.createObjectURL(file);
  });
}

function ReportIdentity() {
  const [v, setV] = useState(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    run(supabase.from('app_settings').select('*').in('key', REPORT_KEYS))
      .then((rows) => { const m = Object.fromEntries(rows.map((r) => [r.key, r.value])); setV({ report_title: 'Nutricionista', ...m }); })
      .catch((err) => { setError(err); setV({}); });
  }, []);
  if (!v) return null;
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  async function pickLogo(e) {
    const f = e.target.files?.[0];
    if (!f) return;
    try { setV({ ...v, report_logo: await shrinkImage(f) }); } catch (err) { setError(err); }
    e.target.value = '';
  }
  async function pickStamp(e) {
    const f = e.target.files?.[0];
    if (!f) return;
    try { setV({ ...v, signature_stamp: await cleanSignature(f) }); } catch (err) { setError(err); }
    e.target.value = '';
  }
  async function save() {
    setError(null);
    try {
      await run(supabase.from('app_settings').upsert(REPORT_KEYS.map((k) => ({ key: k, value: (v[k] || '').trim ? (v[k] || '').trim() : v[k] || '' }))));
      setSaved(true); setTimeout(() => setSaved(false), 3000);
    } catch (err) { setError(err); }
  }
  const footer = [v.report_name, v.report_title, v.report_crn && `CRN ${v.report_crn}`, v.report_instagram, v.report_contact].filter(Boolean).join(' · ');
  return html`
    <section class="card">
      <h2 class="card-title">🖨️ Relatório em PDF: sua identidade</h2>
      <p class="muted small" style="margin-top:0">A logo e estes dados aparecem no relatório que você gera na ficha do paciente (logo no topo, dados no rodapé de cada página).</p>
      <div class="identity-grid">
        <div class="identity-logo">
          ${v.report_logo ? html`<img src=${v.report_logo} alt="Sua logo" />` : html`<div class="muted small">Sem logo</div>`}
          <label class="btn btn-sm">📁 ${v.report_logo ? 'Trocar logo' : 'Enviar logo'}<input type="file" accept="image/png,image/jpeg,image/webp" onChange=${pickLogo} hidden /></label>
          ${v.report_logo && html`<button class="btn btn-sm btn-ghost" onClick=${() => setV({ ...v, report_logo: '' })}>Tirar logo</button>`}
        </div>
        <div>
          <label class="field"><span class="field-label">Nome</span><input value=${v.report_name || ''} onInput=${set('report_name')} placeholder="Seu nome como quer que apareça" /></label>
          <div class="grid-2">
            <label class="field"><span class="field-label">Profissão</span><input value=${v.report_title || ''} onInput=${set('report_title')} /></label>
            <label class="field"><span class="field-label">CRN (só o número)</span><input value=${v.report_crn || ''} onInput=${set('report_crn')} /></label>
            <label class="field"><span class="field-label">Instagram</span><input value=${v.report_instagram || ''} onInput=${set('report_instagram')} placeholder="@seuperfil" /></label>
            <label class="field"><span class="field-label">Outro contato (opcional)</span><input value=${v.report_contact || ''} onInput=${set('report_contact')} placeholder="WhatsApp, site…" /></label>
          </div>
          ${footer && html`<p class="muted small">Rodapé: <strong>${footer}</strong></p>`}
        </div>
      </div>
      <div class="identity-stamp">
        <div>
          <span class="field-label">Carimbo e assinatura (pedido de exames)</span>
          <p class="muted small" style="margin:2px 0 6px">Tire uma foto ou escaneie o carimbo com a sua assinatura sobre papel branco. O fundo é tirado sozinho. Fica guardado só no seu banco de dados (não vai para o código do site) e entra no fim da folha do pedido de exames.</p>
          <label class="btn btn-sm">📁 ${v.signature_stamp ? 'Trocar imagem' : 'Enviar imagem'}<input type="file" accept="image/png,image/jpeg,image/webp" onChange=${pickStamp} hidden /></label>
          ${v.signature_stamp && html`<button class="btn btn-sm btn-ghost" onClick=${() => setV({ ...v, signature_stamp: '' })}>Tirar</button>`}
        </div>
        ${v.signature_stamp ? html`<img class="identity-stamp-img" src=${v.signature_stamp} alt="Seu carimbo e assinatura" />` : html`<div class="muted small">Sem carimbo</div>`}
      </div>
      <${ErrorBox} error=${error} />
      <div class="actions" style="justify-content:flex-start">
        <button class="btn btn-primary" onClick=${save}>💾 Salvar</button>
        ${saved && html`<span class="muted small">✓ Salvo</span>`}
      </div>
    </section>`;
}

// ---------------------------------------------------------------- Assuntos das mensagens na Nutrium (extensão)
function NutriumSubjects() {
  const [v, setV] = useState(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    run(supabase.from('app_settings').select('*').eq('key', 'nutrium_subjects'))
      .then((rows) => setV({ ...DEFAULT_SUBJECTS, ...(rows[0]?.value || {}) }))
      .catch(() => setV({ ...DEFAULT_SUBJECTS }));
  }, []);
  if (!v) return null;
  async function save() {
    setError(null);
    try {
      const clean = Object.fromEntries(Object.keys(DEFAULT_SUBJECTS).map((k) => [k, (v[k] || '').trim()]));
      await run(supabase.from('app_settings').upsert({ key: 'nutrium_subjects', value: clean }));
      setSubjectsCache(clean);
      setSaved(true); setTimeout(() => setSaved(false), 3000);
    } catch (err) { setError(err); }
  }
  const ext = hasNutriumExt();
  return html`
    <section class="card">
      <h2 class="card-title">📨 Envio pela Nutrium (extensão do Chrome)</h2>
      <p class="small" style="margin-top:0">${ext
        ? html`<span class="brand-ok">✓ Extensão instalada.</span> Ao copiar uma mensagem para a Nutrium, ela abre o “Enviar mensagem”, escolhe o paciente e preenche o assunto e a mensagem; você confere e clica em enviar.`
        : html`<span class="muted">Extensão não instalada neste navegador: o botão continua só copiando a mensagem.</span> <a href="https://github.com/CarolinaWaldhelm/consultorio_nutri/tree/main/extensao-nutrium" target="_blank" rel="noopener">Como instalar</a>`}</p>
      <h3 class="calc-step">Assunto de cada tipo de mensagem</h3>
      <div class="grid-2">
        ${Object.keys(DEFAULT_SUBJECTS).map((k) => html`
          <label class="field"><span class="field-label">${SUBJECT_LABELS[k]}</span>
            <input value=${v[k] || ''} onInput=${(e) => setV({ ...v, [k]: e.target.value })} placeholder=${DEFAULT_SUBJECTS[k]} /></label>`)}
      </div>
      <${ErrorBox} error=${error} />
      <div class="actions" style="justify-content:flex-start">
        <button class="btn btn-primary" onClick=${save}>💾 Salvar</button>
        ${saved && html`<span class="muted small">✓ Salvo</span>`}
      </div>
    </section>`;
}
