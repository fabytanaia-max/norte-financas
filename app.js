/* ============================================================
   NORTE · App pessoal de finanças (local, privado) · CVE
   Património, fluxo, taxa de poupança, dívidas, metas,
   orçamento 50/30/20, simulador e histórico. Consciente da data.
   Dados só no dispositivo (localStorage).
   ============================================================ */

const STORE_KEY = 'norte_financas_v3';
const AI_KEY = 'norte_ai_cfg_v1';

const DEFAULT = {
  saldoBase: 0,
  incomes: [],   // { id, name, value, type:'ativa|passiva', day }
  expenses: [],  // { id, name, value, day, cat:'necessidade|desejo' }
  movements: [], // { id, name, value, sign, date }
  assets: [],    // { id, name, value }
  debts: [],     // { id, name, balance, rate }
  goals: [],     // { id, name, target, current }
  reserveHave: 0,
  reserveMonths: 3,
  debtMethod: 'avalanche',
  buckets: [
    { id: 'reserva', name: 'Reserva', emoji: '🛡️', pct: 40 },
    { id: 'divida', name: 'Eliminar dívida', emoji: '🔥', pct: 20 },
    { id: 'investir', name: 'Investir', emoji: '🌱', pct: 30 },
    { id: 'crescer', name: 'Crescer renda', emoji: '🚀', pct: 10 },
  ],
  history: {},   // { 'YYYY-MM': { net, balance, leftover } }
};

let state = load();

function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return Object.assign(structuredClone(DEFAULT), JSON.parse(raw));
    // migração da v2 (sem assets/debts/goals)
    const v2 = localStorage.getItem('norte_financas_v2');
    if (v2) {
      const old = JSON.parse(v2);
      const merged = Object.assign(structuredClone(DEFAULT), old);
      if ((Number(old.debtTotal) || 0) > 0) {
        merged.debts = [{ id: 'mig', name: 'Dívida', balance: Number(old.debtTotal) || 0, rate: Number(old.debtRate) || 0 }];
      }
      return merged;
    }
    return structuredClone(DEFAULT);
  } catch { return structuredClone(DEFAULT); }
}
function save() { snapshot(); localStorage.setItem(STORE_KEY, JSON.stringify(state)); render(); }

/* ---------- Datas ---------- */
const NOW = () => new Date();
const todayDay = () => NOW().getDate();
const daysInMonth = () => { const d = NOW(); return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); };
const MONTH_NAMES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const monthKey = () => { const d = NOW(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
function monthLabel() { const d = NOW(); return `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`; }
function inThisMonth(iso) {
  if (!iso) return false;
  const d = new Date(iso + 'T00:00:00'); const n = NOW();
  return d.getMonth() === n.getMonth() && d.getFullYear() === n.getFullYear();
}
function clampDay(d) { d = parseInt(d, 10); if (!d || d < 1) return 1; if (d > 31) return 31; return d; }

/* ---------- Moeda CVE ---------- */
function fmt(n) {
  const v = Math.round(Number(n) || 0);
  const s = Math.abs(v).toLocaleString('pt-PT').replace(/\s|,/g, '.');
  return (v < 0 ? '-' : '') + s + '$00';
}
const num = (v) => Number(v) || 0;

/* ============================================================
   CÁLCULOS
   ============================================================ */
function totals() {
  const incomeMonthly = state.incomes.reduce((s, i) => s + num(i.value), 0);
  const passiveMonthly = state.incomes.filter((i) => i.type === 'passiva').reduce((s, i) => s + num(i.value), 0);
  const expenseMonthly = state.expenses.reduce((s, e) => s + num(e.value), 0);
  const leftover = incomeMonthly - expenseMonthly;
  const passivePct = incomeMonthly > 0 ? Math.round((passiveMonthly / incomeMonthly) * 100) : 0;
  const savingsRate = incomeMonthly > 0 ? Math.round((leftover / incomeMonthly) * 100) : 0;

  const movNet = state.movements.reduce((s, m) => s + m.sign * num(m.value), 0);
  const balance = num(state.saldoBase) + movNet;

  const assetsTotal = state.assets.reduce((s, a) => s + num(a.value), 0);
  const debtsTotal = state.debts.reduce((s, d) => s + num(d.balance), 0);
  // Património = saldo líquido + investimentos/bens + reserva − dívidas
  const netWorth = balance + assetsTotal + num(state.reserveHave) - debtsTotal;

  return { incomeMonthly, passiveMonthly, expenseMonthly, leftover, passivePct, savingsRate, balance, assetsTotal, debtsTotal, netWorth };
}

function monthView() {
  const day = todayDay(), dim = daysInMonth(), remaining = dim - day;
  let recebidoFix = 0, aReceber = 0, pagoFix = 0, aPagar = 0;
  state.incomes.forEach((i) => { (clampDay(i.day) <= day ? (recebidoFix += num(i.value)) : (aReceber += num(i.value))); });
  state.expenses.forEach((e) => { (clampDay(e.day) <= day ? (pagoFix += num(e.value)) : (aPagar += num(e.value))); });
  let movIn = 0, movOut = 0;
  state.movements.filter((m) => inThisMonth(m.date)).forEach((m) => { m.sign > 0 ? (movIn += num(m.value)) : (movOut += num(m.value)); });
  const recebido = recebidoFix + movIn, pago = pagoFix + movOut;
  const t = totals();
  const projetado = t.balance + aReceber - aPagar;
  return { day, dim, remaining, recebido, pago, aReceber, aPagar, projetado };
}

// dívidas ordenadas pelo método escolhido
function debtsOrdered() {
  const arr = [...state.debts];
  if (state.debtMethod === 'snowball') arr.sort((a, b) => num(a.balance) - num(b.balance));
  else arr.sort((a, b) => num(b.rate) - num(a.rate));
  return arr;
}

/* snapshot mensal para o histórico (1x por mês, atualiza o atual) */
function snapshot() {
  const t = totals();
  state.history[monthKey()] = { net: t.netWorth, balance: t.balance, leftover: t.leftover };
}

/* ============================================================
   CONSELHEIRO — regras + calendário + património
   ============================================================ */
function advise() {
  const t = totals();
  const m = monthView();
  const reserveHave = num(state.reserveHave);
  const topDebt = debtsOrdered()[0];
  const hasExpensiveDebt = state.debts.some((d) => num(d.rate) >= 10);
  const out = { step: '', lines: [], buckets: null };

  const calLine = () => {
    if (m.aReceber > 0 || m.aPagar > 0)
      out.lines.push(['🗓️', `Estamos a ${m.day}/${m.dim}. Já entraram <strong>${fmt(m.recebido)}</strong> e saíram <strong>${fmt(m.pago)}</strong>. Faltam <strong>${fmt(m.aReceber)}</strong> a receber e <strong>${fmt(m.aPagar)}</strong> a pagar (${m.remaining} dias).`]);
  };

  if (t.incomeMonthly === 0 && state.movements.length === 0) {
    out.step = 'Começo';
    out.lines.push(['👋', 'Adiciona as tuas <strong>fontes de renda</strong> (com o dia) e os <strong>gastos</strong>. Depois regista o que tens (ativos) e dívidas — eu acompanho o teu património.']);
    out.next = ['🎯', 'Próximo passo', 'Regista 1 renda e os teus gastos para começar.'];
    return out;
  }
  if (t.leftover < 0) {
    out.step = '1 · Estabilizar'; calLine();
    out.lines.push(['🚨', `Gastas <strong>${fmt(-t.leftover)}/mês</strong> a mais do que ganhas (poupança ${t.savingsRate}%). É o único fogo a apagar agora.`]);
    out.next = ['🎯', 'Próximo passo', 'Corta o maior desejo ou cria renda extra até a sobra ficar positiva.'];
    out.buckets = [['divida', 0], ['reserva', 100], ['investir', 0], ['crescer', 0]];
    return out;
  }
  if (m.aPagar > 0 && m.projetado < m.aPagar) {
    out.step = '⚠️ Atenção ao mês'; calLine();
    out.lines.push(['🧮', `Ainda tens <strong>${fmt(m.aPagar)}</strong> a pagar e a projeção (${fmt(m.projetado)}) está apertada. Garante liquidez antes de investir.`]);
    out.next = ['🎯', 'Próximo passo', 'Segura desejos até cobrir as contas do mês.'];
    return out;
  }
  const oneMonth = t.expenseMonthly || t.incomeMonthly * 0.5;
  if (reserveHave < oneMonth) {
    out.step = '2 · Reserva'; calLine();
    out.lines.push(['✅', `Sobram <strong>${fmt(t.leftover)}/mês</strong> — taxa de poupança <strong>${t.savingsRate}%</strong>. Paga-te primeiro.`]);
    out.lines.push(['🛡️', `Constrói 1 mês de gastos (${fmt(oneMonth)}) antes de investir.`]);
    out.next = ['🎯', 'Próximo passo', `Separa para a reserva até ${fmt(oneMonth)}.`];
    out.buckets = [['reserva', 70], ['divida', state.debts.length ? 30 : 0], ['investir', state.debts.length ? 0 : 30], ['crescer', 0]];
    return out;
  }
  if (hasExpensiveDebt && topDebt) {
    out.step = '3 · Dívida'; calLine();
    const metodo = state.debtMethod === 'snowball' ? 'menor saldo (bola de neve)' : 'juro mais alto (avalanche)';
    out.lines.push(['🔥', `Ataca primeiro <strong>${escapeHtml(topDebt.name)}</strong> (${fmt(topDebt.balance)} a ${num(topDebt.rate)}%) — método ${metodo}.`]);
    out.lines.push(['💡', 'Avalanche poupa mais juros; snowball motiva com vitórias rápidas. Ambos funcionam se fores constante.']);
    out.next = ['🎯', 'Próximo passo', 'Mínimos em todas as dívidas + todo o extra na primeira da lista. Mantém a reserva.'];
    out.buckets = [['divida', 70], ['reserva', 10], ['investir', 20], ['crescer', 0]];
    return out;
  }
  const targetMonths = num(state.reserveMonths) || 3;
  const fullReserve = t.expenseMonthly * targetMonths;
  if (reserveHave < fullReserve) {
    out.step = '4 · Investir'; calLine();
    out.lines.push(['🌱', `Sem dívida cara. Reforça a reserva até ${targetMonths} meses (${fmt(fullReserve)}) e investe com constância.`]);
    out.lines.push(['📈', '<strong>Pouco e constante + tempo</strong> vence muito de uma vez. Vê o simulador lá em baixo.']);
    out.next = ['🎯', 'Próximo passo', 'Investe uma parte fixa todo mês — de preferência no dia em que a renda cai.'];
    out.buckets = [['reserva', 30], ['investir', 50], ['crescer', 20], ['divida', 0]];
    return out;
  }
  out.step = '5 · Multiplicar'; calLine();
  out.lines.push(['🏆', `Base sólida e património de <strong>${fmt(t.netWorth)}</strong>. Taxa de poupança ${t.savingsRate}%.`]);
  out.lines.push(['🧩', `Renda passiva: <strong>${t.passivePct}%</strong> do total. O caminho é aumentar esta fatia e diversificar.`]);
  out.next = ['🎯', 'Próximo passo', t.passivePct < 30 ? 'Cria novas fontes de renda passiva e diversifica os investimentos.' : 'Mantém o ritmo, diversifica e reinveste os juros.'];
  out.buckets = [['investir', 55], ['crescer', 30], ['reserva', 15], ['divida', 0]];
  return out;
}

/* ============================================================
   RENDER
   ============================================================ */
const $ = (id) => document.getElementById(id);

function render() {
  const t = totals();
  $('netWorth').textContent = fmt(t.netWorth);
  $('netWorthBreak').textContent = `${fmt(t.balance + t.assetsTotal + num(state.reserveHave))} em ativos − ${fmt(t.debtsTotal)} em dívidas`;
  $('balanceTotal').textContent = fmt(t.balance);
  $('flowLeft').textContent = fmt(t.leftover);
  $('savingsRate').textContent = t.savingsRate + '%';

  const m = monthView();
  $('monthLabel').textContent = `${monthLabel()} · dia ${m.day}`;
  $('mRecebido').textContent = fmt(m.recebido);
  $('mAReceber').textContent = `a receber: ${fmt(m.aReceber)}`;
  $('mPago').textContent = fmt(m.pago);
  $('mAPagar').textContent = `a pagar: ${fmt(m.aPagar)}`;
  $('mProjetado').textContent = fmt(m.projetado);
  $('mDiasRestantes').textContent = `${m.remaining} dias até ao fim do mês`;
  $('monthProgress').style.width = Math.round((m.day / m.dim) * 100) + '%';
  $('monthHint').textContent = (m.aReceber > 0 || m.aPagar > 0)
    ? `Faltam ${fmt(m.aReceber)} a entrar e ${fmt(m.aPagar)} a sair este mês.`
    : 'Tudo o que era previsto para este mês já foi movimentado.';

  renderItems('incomeList', 'incomeEmpty', state.incomes, 'inc');
  renderItems('expenseList', 'expenseEmpty', state.expenses, 'exp');
  renderMovements();
  renderAssets();
  renderDebts();
  renderGoals();
  renderBudget(t);

  // reserva
  const target = (t.expenseMonthly || 0) * (num(state.reserveMonths) || 3);
  const have = num(state.reserveHave);
  const rpct = target > 0 ? Math.min(100, Math.round((have / target) * 100)) : 0;
  $('reserveFill').style.width = rpct + '%';
  $('reserveLabel').textContent = target > 0 ? `${fmt(have)} de ${fmt(target)} (${rpct}%) — ${state.reserveMonths} meses` : `Define os teus gastos para calcular a meta de ${state.reserveMonths} meses.`;

  renderAdvisor();
  renderBuckets(t.leftover);
  renderChart();
  renderSimulator();
}

function rowItem(main, tag, valHtml, delAttr, editAttr) {
  const li = document.createElement('li');
  li.className = 'row-item';
  li.innerHTML = `
    <div class="ri-main"><span class="ri-name">${escapeHtml(main)}</span><span class="ri-tag">${tag}</span></div>
    <div class="ri-right">${valHtml}
      <button class="edit-btn" title="Editar" data-edit="${editAttr}">✎</button>
      <button class="del-btn" title="Apagar" data-del="${delAttr}">✕</button>
    </div>`;
  return li;
}

function renderItems(listId, emptyId, items, kind) {
  const ul = $(listId); ul.innerHTML = '';
  $(emptyId).classList.toggle('hide', items.length > 0);
  const day = todayDay();
  items.forEach((it) => {
    const fell = clampDay(it.day) <= day;
    const status = kind === 'inc' ? (fell ? '✅ recebido' : '⏳ a receber') : (fell ? '✅ pago' : '⏳ a pagar');
    const pre = kind === 'inc'
      ? `${it.type === 'passiva' ? '🌿 passiva' : '⏱️ ativa'} · dia ${clampDay(it.day)} · ${status}`
      : `${it.cat === 'desejo' ? '🛍️ desejo' : '🏠 necessidade'} · dia ${clampDay(it.day)} · ${status}`;
    const val = `<span class="ri-val ${kind === 'inc' ? '' : 'out'}">${kind === 'inc' ? '' : '−'}${fmt(it.value)}</span>`;
    ul.appendChild(rowItem(it.name, pre, val, `${kind}:${it.id}`, `${kind}:${it.id}`));
  });
}

function renderMovements() {
  const ul = $('moveList'); ul.innerHTML = '';
  const list = [...state.movements].sort((a, b) => (a.date < b.date ? 1 : -1));
  $('moveEmpty').classList.toggle('hide', list.length > 0);
  list.forEach((mv) => {
    const d = mv.date ? new Date(mv.date + 'T00:00:00') : null;
    const dtxt = d ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` : '';
    const val = `<span class="ri-val ${mv.sign > 0 ? 'move-in' : 'move-out'}">${mv.sign > 0 ? '+' : '−'}${fmt(mv.value)}</span>`;
    ul.appendChild(rowItem(mv.name || (mv.sign > 0 ? 'Entrada' : 'Saída'), dtxt, val, `mov:${mv.id}`, `mov:${mv.id}`));
  });
}

function renderAssets() {
  const ul = $('assetList'); ul.innerHTML = '';
  $('assetEmpty').classList.toggle('hide', state.assets.length > 0);
  state.assets.forEach((a) => {
    const val = `<span class="ri-val">${fmt(a.value)}</span>`;
    ul.appendChild(rowItem(a.name, 'ativo', val, `ast:${a.id}`, `ast:${a.id}`));
  });
}

function renderDebts() {
  const ul = $('debtList'); ul.innerHTML = '';
  $('debtEmpty').classList.toggle('hide', state.debts.length > 0);
  const ordered = debtsOrdered();
  ordered.forEach((d, idx) => {
    const tag = (idx === 0 ? '🎯 atacar primeiro · ' : '') + `${num(d.rate)}%/ano`;
    const val = `<span class="ri-val out">−${fmt(d.balance)}</span>`;
    ul.appendChild(rowItem(d.name, tag, val, `dbt:${d.id}`, `dbt:${d.id}`));
  });
  document.querySelectorAll('#debtMethod .seg-btn').forEach((b) => b.classList.toggle('is-active', b.dataset.method === state.debtMethod));
  $('debtMethodHint').textContent = state.debts.length
    ? (state.debtMethod === 'avalanche' ? 'Avalanche: paga primeiro o juro mais alto — poupa mais dinheiro.' : 'Snowball: paga primeiro o menor saldo — vitórias rápidas que motivam.')
    : '';
}

function renderGoals() {
  const wrap = $('goalList'); wrap.innerHTML = '';
  $('goalEmpty').classList.toggle('hide', state.goals.length > 0);
  state.goals.forEach((g) => {
    const pct = num(g.target) > 0 ? Math.min(100, Math.round((num(g.current) / num(g.target)) * 100)) : 0;
    const done = pct >= 100;
    const div = document.createElement('div');
    div.className = 'goal' + (done ? ' done' : '');
    div.innerHTML = `
      <div class="goal-top">
        <span class="goal-name">${done ? '🏆 ' : ''}${escapeHtml(g.name)}</span>
        <span class="goal-vals">${fmt(g.current)} / ${fmt(g.target)} · ${pct}%
          <button class="edit-btn" data-edit="goal:${g.id}">✎</button>
          <button class="del-btn" data-del="goal:${g.id}">✕</button></span>
      </div>
      <div class="passive-bar"><div class="passive-fill" style="width:${pct}%"></div></div>`;
    wrap.appendChild(div);
  });
}

function renderBudget(t) {
  const grid = $('budgetGrid'); grid.innerHTML = '';
  const income = t.incomeMonthly || 0;
  const need = state.expenses.filter((e) => e.cat !== 'desejo').reduce((s, e) => s + num(e.value), 0);
  const want = state.expenses.filter((e) => e.cat === 'desejo').reduce((s, e) => s + num(e.value), 0);
  const save = Math.max(0, income - need - want);
  const rows = [
    ['Necessidades', need, 50, '🏠', 'le'],
    ['Desejos', want, 30, '🛍️', 'le'],
    ['Poupança', save, 20, '🌱', 'ge'],
  ];
  rows.forEach(([name, val, ideal, emoji, dir]) => {
    const pct = income > 0 ? Math.round((val / income) * 100) : 0;
    const ok = dir === 'le' ? pct <= ideal : pct >= ideal;
    const cell = document.createElement('div');
    cell.className = 'budget-cell';
    cell.innerHTML = `
      <div class="bud-top"><span>${emoji} ${name}</span><span class="${ok ? 'ok' : 'warn'}">${pct}% <small>(ideal ${dir === 'le' ? '≤' : '≥'}${ideal}%)</small></span></div>
      <div class="passive-bar"><div class="passive-fill ${ok ? '' : 'warnbar'}" style="width:${Math.min(100, pct)}%"></div></div>
      <small class="muted">${fmt(val)}</small>`;
    grid.appendChild(cell);
  });
}

function renderAdvisor() {
  const a = advise();
  $('advisorStep').textContent = a.step;
  const body = $('advisorBody'); body.innerHTML = '';
  a.lines.forEach(([ic, txt]) => {
    const d = document.createElement('div'); d.className = 'advisor-line';
    d.innerHTML = `<span class="ic">${ic}</span><span>${txt}</span>`; body.appendChild(d);
  });
  if (a.next) {
    const d = document.createElement('div'); d.className = 'advisor-line next';
    d.innerHTML = `<span class="ic">${a.next[0]}</span><span><strong>${a.next[1]}:</strong> ${a.next[2]}</span>`; body.appendChild(d);
  }
  if (a.buckets) { const map = Object.fromEntries(a.buckets); state.buckets.forEach((b) => { if (map[b.id] != null) b.suggest = map[b.id]; }); }
}

function renderBuckets(leftover) {
  const wrap = $('bucketList'); wrap.innerHTML = '';
  const base = leftover > 0 ? leftover : 0; let sum = 0;
  state.buckets.forEach((b) => {
    sum += b.pct;
    const amount = Math.round((base * b.pct) / 100);
    const div = document.createElement('div'); div.className = 'bucket';
    div.innerHTML = `
      <div class="bucket-top">
        <span class="bucket-name">${b.emoji} ${b.name} ${b.suggest != null && b.suggest !== b.pct ? `<small class="muted">(sugerido ${b.suggest}%)</small>` : ''}</span>
        <span class="bucket-amount">${fmt(amount)}/mês · <span class="pct">${b.pct}%</span></span>
      </div>
      <input type="range" min="0" max="100" step="5" value="${b.pct}" data-bucket="${b.id}" />`;
    wrap.appendChild(div);
  });
  $('bucketsSum').textContent = sum + '%';
  $('bucketsSum').style.color = sum === 100 ? 'var(--muted)' : 'var(--out)';
}

/* gráfico SVG do histórico */
let chartMetric = 'net';
function renderChart() {
  const svg = $('chart'); if (!svg) return;
  const keys = Object.keys(state.history).sort();
  const pts = keys.map((k) => ({ k, v: num(state.history[k][chartMetric]) }));
  svg.innerHTML = '';
  if (pts.length < 2) { $('chartHint').textContent = 'Precisas de pelo menos 2 meses de uso para ver a linha. Volta no próximo mês 😉'; return; }
  $('chartHint').textContent = `${pts.length} meses · a mostrar ${({ net: 'património', balance: 'saldo', leftover: 'sobra' })[chartMetric]}.`;
  const W = 600, H = 220, pad = 24;
  const vals = pts.map((p) => p.v);
  const min = Math.min(...vals, 0), max = Math.max(...vals, 1);
  const x = (i) => pad + (i * (W - 2 * pad)) / (pts.length - 1);
  const y = (v) => H - pad - ((v - min) / (max - min || 1)) * (H - 2 * pad);
  let d = '';
  pts.forEach((p, i) => { d += (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(p.v).toFixed(1) + ' '; });
  const area = d + `L${x(pts.length - 1).toFixed(1)},${H - pad} L${x(0).toFixed(1)},${H - pad} Z`;
  svg.insertAdjacentHTML('beforeend', `<path d="${area}" fill="rgba(127,209,185,0.14)"/>`);
  svg.insertAdjacentHTML('beforeend', `<path d="${d}" fill="none" stroke="#7fd1b9" stroke-width="2.5" stroke-linejoin="round"/>`);
  pts.forEach((p, i) => svg.insertAdjacentHTML('beforeend', `<circle cx="${x(i).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="3" fill="#e8d2a0"/>`));
}

/* simulador de juros compostos */
function renderSimulator() {
  const monthly = num($('simMonthly').value);
  const rate = num($('simRate').value) / 100;
  const years = Math.max(1, num($('simYears').value));
  const start = num($('simStart').value);
  const months = years * 12; const r = rate / 12;
  let bal = start;
  for (let i = 0; i < months; i++) bal = bal * (1 + r) + monthly;
  const invested = start + monthly * months;
  const interest = bal - invested;
  $('simInvested').textContent = fmt(invested);
  $('simInterest').textContent = fmt(interest);
  $('simTotal').textContent = fmt(bal);
}

function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

/* ============================================================
   MODAIS / EVENTOS
   ============================================================ */
function openModal(id) { $(id).hidden = false; }
function closeModal(id) { $(id).hidden = true; }

/* item (renda/gasto) — com edição */
let editItem = null; // { kind, id } ou null
function openItem(kind, existing) {
  editItem = existing ? { kind, id: existing.id } : null;
  $('itemModalTitle').textContent = (existing ? 'Editar ' : (kind === 'inc' ? 'Nova fonte de renda' : 'Novo gasto')) + (existing ? (kind === 'inc' ? ' renda' : ' gasto') : '');
  $('itemName').value = existing?.name || '';
  $('itemValue').value = existing?.value || '';
  $('itemDay').value = existing?.day || '';
  $('typeField').style.display = kind === 'inc' ? '' : 'none';
  $('catField').style.display = kind === 'exp' ? '' : 'none';
  const type = existing?.type || 'ativa';
  const cat = existing?.cat || 'necessidade';
  document.querySelectorAll('#itemModal [data-type]').forEach((b) => b.classList.toggle('is-active', b.dataset.type === type));
  document.querySelectorAll('#itemModal [data-cat]').forEach((b) => b.classList.toggle('is-active', b.dataset.cat === cat));
  openModal('itemModal'); $('itemName').focus();
  editItem = editItem || { kind, id: null };
}
$('addIncomeBtn').onclick = () => openItem('inc');
$('addExpenseBtn').onclick = () => openItem('exp');
$('itemCancel').onclick = () => closeModal('itemModal');
document.querySelectorAll('#itemModal [data-type]').forEach((b) => b.onclick = () => {
  document.querySelectorAll('#itemModal [data-type]').forEach((x) => x.classList.toggle('is-active', x === b));
});
document.querySelectorAll('#itemModal [data-cat]').forEach((b) => b.onclick = () => {
  document.querySelectorAll('#itemModal [data-cat]').forEach((x) => x.classList.toggle('is-active', x === b));
});
$('itemSave').onclick = () => {
  const name = $('itemName').value.trim();
  const value = num($('itemValue').value);
  if (!name || value <= 0) { $('itemName').focus(); return; }
  const kind = editItem.kind;
  const day = clampDay($('itemDay').value || 1);
  const arr = kind === 'inc' ? state.incomes : state.expenses;
  const base = { name, value, day };
  if (kind === 'inc') base.type = document.querySelector('#itemModal [data-type].is-active').dataset.type;
  else base.cat = document.querySelector('#itemModal [data-cat].is-active').dataset.cat;
  if (editItem.id) { const it = arr.find((x) => x.id === editItem.id); Object.assign(it, base); }
  else arr.push(Object.assign({ id: Date.now().toString(36) }, base));
  closeModal('itemModal'); save();
};

/* movimento — com edição */
let editMove = null;
$('addMoveBtn').onclick = () => openMove(null);
function openMove(existing) {
  editMove = existing ? existing.id : null;
  $('moveModalTitle').textContent = existing ? 'Editar movimento' : 'Lançar movimento';
  $('moveName').value = existing?.name || '';
  $('moveValue').value = existing?.value || '';
  $('moveDate').value = existing?.date || new Date().toISOString().slice(0, 10);
  const sign = existing ? (existing.sign > 0 ? 'in' : 'out') : 'in';
  document.querySelectorAll('#moveModal [data-move]').forEach((b) => b.classList.toggle('is-active', b.dataset.move === sign));
  openModal('moveModal'); $('moveName').focus();
}
$('moveCancel').onclick = () => closeModal('moveModal');
document.querySelectorAll('#moveModal [data-move]').forEach((b) => b.onclick = () => {
  document.querySelectorAll('#moveModal [data-move]').forEach((x) => x.classList.toggle('is-active', x === b));
});
$('moveSave').onclick = () => {
  const value = num($('moveValue').value);
  if (value <= 0) { $('moveValue').focus(); return; }
  const sign = document.querySelector('#moveModal [data-move].is-active').dataset.move === 'in' ? 1 : -1;
  const base = { name: $('moveName').value.trim(), value, sign, date: $('moveDate').value || new Date().toISOString().slice(0, 10) };
  if (editMove) { const mv = state.movements.find((x) => x.id === editMove); Object.assign(mv, base); }
  else state.movements.push(Object.assign({ id: Date.now().toString(36) }, base));
  closeModal('moveModal'); save();
};

/* ativo */
let editAsset = null;
$('addAssetBtn').onclick = () => openAsset(null);
function openAsset(ex) {
  editAsset = ex ? ex.id : null;
  $('assetModalTitle').textContent = ex ? 'Editar ativo' : 'Novo ativo';
  $('assetName').value = ex?.name || ''; $('assetValue').value = ex?.value || '';
  openModal('assetModal'); $('assetName').focus();
}
$('assetCancel').onclick = () => closeModal('assetModal');
$('assetSave').onclick = () => {
  const name = $('assetName').value.trim(); const value = num($('assetValue').value);
  if (!name || value <= 0) { $('assetName').focus(); return; }
  if (editAsset) { const a = state.assets.find((x) => x.id === editAsset); a.name = name; a.value = value; }
  else state.assets.push({ id: Date.now().toString(36), name, value });
  closeModal('assetModal'); save();
};

/* dívida */
let editDebt = null;
$('addDebtBtn').onclick = () => openDebt(null);
function openDebt(ex) {
  editDebt = ex ? ex.id : null;
  $('debtModalTitle').textContent = ex ? 'Editar dívida' : 'Nova dívida';
  $('debtName').value = ex?.name || ''; $('debtBalance').value = ex?.balance || ''; $('debtRateIn').value = ex?.rate || '';
  openModal('debtModal'); $('debtName').focus();
}
$('debtCancel').onclick = () => closeModal('debtModal');
$('debtSave').onclick = () => {
  const name = $('debtName').value.trim(); const balance = num($('debtBalance').value); const rate = num($('debtRateIn').value);
  if (!name || balance <= 0) { $('debtName').focus(); return; }
  if (editDebt) { const d = state.debts.find((x) => x.id === editDebt); Object.assign(d, { name, balance, rate }); }
  else state.debts.push({ id: Date.now().toString(36), name, balance, rate });
  closeModal('debtModal'); save();
};
document.querySelectorAll('#debtMethod .seg-btn').forEach((b) => b.onclick = () => { state.debtMethod = b.dataset.method; save(); });

/* meta */
let editGoal = null;
$('addGoalBtn').onclick = () => openGoal(null);
function openGoal(ex) {
  editGoal = ex ? ex.id : null;
  $('goalModalTitle').textContent = ex ? 'Editar meta' : 'Nova meta';
  $('goalName').value = ex?.name || ''; $('goalTarget').value = ex?.target || ''; $('goalCurrent').value = ex?.current || '';
  openModal('goalModal'); $('goalName').focus();
}
$('goalCancel').onclick = () => closeModal('goalModal');
$('goalSave').onclick = () => {
  const name = $('goalName').value.trim(); const target = num($('goalTarget').value); const current = num($('goalCurrent').value);
  if (!name || target <= 0) { $('goalName').focus(); return; }
  if (editGoal) { const g = state.goals.find((x) => x.id === editGoal); Object.assign(g, { name, target, current }); }
  else state.goals.push({ id: Date.now().toString(36), name, target, current });
  closeModal('goalModal'); save();
};

/* editar/apagar (delegação) */
document.addEventListener('click', (e) => {
  const ed = e.target.closest('[data-edit]');
  if (ed) {
    const [k, id] = ed.dataset.edit.split(':');
    if (k === 'inc') openItem('inc', state.incomes.find((x) => x.id === id));
    else if (k === 'exp') openItem('exp', state.expenses.find((x) => x.id === id));
    else if (k === 'mov') openMove(state.movements.find((x) => x.id === id));
    else if (k === 'ast') openAsset(state.assets.find((x) => x.id === id));
    else if (k === 'dbt') openDebt(state.debts.find((x) => x.id === id));
    else if (k === 'goal') openGoal(state.goals.find((x) => x.id === id));
    return;
  }
  const del = e.target.closest('[data-del]');
  if (!del) return;
  const [k, id] = del.dataset.del.split(':');
  const map = { inc: 'incomes', exp: 'expenses', mov: 'movements', ast: 'assets', dbt: 'debts', goal: 'goals' };
  if (map[k]) state[map[k]] = state[map[k]].filter((x) => x.id !== id);
  save();
});

/* inputs diretos */
['saldoBase', 'reserveHave'].forEach((id) => {
  const el = $(id); el.value = state[id] || '';
  el.addEventListener('input', () => { state[id] = num(el.value); save(); });
});
$('reserveMonths').value = String(state.reserveMonths || 3);
$('reserveMonths').addEventListener('change', () => { state.reserveMonths = num($('reserveMonths').value); save(); });

/* baldes */
document.addEventListener('input', (e) => {
  const r = e.target.closest('[data-bucket]'); if (!r) return;
  const b = state.buckets.find((x) => x.id === r.dataset.bucket); if (b) { b.pct = num(r.value); save(); }
});

/* gráfico toggle */
document.querySelectorAll('#chartToggle .seg-btn').forEach((b) => b.onclick = () => {
  chartMetric = b.dataset.metric;
  document.querySelectorAll('#chartToggle .seg-btn').forEach((x) => x.classList.toggle('is-active', x === b));
  renderChart();
});

/* simulador (recalcula ao mexer) */
['simMonthly', 'simRate', 'simYears', 'simStart'].forEach((id) => $(id).addEventListener('input', renderSimulator));

/* exportar / importar / reset */
$('exportBtn').onclick = () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `norte-backup-${monthKey()}.json`;
  a.click(); URL.revokeObjectURL(a.href);
};
$('importBtn').onclick = () => $('importFile').click();
$('importFile').onchange = (e) => {
  const f = e.target.files[0]; if (!f) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      if (!data || typeof data !== 'object') throw new Error();
      state = Object.assign(structuredClone(DEFAULT), data);
      save();
      alert('Dados importados com sucesso.');
    } catch { alert('Ficheiro inválido.'); }
  };
  reader.readAsText(f);
};
$('resetBtn').onclick = () => {
  if (confirm('Apagar TODOS os dados deste dispositivo? Esta ação não pode ser desfeita.')) {
    localStorage.removeItem(STORE_KEY); state = structuredClone(DEFAULT); save();
  }
};

/* ============================================================
   IA via API (opcional)
   ============================================================ */
function aiCfg() { try { return JSON.parse(localStorage.getItem(AI_KEY)) || {}; } catch { return {}; } }
$('openSettings').onclick = () => {
  const c = aiCfg();
  $('aiBaseUrl').value = c.baseUrl || 'https://api.openai.com/v1';
  $('aiModel').value = c.model || 'gpt-4o-mini';
  $('aiKey').value = c.key || '';
  $('aiStatus').textContent = c.key ? '✅ IA configurada.' : 'IA ainda não configurada (o app funciona sem ela).';
  openModal('settingsModal');
};
$('settingsClose').onclick = () => closeModal('settingsModal');
$('settingsSave').onclick = () => {
  const cfg = { baseUrl: $('aiBaseUrl').value.trim(), model: $('aiModel').value.trim(), key: $('aiKey').value.trim() };
  localStorage.setItem(AI_KEY, JSON.stringify(cfg));
  $('aiStatus').textContent = cfg.key ? '✅ Guardado.' : 'Guardado (sem chave).';
  closeModal('settingsModal');
};
$('askAiBtn').onclick = () => {
  const c = aiCfg(); $('chatLog').innerHTML = '';
  addMsg('sys', c.key ? 'Pergunta o que quiseres sobre as tuas finanças. (Educação financeira, não recomendação de investimento.)'
    : 'Para conversar com a IA, configura a tua chave em ⚙ Definições. O conselheiro de regras já funciona sem isso.');
  openModal('chatModal'); $('chatText').focus();
};
$('chatClose').onclick = () => closeModal('chatModal');
function addMsg(role, text) {
  const d = document.createElement('div'); d.className = 'msg ' + role; d.textContent = text;
  $('chatLog').appendChild(d); $('chatLog').scrollTop = $('chatLog').scrollHeight; return d;
}
function financialContext() {
  const t = totals(); const m = monthView(); const a = advise();
  const top = debtsOrdered()[0];
  return [
    `Hoje dia ${m.day}/${m.dim} (${monthLabel()}), faltam ${m.remaining} dias.`,
    `CVE. Renda ${fmt(t.incomeMonthly)} (passiva ${t.passivePct}%). Gastos ${fmt(t.expenseMonthly)}. Sobra ${fmt(t.leftover)} (poupança ${t.savingsRate}%).`,
    `Património ${fmt(t.netWorth)} = saldo ${fmt(t.balance)} + ativos ${fmt(t.assetsTotal)} + reserva ${fmt(state.reserveHave)} − dívidas ${fmt(t.debtsTotal)}.`,
    `Este mês recebido ${fmt(m.recebido)}, a receber ${fmt(m.aReceber)}; pago ${fmt(m.pago)}, a pagar ${fmt(m.aPagar)}; projeção ${fmt(m.projetado)}.`,
    top ? `Dívida a atacar (${state.debtMethod}): ${top.name} ${fmt(top.balance)} a ${num(top.rate)}%.` : 'Sem dívidas.',
    `Reserva alvo ${state.reserveMonths} meses. Degrau: ${a.step}.`,
  ].join(' ');
}
const SYSTEM_PROMPT =
  'És o "Norte", conselheiro de educação financeira pessoal que raciocina como um contabilista atento ao calendário e ao património. ' +
  'Português simples, caloroso e direto. Tens em conta a data, o mês corrente e o património líquido. ' +
  'Princípios por ordem: 1) gastar menos do que se ganha; 2) pagar-se primeiro; 3) reserva (3-6 meses) antes de investir; ' +
  '4) eliminar dívida cara (avalanche/snowball) primeiro; 5) juros compostos + tempo; 6) diversificar; 7) aumentar renda passiva. ' +
  'Passos concretos e pequenos. NUNCA recomendas ativos/produtos específicos nem prometes retornos. É educação, não recomendação licenciada.';
$('chatForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('chatText').value.trim(); if (!text) return;
  const c = aiCfg(); addMsg('user', text); $('chatText').value = '';
  if (!c.key) { addMsg('sys', 'Sem chave de API. Vai a ⚙ Definições para ligar a IA.'); return; }
  const thinking = addMsg('ai', '…');
  try {
    const res = await fetch((c.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '') + '/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + c.key },
      body: JSON.stringify({ model: c.model || 'gpt-4o-mini', temperature: 0.5, messages: [
        { role: 'system', content: SYSTEM_PROMPT + '\n\nContexto: ' + financialContext() },
        { role: 'user', content: text },
      ] }),
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    thinking.textContent = data.choices?.[0]?.message?.content?.trim() || 'Sem resposta.';
  } catch (err) {
    thinking.className = 'msg sys';
    thinking.textContent = '⚠️ Não consegui falar com a IA (' + err.message + '). Verifica a chave/modelo em ⚙ Definições.';
  }
  $('chatLog').scrollTop = $('chatLog').scrollHeight;
});

document.querySelectorAll('.modal').forEach((m) => m.addEventListener('click', (e) => { if (e.target === m) m.hidden = true; }));

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}

render();
