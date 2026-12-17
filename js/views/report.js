// Relatório de evolução para o paciente: monta uma página com os gráficos e abre a janela de impressão
// ("Salvar como PDF"). A página é desenhada fora da tela para os gráficos terem tamanho certo.
import { html, render, useState, useEffect, useLayoutEffect, useRef, useMemo } from '../lib/preact.js';
import { supabase, run } from '../lib/db.js';
import { fmtDate, todayISO, latestOf, classifyBMI, ageFrom } from '../lib/util.js';
import { METRICS } from '../lib/metrics.js';
import { bmi } from '../lib/energy.js';
import { dateOf } from '../lib/questionnaires.js';
import { Modal, AutoText } from './common.js';
import { MARKER, markerOf, labGroup, labOrder, referenceFor, referenceStatus, ageAt } from '../lib/labs.js';
import { MetricChart, WIDE as WIDE_CHART } from './charts.js';
import { lineType, inline, imageStyle } from '../lib/richtext.js';
import { loadTextImages, imageIds, imageCuts } from '../lib/textimages.js';
import { seriesOf, fmtNum, composition, fatDeltaText, compositionRefs, refText } from './body.js';
import { rangeStatus } from '../lib/bodyref.js';
import { ChoiceGrid, choiceQuestions } from './qgrid.js';

function bodySeries(measurements) {
  return METRICS.filter((m) => m.key !== 'altura').map((m) => ({ m, points: seriesOf(measurements, m.key) })).filter((s) => s.points.length >= 2);
}
function questionSeries(responses, questionnaires) {
  const out = [];
  for (const q of questionnaires) {
    for (const qq of q.questions.filter((x) => x.type === 'scale')) {
      const points = responses.filter((r) => r.questionnaire_id === q.id && typeof r.answers?.[qq.id] === 'number')
        .map((r) => ({ date: dateOf(r.submitted_at), value: r.answers[qq.id] })).sort((a, b) => a.date.localeCompare(b.date));
      if (points.length >= 2) out.push({ key: q.id + qq.id, label: qq.label, points });
    }
  }
  return out;
}

// Cores da identidade visual (tirada da logo): verde-oliva, terracota, azul-lavanda, mostarda, creme.
const C = { green: '#55654f', olive: '#8a8b4c', terra: '#c4622f', blue: '#6a7596', red: '#c0473a', mustard: '#c99a3a' };

/** Últimos dois resultados de cada exame, agrupados como na ficha. */
function labTable(results, sex, birthDate) {
  const by = new Map();
  for (const r of [...results].sort((a, b) => b.date.localeCompare(a.date))) {
    const k = markerOf(r);
    if (!by.has(k)) by.set(k, { marker: k, label: k === r.marker ? r.label : MARKER[k]?.label || r.label, unit: r.unit, vals: [] });
    if (by.get(k).vals.length < 2) by.get(k).vals.push(r);
  }
  const ageNow = ageAt(birthDate, todayISO());
  return [...by.values()].sort((a, b) => labOrder(a.marker) - labOrder(b.marker) || a.label.localeCompare(b.label))
    .map((x) => ({ ...x, group: labGroup(x.marker), ref: referenceFor(x.marker, sex, ageNow),
      status: (r) => referenceStatus(x.marker, r.value, r.unit, sex, ageAt(birthDate, r.date)) }));
}

function firstDate(data) {
  const today = todayISO();
  const ds = [...(data.consultations || []).map((c) => c.date), ...(data.appointments || []).map((a) => a.date), ...(data.measurements || []).map((m) => m.date)]
    .filter((d) => d && d <= today).sort();
  return ds[0] || null;
}

const sign = (n, digits = 1) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmtNum(Math.abs(n), digits)}`;

function Report({ data, parts, message, brand, images = new Map(), edits = {}, photos = null }) {
  const { patient, measurements } = data;
  const age = ageFrom(patient.birth_date);
  const w = latestOf(measurements, 'peso');
  const h = latestOf(measurements, 'altura');
  const b = w && h ? bmi(Number(w.value), Number(h.value)) : null;
  const body = bodySeries(measurements);
  const qs = questionSeries(data.responses || [], data.questionnaires || []);
  const labs = labTable(data.labResults || [], patient.sex, patient.birth_date);
  const since = firstDate(data);
  // Resumo em números (a pedido, só o principal): peso, IMC e, se houver, gordura e massa muscular com a variação.
  const peso = seriesOf(measurements, 'peso');
  // Composição: % de gordura e kg de gordura (um calcula o outro com o peso do mesmo dia) e massa muscular
  // (a esquelética da bioimpedância; sem ela, a massa magra).
  const { fat, mm, mmLabel, mmUnit } = composition(measurements);
  const f0 = fat[0], f1 = fat[fat.length - 1];
  // Um quadrinho por medida: valor atual em destaque e, logo abaixo, a variação desde a 1ª medida (etiqueta pequena).
  const short = (d) => fmtDate(d).replace(/\/(\d{2})(\d{2})$/, '/$2'); // 10/06/2026 → 10/06/26
  const since0 = (d) => `<s>desde ${short(d)}`; // <s> separa o número (negrito) do "desde" (discreto)
  // Variação da gordura em kg e no percentual (escrito "+1,1%", a pedido; sem "p.p.").
  const fatDelta = fatDeltaText(fat);
  // Faixa ideal pela idade e sexo (mesmas referências da ficha), com bolinha verde (dentro) ou âmbar (fora).
  const ref = compositionRefs(measurements, age, patient.sex);
  const R = (v, r, digits, unit = '', pre = '') => (r ? { st: rangeStatus(v, r), text: `${pre}ideal: ${refText(r, digits, unit)}` } : null);
  const tiles = [
    w && { label: 'Peso', value: `${fmtNum(w.value)} kg`,
      delta: peso.length >= 2 ? `${sign(peso[peso.length - 1].value - peso[0].value)} kg ${since0(peso[0].date)}` : null, sub: peso.length >= 2 ? null : short(w.date), ref: R(Number(w.value), ref.wR, 0, ' kg') },
    b && { label: 'IMC', value: fmtNum(b, 1), sub: classifyBMI(b, age), ref: R(b, ref.bR, 1) },
    f1 && { label: 'Gordura', value: f1.pct != null ? `${fmtNum(f1.pct, 1)} %` : `${fmtNum(f1.kg, 1)} kg`,
      extra: f1.pct != null && f1.kg != null ? `${fmtNum(f1.kg, 1)} kg` : null,
      delta: fatDelta ? `${fatDelta} ${since0(f0.date)}` : null, sub: fatDelta ? null : short(f1.date), ref: f1.pct != null ? R(f1.pct, ref.fR, 1, '%') : null },
    mm.length && { label: mmLabel, value: `${fmtNum(mm[mm.length - 1].value, 1)} ${mmUnit}`,
      delta: mm.length >= 2 ? `${sign(mm[mm.length - 1].value - mm[0].value)}${mmUnit === '%' ? '%' : ' kg'} ${since0(mm[0].date)}` : null, sub: mm.length >= 2 ? null : short(mm[mm.length - 1].date),
      ref: ref.mR ? R(ref.mPct, ref.mR, 1, '% do peso', mmUnit === 'kg' ? `${fmtNum(ref.mPct, 1)}% do peso · ` : '') : null },
  ].filter(Boolean);
  const footer = [brand.report_name, brand.report_title, brand.report_crn && `CRN ${brand.report_crn}`, brand.report_instagram, brand.report_contact].filter(Boolean);
  const dots = html`<div class="rpt-dots" aria-hidden="true">${[C.terra, C.olive, C.blue, C.mustard, C.red, C.green].map((c) => html`<i style=${'background:' + c}></i>`)}</div>`;
  const sig = footer.length > 0 ? html`
    <div class="rpt-sign">
      ${dots}
      <div class="rpt-sign-name">${brand.report_name || ''}</div>
      <div class="rpt-sign-meta">${footer.slice(brand.report_name ? 1 : 0).join(' · ')}</div>
    </div>` : null;

  // O relatório é montado em blocos; o próprio site distribui os blocos nas folhas A4 (em vez de deixar o
  // navegador quebrar as páginas). Assim ele sabe qual é a última folha: nas outras vai a linha simples do
  // rodapé, e na última só a assinatura com os pontinhos.
  const blocks = [];
  const add = (key, el, opts = {}) => blocks.push({ key, el, ...opts });
  const h2 = (color, text) => html`<h2 class="rpt-h2"><i style=${'background:' + color}></i>${text}</h2>`;
  // Linha do texto: imagem (tamanho já conhecido, para medir a folha antes de carregar) ou texto formatado.
  // piece = pedaço da imagem nesta folha ({ f0, f1 } de 0 a 1, do topo ao pé) e redução (s), quando ela foi
  // dividida entre duas folhas ou reduzida um pouco para caber (ver paginate).
  const lineEl = (ln, piece) => {
    if (ln.type === 'img') {
      const im = images.get(ln.id);
      if (!im) return html`<div class="rl muted">(imagem)</div>`;
      const st = imageStyle(im, ln.size, ln.align, 65, piece?.s || 1);
      if (!piece || (piece.f0 === 0 && piece.f1 === 1)) return html`<div class="rl rl-img"><img data-img src=${im.data} alt="" style=${st} /></div>`;
      const span = piece.f1 - piece.f0, ratio = im.width && im.height ? im.width / im.height : 4 / 3;
      const round = `border-radius:${piece.f0 > 0 ? 0 : 6}px ${piece.f0 > 0 ? 0 : 6}px ${piece.f1 < 1 ? 0 : 6}px ${piece.f1 < 1 ? 0 : 6}px`;
      return html`<div class=${'rl rl-img' + (piece.f0 > 0 ? ' piece-top' : '') + (piece.f1 < 1 ? ' piece-bottom' : '')}>
        <div class="rl-crop" style=${st.replace(/aspect-ratio:[^;]+/, 'aspect-ratio:' + (ratio / span).toFixed(5)) + ';' + round}>
          <img src=${im.data} alt="" style=${`top:${(-piece.f0 / span * 100).toFixed(4)}%;height:${(100 / span).toFixed(4)}%`} />
        </div></div>`;
    }
    return html`<div class=${'rl rl-' + ln.type}>${inline(ln.text)}</div>`;
  };
  const imgOf = (ln) => (ln.type === 'img' ? images.get(ln.id) || null : null);
  // Gráficos de 2 em 2 por linha; um gráfico com muitos registros (largo) fica sozinho na linha dele.
  const chartRows = (list, color, keyPrefix) => {
    const chart = (x) => html`<${MetricChart} key=${x.key} label=${x.label} unit=${x.unit || ''} points=${x.points} color=${color} />`;
    const wide = list.filter((x) => x.points.length > WIDE_CHART), small = list.filter((x) => x.points.length <= WIDE_CHART);
    wide.forEach((x, i) => add(keyPrefix + 'w' + i, html`<div class="report-charts">${chart(x)}</div>`));
    for (let i = 0; i < small.length; i += 2) add(keyPrefix + i, html`<div class="report-charts">${small.slice(i, i + 2).map(chart)}</div>`);
  };
  add('head', html`
    <header class="rpt-head">
      ${brand.report_logo && html`<img class="rpt-logo" src=${brand.report_logo} alt="" />`}
      <div class="rpt-head-text">
        <div class="rpt-kicker">Relatório de acompanhamento nutricional</div>
        <h1 class="rpt-name">${patient.name}</h1>
        <div class="rpt-meta">${age != null ? `${age} anos · ` : ''}${since ? `Acompanhamento desde ${fmtDate(since)} · ` : ''}Emitido em ${fmtDate(todayISO())}</div>
      </div>
    </header>
    ${dots}`);
  if (message) add('msg', html`<div class="rpt-message">${message}</div>`);
  // Ordem das seções (pedido da nutricionista): composição corporal, combinados, questionários, recomendações e exames por último.
  if (parts.body) {
    add('h-body', h2(C.terra, 'Composição corporal'), { keepNext: true });
    if (tiles.length) add('tiles', html`<div class="rpt-tiles">${tiles.map((t) => html`
      <div class="rpt-tile">
        <div class="rpt-tile-label">${t.label}</div>
        <div class="rpt-tile-value">${t.value}${t.extra && html`<span class="rpt-tile-extra"> · ${t.extra}</span>`}</div>
        ${t.delta && html`<div class="rpt-tile-delta"><b>${t.delta.split('<s>')[0].trim()}</b> <span>${t.delta.split('<s>')[1] || ''}</span></div>`}
        ${t.sub && html`<div class="rpt-tile-sub">${t.sub}</div>`}
        ${t.ref && html`<div class=${'rpt-tile-ref ref-' + t.ref.st}><i></i>${t.ref.text}</div>`}
      </div>`)}</div>
      ${tiles.some((t) => t.ref) && html`<div class="rpt-ref-note"><i class="ok"></i> dentro da faixa ideal <i class="out"></i> fora da faixa · faixas para a idade${patient.sex ? ' e o sexo' : ''}: IMC e peso ${age >= 60 ? 'Lipschitz (60 anos ou mais)' : 'OMS'}; gordura Gallagher et al. (2000); massa muscular esquelética Janssen et al. (2002).</div>`}`);
    if (body.length) chartRows(body.map(({ m, points }) => ({ key: m.key, label: m.label, unit: m.unit, points })), C.green, 'bc');
    else add('b-none', html`<p class="rpt-muted">Ainda não há medidas suficientes para os gráficos.</p>`);
  }
  // Evolução em fotos, logo depois da composição corporal: um ou dois comparativos (primeiro "de agora", depois "desde o início", a pedido dela),
  // cada um com uma linha por posição.
  const phCmp = (photos || []).filter((c) => c.rows.length);
  if (phCmp.length) {
    add('h-ph', h2(C.terra, 'Evolução em fotos'), { keepNext: true });
    phCmp.forEach((c, n) => {
      if (phCmp.length > 1) add('ph-t' + n, html`<div class="rpt-ph-title">${c.title}</div>`, { keepNext: true });
      add('ph-head' + n, html`<div class="rpt-ph-grid rpt-ph-dates"><div>${fmtDate(c.a)}</div><div>${fmtDate(c.b)}</div></div>`, { keepNext: true });
      c.rows.forEach((r, i) => add('ph-' + n + '-' + i, html`
        <div class="rpt-ph-pose">${r.label}</div>
        <div class="rpt-ph-grid">
          ${[r.left, r.right].map((list) => html`<div class="rpt-ph-cell">${list.length ? list.map((src) => html`<img src=${src} alt="" />`) : html`<span class="rpt-muted">sem foto</span>`}</div>`)}
        </div>`));
    });
  }
  const { lastCombo, text: baseCombo } = comboOf(data);
  // Ajustes feitos só para este PDF (janela do relatório): trocam o texto sem mudar os textos prontos.
  const comboText = edits.combo ?? baseCombo;
  if (parts.combinados && comboText) {
    add('h-combo', h2(C.olive, 'Combinados'), { keepNext: true });
    // Um bloco por linha: o que não couber continua na folha seguinte (em vez de pular o texto inteiro).
    // O quadro bege fecha no pé da folha e reabre no topo da próxima.
    const lines = textLines(comboText);
    lines.forEach((ln, k) => {
      const first = k === 0, lastLn = k === lines.length - 1;
      add('combo-' + k, null, {
        keepNext: ln.keep && !lastLn, cutPad: first && lastLn ? 0 : CUT, cont: !first && !ln.gap, img: imgOf(ln),
        render: (pageTop, pageEnd, piece) => html`<div style=${ln.gaps > 1 && !pageTop ? `padding-top:${(ln.gaps * 1.55).toFixed(2)}em` : ''} class=${'rpt-combo' + (first ? ' first' : ' cont') + (lastLn ? ' last' : '') + (ln.gap ? ' gap' : '')
          + (!first && pageTop ? ' cut-top' : '') + (!lastLn && pageEnd ? ' cut-bottom' : '')}>${first && lastCombo && html`<div class="rpt-combo-date">Consulta de ${fmtDate(lastCombo.date)}</div>`}${lineEl(ln, piece)}</div>`,
      });
    });
  }
  if (parts.questions && (data.responses || []).length > 0) {
    add('h-q', h2(C.mustard, 'Questionários semanais'), { keepNext: true });
    const fmtAnswer = (q, v) => (q.type === 'scale' ? html`<strong>${v}</strong> <span class="rpt-muted">(de ${q.min} a ${q.max})</span>` : Array.isArray(v) ? v.join(', ') : String(v));
    for (const qn of data.questionnaires || []) {
      const rs = (data.responses || []).filter((r) => r.questionnaire_id === qn.id).sort((a, b) => a.submitted_at.localeCompare(b.submitted_at));
      if (!rs.length) continue;
      const questions = (qn.questions || []).filter((q) => q.label);
      if (rs.length === 1) {
        // Uma resposta só: mostra a resposta inteira.
        const r = rs[0];
        add('q1-' + qn.id, html`<div class="rpt-q-date">Respondido em ${fmtDate(dateOf(r.submitted_at))}</div>`, { keepNext: true });
        questions.forEach((q) => {
          const v = r.answers?.[q.id];
          if (v == null || v === '') return;
          add('qa-' + q.id, html`<div class="rpt-qa"><div class="rpt-qa-q">${q.label}</div><div class="rpt-qa-a">${fmtAnswer(q, v)}</div></div>`);
        });
      } else {
        // Várias respostas: gráficos das escalas, quadro da evolução semanal das perguntas de múltipla escolha e as
        // respostas escritas de cada data.
        chartRows(qs.filter((x) => x.key.startsWith(qn.id)), C.blue, 'qc-' + qn.id);
        const choiceQs = choiceQuestions(qn, rs);
        if (choiceQs.length) add('qgrid-' + qn.id, html`<${ChoiceGrid} questions=${choiceQs} rs=${rs} weeks=${8} />`);
        questions.filter((q) => q.type !== 'scale' && q.type !== 'choice').forEach((q) => {
          const answered = rs.filter((r) => r.answers?.[q.id] != null && r.answers[q.id] !== '');
          if (!answered.length) return;
          add('qt-' + q.id, html`<div class="rpt-qa-q rpt-qa-title">${q.label}</div>`, { keepNext: true });
          answered.forEach((r) => add('qt-' + q.id + r.id, html`<div class="rpt-qa-line"><span class="rpt-qa-when">${fmtDate(dateOf(r.submitted_at)).slice(0, 5)}</span><span>${fmtAnswer(q, r.answers[q.id])}</span></div>`));
        });
      }
    }
  }

  // Recomendações ligadas para este paciente na lateral da ficha (sempre entram, sem opção no PDF).
  const chosenRecs = chosenRecsOf(data).map((r) => (edits.recs?.[r.id] != null ? { ...r, body: edits.recs[r.id] } : r));
  if (chosenRecs.length) {
    add('h-recs', h2(C.blue, 'Recomendações'), { keepNext: true });
    // Título + parágrafos em blocos separados: um texto longo pode continuar na folha seguinte sem ser cortado.
    // Separadas pela categoria que ela definiu na aba Recomendações (ex.: Doenças/Condições, Sono, Suplementação).
    chosenRecs.forEach((r, i) => {
      const newCat = i === 0 || (chosenRecs[i - 1].category || '') !== (r.category || '');
      if (newCat) add('rec-cat-' + r.id, html`<div class="rpt-rec-cat">${r.category || 'Outras'}</div>`, { keepNext: true });
      // Título com bolinha e uma linha fina separando do texto anterior (como na prescrição); o primeiro de cada categoria sem linha.
      add('rec-t-' + r.id, html`<div class=${'rpt-rec-title' + (newCat ? ' first' : '')}>${r.title}</div>`, { keepNext: true });
      const lines = textLines(r.body);
      lines.forEach((ln, k) => add('rec-' + r.id + '-' + k, null, {
        keepNext: ln.keep && k < lines.length - 1, cont: k > 0 && !ln.gap, img: imgOf(ln),
        render: (_top, _end, piece) => html`<div style=${ln.gaps ? `padding-top:${(ln.gaps * 1.55).toFixed(2)}em` : ''} class=${'rpt-rec-body' + (k === lines.length - 1 ? ' last' : '')}>${lineEl(ln, piece)}</div>`,
      }));
    });
  }
  if (parts.labs && labs.length > 0) {
    add('h-labs', h2(C.blue, 'Exames laboratoriais'), { keepNext: true });
    const cell = (x, r) => {
      if (!r) return html`<span class="rpt-muted">—</span>`;
      const st = x.status(r);
      return html`<span class=${'rpt-val' + (st && st !== 'ok' ? ' out' : st === 'ok' ? ' ok' : '')}>${String(r.value).replace('.', ',')}${st === 'high' ? ' ↑' : st === 'low' ? ' ↓' : ''}</span><span class="rpt-date">${fmtDate(r.date).slice(0, 5)}/${r.date.slice(2, 4)}</span>`;
    };
    labs.forEach((x, i) => {
      const prev = i ? labs[i - 1].group : null;
      const g = x.group;
      if (!prev || prev.key !== g.key) {
        if (g.section && (!prev || prev.section !== g.section)) add('sec' + i, html`<tr class="rpt-group"><td colspan="4">${g.section}</td></tr>`, { row: true, keepNext: true });
        add('grp' + i, html`<tr class=${g.section ? 'rpt-subgroup' : 'rpt-group'}><td colspan="4">${g.label}</td></tr>`, { row: true, keepNext: true });
      }
      add('lab' + i, html`<tr><td>${x.label} <span class="rpt-unit">${x.unit || ''}</span></td><td class="num">${cell(x, x.vals[0])}</td><td class="num">${cell(x, x.vals[1])}</td><td class="rpt-ref">${x.ref?.text || '—'}</td></tr>`, { row: true });
    });
    add('lab-note', html`<p class="rpt-note"><span class="rpt-val ok">verde</span> dentro da referência · <span class="rpt-val out">terracota ↑↓</span> acima ou abaixo. Referências gerais; vale sempre a do seu laudo.</p>`);
  }
  const cols = html`<colgroup><col style="width:46%" /><col style="width:16%" /><col style="width:16%" /><col style="width:22%" /></colgroup>`;
  const thead = html`<thead><tr><th>Exame</th><th class="num">Resultado</th><th class="num">Anterior</th><th>Referência</th></tr></thead>`;
  const [pages, setPages] = useState(null);
  const measure = useRef(null);
  useLayoutEffect(() => {
    if (pages || !measure.current) return;
    const root = measure.current;
    // Blocos comuns: cada um no seu quadro; linhas de exame: medidas todas dentro de uma tabela só (como saem na folha).
    const plainEls = [...root.querySelectorAll(':scope > [data-b]')];
    const plain = plainEls.map((e) => e.getBoundingClientRect().height);
    const plainImg = plainEls.map((e) => e.querySelector('img[data-img]')?.getBoundingClientRect().height || 0);
    const trs = [...root.querySelectorAll('[data-rows] tbody > tr')].map((e) => e.getBoundingClientRect().height);
    let pi = 0, ri = 0;
    const imgHs = blocks.map((b) => (b.row ? 0 : plainImg[pi++]));
    pi = 0;
    const hs = blocks.map((b) => (b.row ? trs[ri++] : plain[pi++]));
    const theadH = root.querySelector('[data-rows] thead')?.getBoundingClientRect().height || 0;
    const sigH = root.querySelector('[data-sig]')?.getBoundingClientRect().height || 0;
    setPages(paginate(blocks, hs, theadH, sigH, imgHs));
  });

  if (!pages) {
    return html`
      <div class="rpt rpt-measure" ref=${measure}>
        ${blocks.filter((b) => !b.row).map((b) => html`<div data-b class="rpt-block" key=${b.key}>${b.render ? b.render(false, false) : b.el}</div>`)}
        <div data-rows class="rpt-block"><table class="rpt-table">${cols}${thead}<tbody>${blocks.filter((b) => b.row).map((b) => b.el)}</tbody></table></div>
        <div data-sig class="rpt-block">${sig}</div>
      </div>`;
  }

  // Blocos de uma folha: linhas seguidas de exames viram uma tabela só, com o cabeçalho da tabela.
  const renderBlocks = (idx) => {
    const out = [];
    for (let k = 0; k < idx.length; k++) {
      const e = idx[k], b = blocks[ix(e)], piece = typeof e === 'number' ? undefined : e;
      if (!b.row) { out.push(html`<div class="rpt-block" key=${b.key}>${b.render ? b.render(k === 0, k === idx.length - 1, piece) : b.el}</div>`); continue; }
      const rows = [];
      while (k < idx.length && blocks[ix(idx[k])].row) { rows.push(blocks[ix(idx[k])].el); k++; }
      k--;
      out.push(html`<div class="rpt-block"><table class="rpt-table">${cols}${thead}<tbody>${rows}</tbody></table></div>`);
    }
    return out;
  };
  return html`
    <div class="rpt">
      ${pages.map((p, n) => {
        const last = n === pages.length - 1;
        return html`
          <section class="rpt-sheet">
            <div class="rpt-sheet-body">${renderBlocks(p)}</div>
            ${last
              ? sig && html`<div class="rpt-sheet-sign">${sig}</div>`
              : html`<footer class="rpt-sheet-foot"><span>${footer.join('  ·  ')}</span><span class="rpt-pg">${n + 1}/${pages.length}</span></footer>`}
          </section>`;
      })}
    </div>`;
}

// Folha A4 (mm → px da tela, 96 por polegada): margem de cima 14 mm, rodapé reservado 20 mm.
const MM = 96 / 25.4;
const AVAIL = (297 - 14 - 20) * MM;
const SIG_BOTTOM = 6 * MM; // a assinatura fica 6 mm acima da borda de baixo da última folha
const CUT = 12; // px de respiro quando o quadro dos Combinados fecha no pé ou reabre no topo da folha

/** Quebra um texto em linhas (cada linha vira um bloco, para o que não couber continuar na folha seguinte).
 *  gap = havia linha em branco antes; keep = a linha termina em ":" (é um subtítulo e não fica sozinha no pé da folha). */
function textLines(text) {
  const out = [];
  let gaps = 0; // linhas em branco seguidas antes desta (cada uma vira o espaço de uma linha no PDF, até 3)
  for (const raw of String(text || '').replace(/^\s*\n/, '').trimEnd().split('\n')) {
    const t = raw.trimEnd();
    if (!t.trim()) { gaps += 1; continue; }
    const { type, text: plain, id, size, align } = lineType(t);
    const g = out.length ? Math.min(gaps, 3) : 0;
    // Títulos/subtítulos (e linhas que terminam em ":") não ficam sozinhos no pé da folha.
    // Título de verdade (curto, sem ponto final) não fica sozinho no pé da folha. Uma frase inteira formatada como título
    // (termina em ponto, ou é longa) é texto: pode ficar na folha mesmo que o que vem depois (ex.: uma imagem) vá para a próxima.
    const isTitle = type[0] === 'h' && !/[.!?…]["”']?\s*$/.test(plain) && plain.replace(/\*\*/g, '').length <= 80;
    out.push({ t, type, text: plain, id, size, align, gap: g > 0, gaps: g, keep: isTitle || /:\s*$/.test(t) });
    gaps = 0;
  }
  return out;
}

/** Item de uma folha: o número do bloco, ou { i, f0, f1, s } quando é um pedaço (ou uma versão reduzida) de imagem. */
const ix = (e) => (typeof e === 'number' ? e : e.i);
const PIECE_MIN = 30 * MM; // pedaço de imagem que fica no pé da folha: pelo menos 3 cm
const REST_MIN = 20 * MM;  // e o que continua na folha seguinte: pelo menos 2 cm

/** Distribui os blocos nas folhas. Devolve [[itens da folha 1], [folha 2], …].
 *  Imagem que não cabe no espaço que sobra (nunca é reduzida, a pedido dela): (1) se tiver uma faixa lisa (fundo entre
 *  os quadros de um infográfico), é dividida ali, continuando na folha seguinte; (2) senão vai inteira para a folha
 *  seguinte. Imagem maior que uma folha inteira é dividida (ou reduzida, se não tiver onde cortar). */
function paginate(blocks, hs, theadH, sigH, imgHs = []) {
  const pages = [[]];
  let used = 0;
  const cur = () => pages[pages.length - 1];
  const prevIsRow = () => { const p = cur(); return p.length > 0 && blocks[ix(p[p.length - 1])].row; };
  const cost = (i, afterRow) => hs[i] + (blocks[i].row && !afterRow ? theadH : 0);
  const cutsOf = (i) => (blocks[i].img && blocks[i].img.cuts) || [];
  // Menor espaço em que a imagem consegue começar nesta folha (só o primeiro pedaço).
  const imgStart = (i) => {
    const ih = imgHs[i], extra = hs[i] - ih;
    const c = cutsOf(i).find((c) => c * ih >= PIECE_MIN && (1 - c) * ih >= REST_MIN);
    return extra + (c ? c * ih : ih);
  };
  const placeImage = (i, h) => {
    const ih = imgHs[i], extra = h - ih;
    let f0 = 0;
    for (;;) {
      const rem = AVAIL - used - extra, left = (1 - f0) * ih;
      if (left <= rem) { cur().push(f0 ? { i, f0, f1: 1, s: 1 } : i); used += left + extra; return; }
      const c = cutsOf(i).filter((c) => c > f0 && (c - f0) * ih <= rem && (c - f0) * ih >= PIECE_MIN && (1 - c) * ih >= REST_MIN).pop();
      if (c !== undefined) { cur().push({ i, f0, f1: c, s: 1 }); pages.push([]); used = 0; f0 = c; continue; }
      if (cur().length) { pages.push([]); used = 0; continue; }
      // Folha vazia e mesmo assim não cabe (e não há onde cortar): reduz para caber na folha.
      cur().push({ i, f0, f1: 1, s: rem / left }); used = AVAIL; return;
    }
  };
  for (let i = 0; i < blocks.length; i++) {
    let h = cost(i, prevIsRow());
    if (blocks[i].img && imgHs[i] && used + h + (blocks[i].cutPad || 0) > AVAIL) { placeImage(i, h + (blocks[i].cutPad || 0)); continue; }
    // Títulos (de seção, de grupo) não ficam sozinhos no pé da folha: vão juntos até o primeiro bloco de conteúdo.
    let need = h;
    for (let j = i; blocks[j].keepNext && j + 1 < blocks.length; j++) {
      need += blocks[j + 1].img && imgHs[j + 1] ? Math.min(cost(j + 1, false), imgStart(j + 1)) : cost(j + 1, !!blocks[j].row);
    }
    // Pedaços de quadro (Combinados): se a folha virar aqui, o quadro ganha um respiro para fechar/reabrir.
    const pad = blocks[i].cutPad || 0;
    if (cur().length && used + need + pad > AVAIL) { pages.push([]); used = 0; h = cost(i, false) + pad; }
    cur().push(i);
    used += h;
  }
  // A assinatura ocupa o pé da última folha; se não couber, abre uma folha nova para ela.
  const sigTop = (297 - 14) * MM - SIG_BOTTOM - sigH;
  if (sigH && used > sigTop - 10) { pages.push([]); used = 0; }
  // A última folha não fica só com a assinatura (sem nenhum conteúdo): puxa da folha anterior o mínimo (~1 cm), sem cortar um
  // parágrafo no meio (texto: vai o último parágrafo inteiro; tabela: as últimas linhas) e junto com os títulos que vêm
  // logo antes. Assim a folha anterior continua cheia (antes puxava ~4 cm e sobrava espaço vazio nela).
  if (pages.length > 1 && used < 5 * MM) { // só quando a última folha ficaria sem nenhum conteúdo
    const prev = pages[pages.length - 2];
    const last = cur();
    let h = used;
    const take = () => { const i = prev.pop(); last.unshift(i); h += hs[i]; };
    while (prev.length > 1 && typeof prev[prev.length - 1] === 'number' && typeof last[0] !== 'object') {
      const head = last.length ? blocks[last[0]] : null;
      const more = h - used < 10 * MM || (head && head.cont && h < 80 * MM) || blocks[prev[prev.length - 1]].keepNext;
      if (!more) break;
      take();
    }
  }
  return pages;
}

/** Combinados do PDF: texto da última consulta + combinados prontos ligados na ficha (só o texto, sem o título,
 *  emendados com uma quebra de linha, como se fosse um texto único). */
function comboOf(data) {
  const lastCombo = [...(data.consultations || [])].sort((a, b) => b.date.localeCompare(a.date)).find((c) => c.anamnesis?.combinados?.trim());
  const chosen = (data.combos || []).filter((r) => (data.patientRecs || []).some((x) => x.recommendation_id === r.id))
    .sort((a, b) => (a.category || '~').localeCompare(b.category || '~') || a.title.localeCompare(b.title));
  return { lastCombo, text: [lastCombo?.anamnesis.combinados.trim(), ...chosen.map((r) => r.body.trim())].filter(Boolean).join('\n') };
}
/** Recomendações ligadas para este paciente na lateral da ficha (sempre entram no PDF). */
function chosenRecsOf(data) {
  return (data.recs || []).filter((r) => (data.patientRecs || []).some((x) => x.recommendation_id === r.id))
    .sort((a, b) => (a.category || '~').localeCompare(b.category || '~') || a.title.localeCompare(b.title));
}

/** "✏️ Ajustar textos só neste PDF": troca rápida de palavras (ex.: juntas → juntos) em todos os textos e edição de
 *  cada texto. Vale só para este PDF; os textos prontos e a consulta não mudam. */
function PdfTextEdits({ data, parts, edits, setEdits }) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const recs = chosenRecsOf(data);
  const combo = parts.combinados ? comboOf(data).text : '';
  if (!combo && !recs.length) return null;
  const comboNow = edits.combo ?? combo;
  const recNow = (r) => edits.recs?.[r.id] ?? r.body;
  const changed = edits.combo != null || Object.keys(edits.recs || {}).length > 0;
  function replaceAll() {
    if (!from.trim()) return;
    // Palavra inteira; respeita maiúscula no começo (Juntas → Juntos).
    const esc = from.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(^|[^\\p{L}])(${esc})(?![\\p{L}])`, 'giu');
    let n = 0;
    const rep = (t) => t.replace(re, (_m, pre, w) => { n++; const cap = w[0] !== w[0].toLowerCase(); return pre + (cap ? to.charAt(0).toUpperCase() + to.slice(1) : to); });
    const next = { recs: { ...(edits.recs || {}) } };
    if (combo) { const t = rep(comboNow); if (t !== comboNow) next.combo = t; else if (edits.combo != null) next.combo = edits.combo; }
    else if (edits.combo != null) next.combo = edits.combo;
    for (const r of recs) { const t = rep(recNow(r)); if (t !== recNow(r)) next.recs[r.id] = t; }
    setEdits(next);
    setNote(n ? `✓ ${n} troca${n > 1 ? 's' : ''} feita${n > 1 ? 's' : ''}.` : `Não achei “${from.trim()}” nos textos.`);
  }
  return html`
    <div class="pdf-edits">
      <button type="button" class="btn btn-sm" onClick=${() => setOpen(!open)}>${open ? '▾' : '▸'} ✏️ Ajustar textos do PDF${changed ? ' (com ajustes)' : ''}</button>
      ${open && html`
        <p class="muted small">Mude o que precisar (ex.: “juntas” → “juntos” para um paciente homem). Vale só para o PDF deste paciente
          (fica guardado para os próximos); os textos prontos e a consulta continuam iguais.</p>
        <div class="pdf-replace">
          <span class="small">Trocar</span>
          <input value=${from} onInput=${(e) => setFrom(e.target.value)} placeholder="juntas" aria-label="Palavra a trocar" />
          <span class="small">por</span>
          <input value=${to} onInput=${(e) => setTo(e.target.value)} placeholder="juntos" aria-label="Nova palavra" onKeyDown=${(e) => e.key === 'Enter' && replaceAll()} />
          <button type="button" class="btn btn-sm btn-primary" onClick=${replaceAll} disabled=${!from.trim()}>Trocar em todos</button>
          ${note && html`<span class="small">${note}</span>`}
        </div>
        ${combo && html`<label class="field"><span class="field-label">Combinados</span>
          <${AutoText} rich images rows=${4} value=${comboNow} onInput=${(v) => setEdits({ ...edits, combo: v })} /></label>`}
        ${recs.map((r) => html`<label class="field" key=${r.id}><span class="field-label">Recomendação: ${r.title}</span>
          <${AutoText} rich images rows=${3} value=${recNow(r)} onInput=${(v) => setEdits({ ...edits, recs: { ...(edits.recs || {}), [r.id]: v } })} /></label>`)}
        ${changed && html`<button type="button" class="link-btn small" onClick=${() => { setEdits({}); setNote(''); }}>Desfazer os ajustes</button>`}`}
    </div>`;
}

/** Folha A4 sem margens do navegador: as margens, o rodapé e o número da página são desenhados pelo relatório
 * (e, sem margem, o navegador também não põe o cabeçalho/rodapé automático com data e título). */
function pageStyle() {
  return '@page { size: A4; margin: 0; }';
}

function printReport(props) {
  const style = document.createElement('style');
  style.id = 'rpt-page-style';
  style.textContent = pageStyle(props.brand || {});
  document.head.appendChild(style);
  // Nome sugerido do arquivo PDF: "Relatório - Nome do paciente - 27-11-2026".
  const oldTitle = document.title;
  document.title = `Relatório - ${props.data.patient.name} - ${fmtDate(todayISO()).replace(/\//g, '-')}`;
  let root = document.getElementById('print-root');
  if (!root) { root = document.createElement('div'); root.id = 'print-root'; document.body.appendChild(root); }
  // A classe vem antes de montar o relatório: as folhas são medidas já com o tamanho de letra do PDF.
  document.body.classList.add('printing');
  render(html`<${Report} ...${props} />`, root);
  const done = () => {
    document.body.classList.remove('printing');
    render(null, root);
    style.remove();
    document.title = oldTitle;
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  // Espera os gráficos desenharem antes de abrir a impressão.
  setTimeout(() => window.print(), 1200);
}

const PH_POSES = [['frente', 'Frente'], ['lado', 'Lado'], ['costas', 'Costas'], ['outra', 'Outra']];

// Ajustes de texto do PDF ficam salvos por paciente (no banco; e no aparelho, como reserva) junto com o texto original
// de cada um. Na próxima vez, só voltam os ajustes cujo texto original não mudou (ex.: combinados de uma consulta nova
// não herdam o ajuste da anterior).
const LS_EDITS = (id) => `report_edits_${id}`;
function savedEditsOf(data) {
  let v = data.patient.report_edits;
  if (!v) { try { v = JSON.parse(localStorage.getItem(LS_EDITS(data.patient.id)) || 'null'); } catch { v = null; } }
  return v || null;
}
function restoreEdits(saved, data) {
  const out = {};
  let dropped = 0;
  if (!saved) return { edits: out, dropped, message: '' };
  if (saved.combo) { if (saved.combo.base === comboOf(data).text) out.combo = saved.combo.text; else dropped++; }
  const recs = new Map(chosenRecsOf(data).map((r) => [r.id, r]));
  for (const [id, e] of Object.entries(saved.recs || {})) {
    const r = recs.get(id);
    if (r && r.body === e.base) (out.recs ||= {})[id] = e.text; else if (r) dropped++;
  }
  return { edits: out, dropped, message: saved.message || '' };
}
function packEdits(edits, data, message) {
  const recs = new Map(chosenRecsOf(data).map((r) => [r.id, r]));
  const v = {};
  if (edits.combo != null) v.combo = { base: comboOf(data).text, text: edits.combo };
  for (const [id, text] of Object.entries(edits.recs || {})) if (recs.has(id)) (v.recs ||= {})[id] = { base: recs.get(id).body, text };
  if (message) v.message = message;
  return Object.keys(v).length ? v : null;
}

export function ReportModal({ data, onClose, onEditsSaved = () => {} }) {
  const restored = useMemo(() => restoreEdits(savedEditsOf(data), data), []);
  const hasCombo = (data.consultations || []).some((c) => c.anamnesis?.combinados?.trim())
    || (data.combos || []).some((r) => (data.patientRecs || []).some((x) => x.recommendation_id === r.id));
  const [parts, setParts] = useState({ combinados: hasCombo, body: true, labs: (data.labResults || []).length > 0, questions: (data.responses || []).length > 0 });
  const [message, setMessage] = useState(restored.message);
  const [edits, setEdits] = useState(restored.edits);
  // Fotos de evolução: lista leve (sem a imagem); as imagens das duas datas escolhidas são buscadas ao gerar.
  const [phList, setPhList] = useState([]);
  // Dois comparativos, nesta ordem: de agora (penúltima × última) e desde o início (primeira × última).
  const [cmp, setCmp] = useState([]);
  const setC = (i, patch) => setCmp((l) => l.map((c, k) => (k === i ? { ...c, ...patch } : c)));
  useEffect(() => {
    run(supabase.from('body_photos').select('id, taken_on, pose').eq('patient_id', data.patient.id).order('taken_on').order('created_at'))
      .then((rows) => {
        setPhList(rows);
        const ds = [...new Set(rows.map((r) => r.taken_on))];
        if (!ds.length) return;
        const last = ds[ds.length - 1];
        setCmp([
          { title: 'De agora', hint: 'penúltima × última', on: ds.length > 2, a: ds[Math.max(0, ds.length - 2)], b: last },
          { title: 'Desde o início', hint: 'primeira × última', on: true, a: ds[0], b: last },
        ]);
        setParts((p) => ({ ...p, photos: true }));
      }).catch(() => setPhList([]));
  }, []);
  const phDates = [...new Set(phList.map((r) => r.taken_on))];
  const toggle = (k) => setParts({ ...parts, [k]: !parts[k] });
  // Logo e dados do rodapé: lidos na hora (podem ter sido salvos em Configurações depois de abrir a ficha).
  const [brand, setBrand] = useState(null);
  useEffect(() => {
    run(supabase.from('app_settings').select('*').in('key', ['report_logo', 'report_name', 'report_title', 'report_crn', 'report_instagram', 'report_contact']))
      .then((rows) => setBrand(Object.fromEntries(rows.map((r) => [r.key, r.value]))))
      .catch(() => setBrand(data.settings || {}));
  }, []);
  return html`
    <${Modal} title="Relatório em PDF para o paciente" onClose=${onClose}>
      <p class="muted">Escolha o que entra. Na janela que abrir, escolha <strong>“Salvar como PDF”</strong> como impressora.</p>
      ${brand && (brand.report_logo && brand.report_name
        ? html`<p class="small brand-ok">✓ Logo e rodapé configurados (${brand.report_name}).</p>`
        : html`<p class="alert small">⚠️ ${!brand.report_logo && !brand.report_name ? 'Sua logo e seus dados ainda não foram salvos' : !brand.report_logo ? 'Sua logo ainda não foi salva' : 'Seu nome (rodapé) ainda não foi salvo'}.
            Vá em <a href="#/config" onClick=${onClose}>⚙️ Configurações → Relatório em PDF</a>, envie a logo, preencha os dados e clique em Salvar.</p>`)}
      <label class="checkbox-line"><input type="checkbox" checked=${parts.body} onChange=${() => toggle('body')} /> Composição corporal (peso, IMC e gráficos)</label>
      ${phDates.length > 0 && html`
        <label class="checkbox-line"><input type="checkbox" checked=${!!parts.photos} onChange=${() => toggle('photos')} /> Evolução em fotos (logo depois da composição corporal)</label>
        ${parts.photos && cmp.map((c, i) => html`<div class="rpt-ph-pick">
          <label><input type="checkbox" checked=${c.on} onChange=${() => setC(i, { on: !c.on })} /> <strong>${c.title}</strong> <span class="muted small">(${c.hint})</span></label>
          ${c.on && html`<span>
            <select value=${c.a} onChange=${(e) => setC(i, { a: e.target.value })} aria-label="Foto de antes">${phDates.map((d) => html`<option value=${d}>${fmtDate(d)}</option>`)}</select>
            × <select value=${c.b} onChange=${(e) => setC(i, { b: e.target.value })} aria-label="Foto de depois">${phDates.map((d) => html`<option value=${d}>${fmtDate(d)}</option>`)}</select>
          </span>`}
        </div>`)}
        ${parts.photos && phDates.length === 2 && html`<p class="muted small" style="margin:0 0 8px 26px">Só há fotos de 2 datas: “desde o início” e “de agora” seriam iguais.</p>`}`}
      <label class="checkbox-line"><input type="checkbox" checked=${parts.combinados} disabled=${!hasCombo} onChange=${() => toggle('combinados')} /> Combinados (da última consulta e os ligados na ficha)${hasCombo ? '' : ' (nenhum)'}</label>
      <label class="checkbox-line"><input type="checkbox" checked=${parts.questions} onChange=${() => toggle('questions')} /> Questionários semanais (uma resposta: a resposta completa; várias: gráficos e as respostas escritas de cada data)</label>
      <label class="checkbox-line"><input type="checkbox" checked=${parts.labs} onChange=${() => toggle('labs')} /> Exames laboratoriais (tabela com o último resultado e o anterior)</label>
      <${PdfTextEdits} data=${data} parts=${parts} edits=${edits} setEdits=${setEdits} />
      ${restored.dropped > 0 && html`<p class="muted small">ℹ️ ${restored.dropped} ajuste(s) do PDF anterior não voltaram porque o texto original mudou desde então (ex.: combinados de uma consulta nova).</p>`}
      <label class="field" style="margin-top:12px"><span class="field-label">Mensagem para o paciente (opcional)</span>
        <textarea rows="3" value=${message} onInput=${(e) => setMessage(e.target.value)} placeholder="Ex.: Parabéns pela evolução neste mês!"></textarea>
      </label>
      <div class="actions">
        <button class="btn" onClick=${onClose}>Cancelar</button>
        <button class="btn btn-primary" disabled=${!brand} onClick=${async () => {
          // Imagens coladas nos combinados e nas recomendações: carregadas antes, para as folhas serem medidas certo.
          const texts = [...(data.consultations || []).map((c) => c.anamnesis?.combinados || ''), ...(data.recs || []).map((r) => r.body || ''), ...(data.combos || []).map((r) => r.body || ''),
            edits.combo || '', ...Object.values(edits.recs || {})];
          let images = new Map();
          try { images = await loadTextImages(texts.flatMap(imageIds)); } catch (_) { /* sem as imagens */ }
          await Promise.all([...images.values()].map(imageCuts)); // onde cada imagem pode ser dividida entre folhas
          let photos = null;
          const want = parts.photos ? cmp.filter((c) => c.on && c.a && c.b) : [];
          if (want.length) {
            const ds = new Set(want.flatMap((c) => [c.a, c.b]));
            const chosen = phList.filter((r) => ds.has(r.taken_on));
            try {
              const got = new Map();
              for (let i = 0; i < chosen.length; i += 8) {
                const rows = await run(supabase.from('body_photos').select('id, data').in('id', chosen.slice(i, i + 8).map((r) => r.id)));
                rows.forEach((r) => got.set(r.id, r.data));
              }
              const of = (d, k) => chosen.filter((r) => r.taken_on === d && r.pose === k && got.has(r.id)).map((r) => got.get(r.id));
              photos = want.map((c) => ({ title: c.title, a: c.a, b: c.b,
                rows: PH_POSES.map(([k, label]) => ({ label, left: of(c.a, k), right: of(c.b, k) })).filter((r) => r.left.length || r.right.length) }));
            } catch (_) { /* sem as fotos */ }
          }
          // Guarda os ajustes e a mensagem para o próximo PDF deste paciente.
          const packed = packEdits(edits, data, message.trim());
          try { if (packed) localStorage.setItem(LS_EDITS(data.patient.id), JSON.stringify(packed)); else localStorage.removeItem(LS_EDITS(data.patient.id)); } catch { /* sem espaço */ }
          run(supabase.from('patients').update({ report_edits: packed }).eq('id', data.patient.id)).catch(() => { /* coluna ainda não criada: fica a reserva do aparelho */ });
          onEditsSaved(packed);
          printReport({ data, parts, message: message.trim(), brand: brand || {}, images, edits, photos }); onClose();
        }}>🖨️ Gerar PDF</button>
      </div>
    <//>`;
}
