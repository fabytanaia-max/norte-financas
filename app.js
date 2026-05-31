/* ============================================================
   NORTE · App pessoal de finanças (local, privado)
   Consciente da DATA: calcula como um contabilista olhando para hoje.
   Dados só no dispositivo (localStorage). Moeda: CVE.
   ============================================================ */

const STORE_KEY = 'norte_financas_v2';
const AI_KEY = 'norte_ai_cfg_v1';

const DEFAULT = {
  saldoBase: 0,
  incomes: [],   // { id, name, value, freq:'mensal|unica', type:'ativa|passiva', day:1-31 }
  expenses: [],  // { id, name, value, freq, day }
  movements: [], // { id, name, value, sign:+1|-1, date:'YYYY-MM-DD' }
  reserveHave: 0,
  reserveGoal: 0,
  debtTotal: 0,
  debtRate: 0,
  buckets: [
    { id: 'reserva', name: 'Reserva', emoji: '🛡️', pct: 40 },
    { id: 'divida', name: 'Eliminar dívida', emoji: '🔥', pct: 20 },
    { id: 'investir', name: 'Investir', emoji: '🌱', pct: 30 },
    { id: 'crescer', name: 'Crescer renda', emoji: '🚀', pct: 10 },
  ],
};

let state = load();

function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) {
      // migração leve da v1, se existir
      const old = localStorage.getItem('norte_financas_v1');
      if (old) return Object.assign(structuredClone(DEFAULT), JSON.parse(old));
      return structuredClone(DEFAULT);
    }
    return Object.assign(structuredClone(DEFAULT), JSON.parse(raw));
  } catch { return structuredClone(DEFAULT); }
}
function save() { localStorage.setItem(STORE_KEY, JSON.stringify(state)); render(); }

/* ---------- Datas ---------- */
const NOW = () => new Date();
const todayDay = () => NOW().getDate();
const daysInMonth = () => { const d = NOW(); return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); };
const MONTH_NAMES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
function monthLabel() { const d = NOW(); return `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`; }
function inThisMonth(iso) {
  if (!iso) return false;
  const d = new Date(iso + 'T00:00:00'); const n = NOW();
  return d.getMonth() === n.getMonth() && d.getFullYear() === n.getFullYear();
}

/* ---------- Moeda CVE: 1234567 -> "12.345$00" ---------- */
function fmt(n) {
  const v = Math.round(Number(n) || 0);
  const s = Math.abs(v).toLocaleString('pt-PT').replace(/\s|,/g, '.');
  return (v < 0 ? '-' : '') + s + '$00';
}
const mval = (it) => Number(it.value) || 0;

/* ============================================================
   CÁLCULOS
   ============================================================ */
function totals() {
  const incomeMonthly = state.incomes.reduce((s, i) => s + mval(i), 0);
  const passiveMonthly = state.incomes.filter((i) => i.type === 'passiva').reduce((s, i) => s + mval(i), 0);
  const expenseMonthly = state.expenses.reduce((s, e) => s + mval(e), 0);
  const leftover = incomeMonthly - expenseMonthly;
  const passivePct = incomeMonthly > 0 ? Math.round((passiveMonthly / incomeMonthly) * 100) : 0;

  // Saldo real = saldo de partida + soma dos movimentos (com data)
  const movNet = state.movements.reduce((s, m) => s + m.sign * (Number(m.value) || 0), 0);
  const balance = (Number(state.saldoBase) || 0) + movNet;

  return { incomeMonthly, passiveMonthly, expenseMonthly, leftover, passivePct, balance };
}

/* Visão "como contabilista" do mês corrente, olhando para o dia de hoje */
function monthView() {
  const day = todayDay();
  const dim = daysInMonth();
  const remaining = dim - day;

  // Itens fixos: já "caíram" se o dia deles <= hoje
  let recebidoFix = 0, aReceber = 0, pagoFix = 0, aPagar = 0;
  state.incomes.forEach((i) => {
    const d = clampDay(i.day);
    if (d <= day) recebidoFix += mval(i); else aReceber += mval(i);
  });
  state.expenses.forEach((e) => {
    const d = clampDay(e.day);
    if (d <= day) pagoFix += mval(e); else aPagar += mval(e);
  });

  // Movimentos reais lançados este mês
  let movIn = 0, movOut = 0;
  state.movements.filter((m) => inThisMonth(m.date)).forEach((m) => {
    if (m.sign > 0) movIn += Number(m.value) || 0; else movOut += Number(m.value) || 0;
  });

  const recebido = recebidoFix + movIn;
  const pago = pagoFix + movOut;
  const t = totals();
  // Projeção fim do mês = saldo atual + o que ainda falta entrar - o que ainda falta sair
  const projetado = t.balance + aReceber - aPagar;

  return { day, dim, remaining, recebido, pago, aReceber, aPagar, movIn, movOut, projetado };
}
function clampDay(d) { d = parseInt(d, 10); if (!d || d < 1) return 1; if (d > 31) return 31; return d; }

/* ============================================================
   CONSELHEIRO — motor de regras + noção de calendário
   ============================================================ */
function advise() {
  const t = totals();
  const m = monthView();
  const reserveHave = Number(state.reserveHave) || 0;
  const debt = Number(state.debtTotal) || 0;
  const debtRate = Number(state.debtRate) || 0;
  const out = { step: '', lines: [], buckets: null };

  // Linha de calendário (sempre que houver renda) — o "contabilista"
  const calLine = () => {
    if (m.aReceber > 0 || m.aPagar > 0) {
      out.lines.push(['🗓️', `Estamos a ${m.day}/${m.dim}. Este mês já entraram <strong>${fmt(m.recebido)}</strong> e saíram <strong>${fmt(m.pago)}</strong>. Ainda faltam <strong>${fmt(m.aReceber)}</strong> a receber e <strong>${fmt(m.aPagar)}</strong> a pagar (${m.remaining} dias).`]);
    }
  };

  if (t.incomeMonthly === 0 && state.movements.length === 0) {
    out.step = 'Começo';
    out.lines.push(['👋', 'Adiciona as tuas <strong>fontes de renda</strong> (com o dia do mês) e os <strong>gastos fixos</strong>. Assim posso acompanhar o teu mês como um contabilista.']);
    out.next = ['🎯', 'Próximo passo', 'Regista 1 fonte de renda com o dia em que cai, e os teus gastos.'];
    return out;
  }

  if (t.leftover < 0) {
    out.step = '1 · Estabilizar';
    calLine();
    out.lines.push(['🚨', `Pelo teu padrão mensal, gastas <strong>${fmt(-t.leftover)}/mês</strong> a mais do que ganhas. É o único fogo a apagar agora.`]);
    out.next = ['🎯', 'Próximo passo', 'Corta o maior gasto não essencial ou cria uma renda extra até a sobra ficar positiva.'];
    out.buckets = [['divida', 0], ['reserva', 100], ['investir', 0], ['crescer', 0]];
    return out;
  }

  // Alertas de calendário (contas a vencer / projeção apertada)
  if (m.aPagar > 0 && m.projetado < m.aPagar) {
    out.step = '⚠️ Atenção ao mês';
    calLine();
    out.lines.push(['🧮', `Cuidado: ainda tens <strong>${fmt(m.aPagar)}</strong> a pagar e a projeção de fim de mês (${fmt(m.projetado)}) está apertada. Garante liquidez antes de investir o que sobra.`]);
    out.next = ['🎯', 'Próximo passo', 'Segura gastos não essenciais até as contas do mês estarem cobertas.'];
    return out;
  }

  const oneMonth = t.expenseMonthly || t.incomeMonthly * 0.5;
  if (reserveHave < oneMonth) {
    out.step = '2 · Reserva';
    calLine();
    out.lines.push(['✅', `Sobram <strong>${fmt(t.leftover)}/mês</strong>. Primeiro: <strong>paga-te primeiro</strong>.`]);
    out.lines.push(['🛡️', `Constrói um colchão de 1 mês de gastos (${fmt(oneMonth)}) antes de investir.`]);
    out.next = ['🎯', 'Próximo passo', `Assim que a renda cair este mês, separa para a reserva até ${fmt(oneMonth)}.`];
    out.buckets = [['reserva', 70], ['divida', debt > 0 ? 30 : 0], ['investir', debt > 0 ? 0 : 30], ['crescer', 0]];
    return out;
  }

  if (debt > 0 && debtRate >= 10) {
    out.step = '3 · Dívida';
    calLine();
    out.lines.push(['🔥', `Dívida de <strong>${fmt(debt)}</strong> a <strong>${debtRate}%</strong>: pagá-la é um retorno garantido de ${debtRate}%.`]);
    out.next = ['🎯', 'Próximo passo', 'Ataca a dívida cara mantendo a reserva. Elimina a de juro mais alto primeiro.'];
    out.buckets = [['divida', 70], ['reserva', 10], ['investir', 20], ['crescer', 0]];
    return out;
  }

  const threeMonths = t.expenseMonthly * 3;
  if (reserveHave < threeMonths) {
    out.step = '4 · Investir';
    calLine();
    out.lines.push(['🌱', 'Sem dívida cara e com colchão iniciado. Reforça a reserva até 3 meses e investe com constância.']);
    out.lines.push(['📈', '<strong>Pouco e constante + tempo</strong> vence muito de uma vez. Os juros compostos são o motor.']);
    out.next = ['🎯', 'Próximo passo', `Leva a reserva até ${fmt(threeMonths)} e investe uma parte fixa todo mês — de preferência no dia em que a renda cai.`];
    out.buckets = [['reserva', 30], ['investir', 50], ['crescer', 20], ['divida', 0]];
    return out;
  }

  out.step = '5 · Multiplicar';
  calLine();
  out.lines.push(['🏆', 'Base sólida: sobra positiva, reserva de 3 meses e sem dívida cara.']);
  out.lines.push(['🧩', `A tua renda passiva é <strong>${t.passivePct}%</strong> do total. O caminho é aumentar esta fatia.`]);
  out.lines.push(['🛡️', 'Diversifica: nunca concentres tudo num só lugar.']);
  out.next = ['🎯', 'Próximo passo', t.passivePct < 30
    ? 'Investe para criar novas fontes de renda passiva e diversifica.'
    : 'Mantém o ritmo, diversifica e reinveste. Deixa os juros compostos trabalharem.'];
  out.buckets = [['investir', 55], ['crescer', 30], ['reserva', 15], ['divida', 0]];
  return out;
}

/* ============================================================
   RENDER
   ============================================================ */
const $ = (id) => document.getElementById(id);

function render() {
  const t = totals();
  $('balanceTotal').textContent = fmt(t.balance);
  $('flowIn').textContent = fmt(t.incomeMonthly);
  $('flowOut').textContent = fmt(t.expenseMonthly);
  $('flowLeft').textContent = fmt(t.leftover);
  $('passiveFill').style.width = t.passivePct + '%';
  $('passiveLabel').textContent = `Renda passiva: ${t.passivePct}% · ativa: ${100 - t.passivePct}%`;

  // Este mês
  const m = monthView();
  $('monthLabel').textContent = `${monthLabel()} · dia ${m.day}`;
  $('mRecebido').textContent = fmt(m.recebido);
  $('mAReceber').textContent = `a receber: ${fmt(m.aReceber)}`;
  $('mPago').textContent = fmt(m.pago);
  $('mAPagar').textContent = `a pagar: ${fmt(m.aPagar)}`;
  $('mProjetado').textContent = fmt(m.projetado);
  $('mDiasRestantes').textContent = `${m.remaining} dias até ao fim do mês`;
  $('monthProgress').style.width = Math.round((m.day / m.dim) * 100) + '%';
  $('monthHint').textContent = m.aReceber > 0 || m.aPagar > 0
    ? `Faltam ${fmt(m.aReceber)} a entrar e ${fmt(m.aPagar)} a sair este mês.`
    : 'Tudo o que era previsto para este mês já foi movimentado.';

  renderItems('incomeList', 'incomeEmpty', state.incomes, 'inc');
  renderItems('expenseList', 'expenseEmpty', state.expenses, 'exp');
  renderMovements();

  const goal = Number(state.reserveGoal) || 0;
  const have = Number(state.reserveHave) || 0;
  const rpct = goal > 0 ? Math.min(100, Math.round((have / goal) * 100)) : 0;
  $('reserveFill').style.width = rpct + '%';
  $('reserveLabel').textContent = goal > 0 ? `${fmt(have)} de ${fmt(goal)} (${rpct}%)` : 'Define uma meta de reserva.';
  $('debtLabel').textContent = (Number(state.debtTotal) || 0) > 0
    ? `${fmt(state.debtTotal)} a ${Number(state.debtRate) || 0}% — prioridade se ≥ 10%.`
    : 'Sem dívida registada. 👍';

  renderAdvisor();
  renderBuckets(t.leftover);
}

function renderItems(listId, emptyId, items, kind) {
  const ul = $(listId); ul.innerHTML = '';
  $(emptyId).classList.toggle('hide', items.length > 0);
  const day = todayDay();
  items.forEach((it) => {
    const li = document.createElement('li');
    li.className = 'row-item';
    const dtxt = it.day ? `dia ${clampDay(it.day)}` : 'mensal';
    let status = '';
    if (it.day) {
      const fell = clampDay(it.day) <= day;
      status = kind === 'inc'
        ? (fell ? ' · ✅ recebido' : ' · ⏳ a receber')
        : (fell ? ' · ✅ pago' : ' · ⏳ a pagar');
    }
    const typeTag = kind === 'inc' ? `${it.type === 'passiva' ? '🌿 passiva' : '⏱️ ativa'} · ` : '';
    li.innerHTML = `
      <div class="ri-main"><span class="ri-name">${escapeHtml(it.name)}</span>
        <span class="ri-tag ${it.type || ''}">${typeTag}${dtxt}${status}</span></div>
      <div class="ri-right">
        <span class="ri-val ${kind === 'inc' ? '' : 'out'}">${kind === 'inc' ? '' : '−'}${fmt(it.value)}</span>
        <button class="del-btn" title="Apagar" data-del="${kind}:${it.id}">✕</button>
      </div>`;
    ul.appendChild(li);
  });
}

function renderMovements() {
  const ul = $('moveList'); ul.innerHTML = '';
  const list = [...state.movements].sort((a, b) => (a.date < b.date ? 1 : -1));
  $('moveEmpty').classList.toggle('hide', list.length > 0);
  list.forEach((mv) => {
    const li = document.createElement('li');
    li.className = 'row-item';
    const d = mv.date ? new Date(mv.date + 'T00:00:00') : null;
    const dtxt = d ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` : '';
    li.innerHTML = `
      <div class="ri-main"><span class="ri-name">${escapeHtml(mv.name || (mv.sign > 0 ? 'Entrada' : 'Saída'))}</span>
        <span class="ri-tag">${dtxt}</span></div>
      <div class="ri-right">
        <span class="ri-val ${mv.sign > 0 ? 'move-in' : 'move-out'}">${mv.sign > 0 ? '+' : '−'}${fmt(mv.value)}</span>
        <button class="del-btn" title="Apagar" data-del="mov:${mv.id}">✕</button>
      </div>`;
    ul.appendChild(li);
  });
}

function renderAdvisor() {
  const a = advise();
  $('advisorStep').textContent = a.step;
  const body = $('advisorBody'); body.innerHTML = '';
  a.lines.forEach(([ic, txt]) => {
    const d = document.createElement('div');
    d.className = 'advisor-line';
    d.innerHTML = `<span class="ic">${ic}</span><span>${txt}</span>`;
    body.appendChild(d);
  });
  if (a.next) {
    const d = document.createElement('div');
    d.className = 'advisor-line next';
    d.innerHTML = `<span class="ic">${a.next[0]}</span><span><strong>${a.next[1]}:</strong> ${a.next[2]}</span>`;
    body.appendChild(d);
  }
  if (a.buckets) {
    const map = Object.fromEntries(a.buckets);
    state.buckets.forEach((b) => { if (map[b.id] != null) b.suggest = map[b.id]; });
  }
}

function renderBuckets(leftover) {
  const wrap = $('bucketList'); wrap.innerHTML = '';
  const base = leftover > 0 ? leftover : 0;
  let sum = 0;
  state.buckets.forEach((b) => {
    sum += b.pct;
    const amount = Math.round((base * b.pct) / 100);
    const div = document.createElement('div');
    div.className = 'bucket';
    div.innerHTML = `
      <div class="bucket-top">
        <span class="bucket-name">${b.emoji} ${b.name}
          ${b.suggest != null && b.suggest !== b.pct ? `<small class="muted">(sugerido ${b.suggest}%)</small>` : ''}
        </span>
        <span class="bucket-amount">${fmt(amount)}/mês · <span class="pct">${b.pct}%</span></span>
      </div>
      <input type="range" min="0" max="100" step="5" value="${b.pct}" data-bucket="${b.id}" />`;
    wrap.appendChild(div);
  });
  $('bucketsSum').textContent = sum + '%';
  $('bucketsSum').style.color = sum === 100 ? 'var(--muted)' : 'var(--out)';
}

function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

/* ============================================================
   EVENTOS / UI — item (renda/gasto)
   ============================================================ */
let editing = { kind: null, type: 'ativa' };

function openItem(kind) {
  editing = { kind, type: 'ativa' };
  $('itemModalTitle').textContent = kind === 'inc' ? 'Nova fonte de renda' : 'Novo gasto fixo';
  $('itemName').value = ''; $('itemValue').value = ''; $('itemDay').value = '';
  $('typeField').style.display = kind === 'inc' ? '' : 'none';
  document.querySelectorAll('#itemModal .seg-btn').forEach((b) => b.classList.toggle('is-active', b.dataset.type === 'ativa'));
  $('itemModal').hidden = false;
  $('itemName').focus();
}

$('addIncomeBtn').onclick = () => openItem('inc');
$('addExpenseBtn').onclick = () => openItem('exp');
$('itemCancel').onclick = () => ($('itemModal').hidden = true);
document.querySelectorAll('#itemModal .seg-btn').forEach((b) => b.onclick = () => {
  editing.type = b.dataset.type;
  document.querySelectorAll('#itemModal .seg-btn').forEach((x) => x.classList.toggle('is-active', x === b));
});

$('itemSave').onclick = () => {
  const name = $('itemName').value.trim();
  const value = Number($('itemValue').value) || 0;
  if (!name || value <= 0) { $('itemName').focus(); return; }
  const item = { id: Date.now().toString(36), name, value, freq: 'mensal', day: clampDay($('itemDay').value || 1) };
  if (editing.kind === 'inc') { item.type = editing.type; state.incomes.push(item); }
  else state.expenses.push(item);
  $('itemModal').hidden = true;
  save();
};

/* ---------- Movimentos ---------- */
let moveSign = 1;
$('addMoveBtn').onclick = () => {
  moveSign = 1;
  $('moveName').value = ''; $('moveValue').value = '';
  $('moveDate').value = new Date().toISOString().slice(0, 10);
  document.querySelectorAll('#moveModal .seg-btn').forEach((b) => b.classList.toggle('is-active', b.dataset.move === 'in'));
  $('moveModal').hidden = false;
  $('moveName').focus();
};
$('moveCancel').onclick = () => ($('moveModal').hidden = true);
document.querySelectorAll('#moveModal .seg-btn').forEach((b) => b.onclick = () => {
  moveSign = b.dataset.move === 'in' ? 1 : -1;
  document.querySelectorAll('#moveModal .seg-btn').forEach((x) => x.classList.toggle('is-active', x === b));
});
$('moveSave').onclick = () => {
  const value = Number($('moveValue').value) || 0;
  if (value <= 0) { $('moveValue').focus(); return; }
  state.movements.push({
    id: Date.now().toString(36),
    name: $('moveName').value.trim(),
    value, sign: moveSign,
    date: $('moveDate').value || new Date().toISOString().slice(0, 10),
  });
  $('moveModal').hidden = true;
  save();
};

// apagar (itens e movimentos)
document.addEventListener('click', (e) => {
  const del = e.target.closest('[data-del]');
  if (!del) return;
  const [kind, id] = del.dataset.del.split(':');
  if (kind === 'inc') state.incomes = state.incomes.filter((i) => i.id !== id);
  else if (kind === 'exp') state.expenses = state.expenses.filter((i) => i.id !== id);
  else if (kind === 'mov') state.movements = state.movements.filter((i) => i.id !== id);
  save();
});

// inputs numéricos diretos
['saldoBase', 'reserveHave', 'reserveGoal', 'debtTotal', 'debtRate'].forEach((id) => {
  const el = $(id);
  el.value = state[id] || '';
  el.addEventListener('input', () => { state[id] = Number(el.value) || 0; save(); });
});

// baldes
document.addEventListener('input', (e) => {
  const r = e.target.closest('[data-bucket]');
  if (!r) return;
  const b = state.buckets.find((x) => x.id === r.dataset.bucket);
  if (b) { b.pct = Number(r.value); save(); }
});

$('resetBtn').onclick = () => {
  if (confirm('Apagar TODOS os dados deste dispositivo? Esta ação não pode ser desfeita.')) {
    localStorage.removeItem(STORE_KEY);
    state = structuredClone(DEFAULT); save();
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
  $('settingsModal').hidden = false;
};
$('settingsClose').onclick = () => ($('settingsModal').hidden = true);
$('settingsSave').onclick = () => {
  const cfg = { baseUrl: $('aiBaseUrl').value.trim(), model: $('aiModel').value.trim(), key: $('aiKey').value.trim() };
  localStorage.setItem(AI_KEY, JSON.stringify(cfg));
  $('aiStatus').textContent = cfg.key ? '✅ Guardado.' : 'Guardado (sem chave).';
  $('settingsModal').hidden = true;
};

$('askAiBtn').onclick = () => {
  const c = aiCfg();
  $('chatLog').innerHTML = '';
  addMsg('sys', c.key
    ? 'Pergunta o que quiseres sobre as tuas finanças. (Educação financeira, não recomendação de investimento.)'
    : 'Para conversar com a IA, configura a tua chave em ⚙ Definições. O conselheiro de regras acima já funciona sem isso.');
  $('chatModal').hidden = false;
  $('chatText').focus();
};
$('chatClose').onclick = () => ($('chatModal').hidden = true);

function addMsg(role, text) {
  const d = document.createElement('div');
  d.className = 'msg ' + role; d.textContent = text;
  $('chatLog').appendChild(d);
  $('chatLog').scrollTop = $('chatLog').scrollHeight;
  return d;
}

function financialContext() {
  const t = totals(); const m = monthView(); const a = advise();
  return [
    `Hoje é dia ${m.day} de ${m.dim} (${monthLabel()}); faltam ${m.remaining} dias para o fim do mês.`,
    `Moeda CVE. Renda mensal: ${fmt(t.incomeMonthly)} (passiva ${t.passivePct}%). Gastos mensais: ${fmt(t.expenseMonthly)}. Sobra: ${fmt(t.leftover)}.`,
    `Este mês já recebido: ${fmt(m.recebido)}; a receber: ${fmt(m.aReceber)}. Já pago: ${fmt(m.pago)}; a pagar: ${fmt(m.aPagar)}.`,
    `Saldo atual: ${fmt(t.balance)}. Projeção fim do mês: ${fmt(m.projetado)}.`,
    `Reserva: ${fmt(state.reserveHave)} (meta ${fmt(state.reserveGoal)}). Dívida: ${fmt(state.debtTotal)} a ${Number(state.debtRate) || 0}%.`,
    `Degrau atual: ${a.step}.`,
  ].join(' ');
}

const SYSTEM_PROMPT =
  'És o "Norte", um conselheiro de educação financeira pessoal que raciocina como um contabilista atento ao calendário. ' +
  'Falas português de forma simples, calorosa e direta. Tens sempre em conta a DATA atual, o que já entrou/saiu este mês e o que ainda falta. ' +
  'Baseia-te SEMPRE nestes princípios, por ordem: 1) gastar menos do que se ganha; 2) pagar-se primeiro; 3) reserva de emergência antes de investir; ' +
  '4) eliminar dívida cara primeiro; 5) juros compostos + tempo; 6) diversificar; 7) aumentar a renda, sobretudo passiva. ' +
  'Dás passos concretos e pequenos, ligados às datas (ex.: "no dia em que a renda cai, separa X"). ' +
  'NUNCA recomendas ativos/produtos específicos nem prometes retornos. Lembras que é educação financeira, não recomendação de investimento licenciada.';

$('chatForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('chatText').value.trim();
  if (!text) return;
  const c = aiCfg();
  addMsg('user', text);
  $('chatText').value = '';
  if (!c.key) { addMsg('sys', 'Sem chave de API configurada. Vai a ⚙ Definições para ligar a IA.'); return; }

  const thinking = addMsg('ai', '…');
  try {
    const res = await fetch((c.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '') + '/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + c.key },
      body: JSON.stringify({
        model: c.model || 'gpt-4o-mini',
        messages: [
          { role: 'system', content: SYSTEM_PROMPT + '\n\nContexto financeiro atual: ' + financialContext() },
          { role: 'user', content: text },
        ],
        temperature: 0.5,
      }),
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    thinking.textContent = data.choices?.[0]?.message?.content?.trim() || 'Sem resposta.';
  } catch (err) {
    thinking.className = 'msg sys';
    thinking.textContent = '⚠️ Não consegui falar com a IA (' + err.message + '). Verifica a chave, o modelo e a ligação em ⚙ Definições.';
  }
  $('chatLog').scrollTop = $('chatLog').scrollHeight;
});

document.querySelectorAll('.modal').forEach((m) => m.addEventListener('click', (e) => { if (e.target === m) m.hidden = true; }));

// Service worker (instalação + offline). Só ativa em http(s), não em file://
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}

render();
