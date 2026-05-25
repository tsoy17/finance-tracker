/* ═══════════════════════════════════════════
   Finance Tracker — App Logic
   ═══════════════════════════════════════════ */

const API_BASE = '/api';

// Состояние приложения
let state = {
  transactions: [],
  categories: [],
  accounts: [],
  parsedTransactions: [],  // временные, после загрузки выписки
  currentScreen: 'home',
  newTransactionType: 'expense',
  reportPeriod: 'month',
  categoryTypeFilter: 'expense',
  chart: null,
};

// ── Инициализация ──
document.addEventListener('DOMContentLoaded', () => {
  setCurrentDate();
  setDefaultDate();
  loadData();
  setupDragAndDrop();
});

function setCurrentDate() {
  const now = new Date();
  const months = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
    'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  document.getElementById('current-date').textContent =
    `${now.getDate()} ${months[now.getMonth()]} ${now.getFullYear()}`;
}

function setDefaultDate() {
  const today = new Date().toISOString().split('T')[0];
  document.getElementById('add-date').value = today;
}

// ── Загрузка данных ──
async function loadData() {
  try {
    const [transRes, catRes, accRes] = await Promise.all([
      fetch(`${API_BASE}/transactions`),
      fetch(`${API_BASE}/sheets?sheet=categories`),
      fetch(`${API_BASE}/sheets?sheet=accounts`),
    ]);

    const transData = await transRes.json();
    const catData = await catRes.json();
    const accData = await accRes.json();

    state.transactions = transData.transactions || [];
    state.categories = catData.items || [];
    state.accounts = accData.items || [];

    renderHome();
    populateSelects();
  } catch (err) {
    console.error('Ошибка загрузки данных:', err);
  }
}

// ── Навигация ──
function showScreen(name) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(`screen-${name}`).classList.add('active');
  state.currentScreen = name;

  // Обновляем навигацию
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.screen === name);
  });

  // Обновляем содержимое экрана
  if (name === 'home') renderHome();
  if (name === 'transactions') renderAllTransactions();
  if (name === 'reports') renderReports();
  if (name === 'categories') renderCategories();
  if (name === 'add') populateSelects();
}

// ── Главный экран ──
function renderHome() {
  renderBalance();
  renderMonthSummary();
  renderRecentTransactions();
}

function renderBalance() {
  let total = 0;
  const accountBalances = {};

  state.accounts.forEach(acc => {
    accountBalances[acc.name] = parseFloat(acc.balance) || 0;
  });

  // Считаем баланс из транзакций
  state.transactions.forEach(t => {
    const amount = parseFloat(t.amount) || 0;
    const account = t.account;
    if (!accountBalances[account]) accountBalances[account] = 0;
    if (t.type === 'income') {
      accountBalances[account] += amount;
    } else {
      accountBalances[account] -= amount;
    }
  });

  total = Object.values(accountBalances).reduce((s, v) => s + v, 0);

  document.getElementById('total-balance').textContent = formatMoney(total);

  const summary = document.getElementById('accounts-summary');
  summary.innerHTML = Object.entries(accountBalances)
    .map(([name, bal]) =>
      `<div class="account-chip">${name}<span class="amount">${formatMoney(bal)}</span></div>`
    ).join('');
}

function renderMonthSummary() {
  const now = new Date();
  const month = now.getMonth();
  const year = now.getFullYear();

  let income = 0;
  let expense = 0;

  state.transactions.forEach(t => {
    const d = parseDate(t.date);
    if (d && d.getMonth() === month && d.getFullYear() === year) {
      const amount = parseFloat(t.amount) || 0;
      if (t.type === 'income') income += amount;
      else expense += amount;
    }
  });

  document.getElementById('month-income').textContent = formatMoney(income);
  document.getElementById('month-expense').textContent = formatMoney(expense);
}

function renderRecentTransactions() {
  const container = document.getElementById('recent-transactions');
  const recent = [...state.transactions]
    .sort((a, b) => compareDates(b.date, a.date))
    .slice(0, 5);

  if (recent.length === 0) {
    container.innerHTML = '<div class="empty-state">Загрузите выписку или добавьте операцию</div>';
    return;
  }

  container.innerHTML = recent.map(t => transactionHTML(t)).join('');
}

// ── Экран транзакций ──
function renderAllTransactions() {
  populateFilterSelects();
  filterTransactions();
}

function populateFilterSelects() {
  const accSelect = document.getElementById('filter-account');
  const catSelect = document.getElementById('filter-category');

  // Счета
  const accOptions = '<option value="">Все счета</option>' +
    state.accounts.map(a => `<option value="${a.name}">${a.name}</option>`).join('');
  accSelect.innerHTML = accOptions;

  // Категории
  const catOptions = '<option value="">Все статьи</option>' +
    state.categories.map(c => `<option value="${c.name}">${c.name}</option>`).join('');
  catSelect.innerHTML = catOptions;
}

function filterTransactions() {
  const account = document.getElementById('filter-account').value;
  const type = document.getElementById('filter-type').value;
  const category = document.getElementById('filter-category').value;

  let filtered = [...state.transactions];

  if (account) filtered = filtered.filter(t => t.account === account);
  if (type) filtered = filtered.filter(t => t.type === type);
  if (category) filtered = filtered.filter(t => t.category === category);

  filtered.sort((a, b) => compareDates(b.date, a.date));

  const container = document.getElementById('all-transactions');
  if (filtered.length === 0) {
    container.innerHTML = '<div class="empty-state">Нет транзакций</div>';
    return;
  }

  container.innerHTML = filtered.map(t => transactionHTML(t)).join('');
}

// ── Загрузка выписки ──
function setupDragAndDrop() {
  const dropzone = document.getElementById('dropzone');

  dropzone.addEventListener('dragover', e => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });

  dropzone.addEventListener('dragleave', () => {
    dropzone.classList.remove('dragover');
  });

  dropzone.addEventListener('drop', e => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    const file = e.dataTransfer.files[0];
    if (file) processFile(file);
  });
}

function handleFileUpload(event) {
  const file = event.target.files[0];
  if (file) processFile(file);
}

function processFile(file) {
  const status = document.getElementById('upload-status');
  status.style.display = 'block';
  status.className = 'upload-status loading';
  status.innerHTML = '<span class="spinner"></span>Обработка файла...';

  const reader = new FileReader();
  reader.onload = function (e) {
    try {
      const data = new Uint8Array(e.target.result);
      const workbook = XLSX.read(data, { type: 'array' });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 });

      const bank = document.getElementById('upload-bank').value;
      const parsed = parseBank(bank, rows);

      if (parsed.length === 0) {
        status.className = 'upload-status error';
        status.textContent = 'Не удалось распознать транзакции. Проверьте формат файла.';
        return;
      }

      state.parsedTransactions = parsed;

      status.className = 'upload-status success';
      status.textContent = `Распознано ${parsed.length} операций`;

      renderParsedTransactions();
    } catch (err) {
      status.className = 'upload-status error';
      status.textContent = 'Ошибка чтения файла: ' + err.message;
    }
  };
  reader.readAsArrayBuffer(file);
}

function parseBank(bank, rows) {
  // Общая логика: ищем строку-заголовок, потом парсим данные
  // Каждый банк имеет свой формат выписки
  switch (bank) {
    case 'sber': return parseSber(rows);
    case 'tbank': return parseTbank(rows);
    case 'alfa': return parseAlfa(rows);
    default: return [];
  }
}

function parseSber(rows) {
  // Сбер: обычно колонки — дата, описание, категория, сумма, и т.д.
  // Ищем заголовок
  let headerIdx = -1;
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const row = rows[i];
    if (row && row.some(cell => String(cell).toLowerCase().includes('дата'))) {
      headerIdx = i;
      break;
    }
  }

  if (headerIdx === -1) return genericParse(rows, 'sber');

  const headers = rows[headerIdx].map(h => String(h).toLowerCase().trim());
  const dateCol = headers.findIndex(h => h.includes('дата'));
  const descCol = headers.findIndex(h => h.includes('описание') || h.includes('наименование'));
  const amountCol = headers.findIndex(h => h.includes('сумма'));
  const categoryCol = headers.findIndex(h => h.includes('категория'));

  const result = [];
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || !row[dateCol]) continue;

    const amount = parseAmount(row[amountCol]);
    if (amount === 0) continue;

    result.push({
      date: formatDateFromExcel(row[dateCol]),
      amount: Math.abs(amount),
      type: amount < 0 ? 'expense' : 'income',
      description: String(row[descCol] || '').trim(),
      category: String(row[categoryCol] || '').trim(),
      account: 'Сбер',
      bank_id: `sber_${row[dateCol]}_${row[amountCol]}`,
      source: 'sber',
    });
  }
  return result;
}

function parseTbank(rows) {
  let headerIdx = -1;
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const row = rows[i];
    if (row && row.some(cell => String(cell).toLowerCase().includes('дата'))) {
      headerIdx = i;
      break;
    }
  }

  if (headerIdx === -1) return genericParse(rows, 'tbank');

  const headers = rows[headerIdx].map(h => String(h).toLowerCase().trim());
  const dateCol = headers.findIndex(h => h.includes('дата'));
  const descCol = headers.findIndex(h => h.includes('описание') || h.includes('наименование'));
  const amountCol = headers.findIndex(h => h.includes('сумма') || h.includes('платёж'));
  const categoryCol = headers.findIndex(h => h.includes('категория'));

  const result = [];
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || !row[dateCol]) continue;

    const amount = parseAmount(row[amountCol]);
    if (amount === 0) continue;

    result.push({
      date: formatDateFromExcel(row[dateCol]),
      amount: Math.abs(amount),
      type: amount < 0 ? 'expense' : 'income',
      description: String(row[descCol] || '').trim(),
      category: String(row[categoryCol] || '').trim(),
      account: 'Т-банк',
      bank_id: `tbank_${row[dateCol]}_${row[amountCol]}`,
      source: 'tbank',
    });
  }
  return result;
}

function parseAlfa(rows) {
  let headerIdx = -1;
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const row = rows[i];
    if (row && row.some(cell => String(cell).toLowerCase().includes('дата'))) {
      headerIdx = i;
      break;
    }
  }

  if (headerIdx === -1) return genericParse(rows, 'alfa');

  const headers = rows[headerIdx].map(h => String(h).toLowerCase().trim());
  const dateCol = headers.findIndex(h => h.includes('дата'));
  const descCol = headers.findIndex(h => h.includes('описание') || h.includes('наименование'));
  const amountCol = headers.findIndex(h => h.includes('сумма'));
  const incomeCol = headers.findIndex(h => h.includes('приход') || h.includes('зачисление'));
  const expenseCol = headers.findIndex(h => h.includes('расход') || h.includes('списание'));

  const result = [];
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || !row[dateCol]) continue;

    let amount, type;
    if (incomeCol !== -1 && expenseCol !== -1) {
      const inc = parseAmount(row[incomeCol]);
      const exp = parseAmount(row[expenseCol]);
      if (inc > 0) { amount = inc; type = 'income'; }
      else if (exp > 0) { amount = exp; type = 'expense'; }
      else continue;
    } else {
      amount = parseAmount(row[amountCol]);
      if (amount === 0) continue;
      type = amount < 0 ? 'expense' : 'income';
      amount = Math.abs(amount);
    }

    result.push({
      date: formatDateFromExcel(row[dateCol]),
      amount,
      type,
      description: String(row[descCol] || '').trim(),
      category: '',
      account: 'Альфа',
      bank_id: `alfa_${row[dateCol]}_${amount}`,
      source: 'alfa',
    });
  }
  return result;
}

function genericParse(rows, source) {
  // Запасной вариант: ищем числа и даты
  const result = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length < 2) continue;

    // Пропускаем строки без чисел
    const numericCells = row.filter(cell => {
      const n = parseAmount(cell);
      return n !== 0;
    });

    if (numericCells.length === 0) continue;

    const amount = parseAmount(numericCells[0]);
    result.push({
      date: formatDateFromExcel(row[0]),
      amount: Math.abs(amount),
      type: amount < 0 ? 'expense' : 'income',
      description: row.filter(c => typeof c === 'string' && c.length > 2).join(' ').substring(0, 100),
      category: '',
      account: source === 'sber' ? 'Сбер' : source === 'tbank' ? 'Т-банк' : 'Альфа',
      bank_id: `${source}_${i}_${amount}`,
      source,
    });
  }
  return result;
}

// ── Отображение распознанных транзакций ──
function renderParsedTransactions() {
  const preview = document.getElementById('upload-preview');
  const container = document.getElementById('parsed-transactions');
  const count = document.getElementById('parsed-count');

  preview.style.display = 'block';
  count.textContent = state.parsedTransactions.length;

  container.innerHTML = state.parsedTransactions.map((t, i) => `
    <div class="transaction-item">
      <div class="transaction-icon">${t.type === 'income' ? '↓' : '↑'}</div>
      <div class="transaction-info">
        <div class="transaction-desc">${t.description || 'Без описания'}</div>
        <div class="transaction-category">
          <select class="category-select-inline" onchange="setParsedCategory(${i}, this.value)">
            <option value="">Без категории</option>
            ${state.categories.map(c =>
              `<option value="${c.name}" ${c.name === t.category ? 'selected' : ''}>${c.name}</option>`
            ).join('')}
          </select>
        </div>
      </div>
      <div>
        <div class="transaction-amount ${t.type}">${t.type === 'income' ? '+' : '−'}${formatMoney(t.amount)}</div>
        <div class="transaction-date">${t.date}</div>
      </div>
    </div>
  `).join('');
}

function setParsedCategory(index, category) {
  state.parsedTransactions[index].category = category;
}

// ── Автокатегоризация через Claude ──
async function categorizeTransactions() {
  const btn = document.getElementById('btn-categorize');
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span>Категоризация...';

  try {
    const descriptions = state.parsedTransactions.map(t => t.description);
    const categoryNames = state.categories.map(c => c.name);

    const response = await fetch(`${API_BASE}/categorize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ descriptions, categories: categoryNames }),
    });

    const data = await response.json();

    if (data.results) {
      data.results.forEach((cat, i) => {
        if (cat && i < state.parsedTransactions.length) {
          state.parsedTransactions[i].category = cat;
        }
      });
      renderParsedTransactions();

      const status = document.getElementById('upload-status');
      status.className = 'upload-status success';
      status.textContent = 'Категории расставлены. Проверьте и поправьте если нужно.';
    }
  } catch (err) {
    console.error('Ошибка категоризации:', err);
    const status = document.getElementById('upload-status');
    status.className = 'upload-status error';
    status.textContent = 'Ошибка категоризации: ' + err.message;
  }

  btn.disabled = false;
  btn.textContent = '🤖 Автокатегоризация';
}

// ── Сохранение транзакций ──
async function saveTransactions() {
  const btn = document.getElementById('btn-save');
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span>Сохранение...';

  try {
    const response = await fetch(`${API_BASE}/transactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transactions: state.parsedTransactions }),
    });

    const data = await response.json();

    const status = document.getElementById('upload-status');
    status.className = 'upload-status success';
    status.textContent = `Добавлено: ${data.added}, дубликатов: ${data.duplicates}`;

    // Перезагружаем данные
    await loadData();

    // Очищаем превью
    state.parsedTransactions = [];
    document.getElementById('upload-preview').style.display = 'none';
    document.getElementById('file-input').value = '';
  } catch (err) {
    const status = document.getElementById('upload-status');
    status.className = 'upload-status error';
    status.textContent = 'Ошибка сохранения: ' + err.message;
  }

  btn.disabled = false;
  btn.textContent = 'Сохранить';
}

// ── Ручной ввод ──
function setTransactionType(type, btn) {
  state.newTransactionType = type;
  btn.parentElement.querySelectorAll('.toggle-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');

  // Обновляем список категорий по типу
  populateSelects();
}

function populateSelects() {
  const catSelect = document.getElementById('add-category');
  const accSelect = document.getElementById('add-account');

  const filtered = state.categories.filter(c => c.type === state.newTransactionType);
  catSelect.innerHTML = filtered.map(c =>
    `<option value="${c.name}">${c.name}</option>`
  ).join('') || '<option value="">Нет статей</option>';

  accSelect.innerHTML = state.accounts.map(a =>
    `<option value="${a.name}">${a.name}</option>`
  ).join('') || '<option value="">Нет счетов</option>';
}

async function addManualTransaction() {
  const amount = document.getElementById('add-amount').value;
  const category = document.getElementById('add-category').value;
  const account = document.getElementById('add-account').value;
  const date = document.getElementById('add-date').value;
  const description = document.getElementById('add-description').value;

  if (!amount || parseFloat(amount) <= 0) {
    alert('Введите сумму');
    return;
  }

  try {
    await fetch(`${API_BASE}/transactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transactions: [{
          date,
          amount: parseFloat(amount),
          type: state.newTransactionType,
          category,
          account,
          description,
          bank_id: '',
          source: 'manual',
        }],
      }),
    });

    // Очищаем форму
    document.getElementById('add-amount').value = '';
    document.getElementById('add-description').value = '';
    setDefaultDate();

    await loadData();
    showScreen('home');
  } catch (err) {
    alert('Ошибка: ' + err.message);
  }
}

// ── Отчёты ──
function setPeriod(period, btn) {
  state.reportPeriod = period;
  btn.parentElement.querySelectorAll('.period-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  renderReports();
}

function renderReports() {
  const now = new Date();
  let startDate;

  switch (state.reportPeriod) {
    case 'week':
      startDate = new Date(now);
      startDate.setDate(now.getDate() - 7);
      break;
    case 'month':
      startDate = new Date(now.getFullYear(), now.getMonth(), 1);
      break;
    case 'quarter':
      startDate = new Date(now.getFullYear(), now.getMonth() - 2, 1);
      break;
    case 'year':
      startDate = new Date(now.getFullYear(), 0, 1);
      break;
  }

  // Фильтруем транзакции по периоду (только расходы)
  const expenses = state.transactions.filter(t => {
    if (t.type !== 'expense') return false;
    const d = parseDate(t.date);
    return d && d >= startDate && d <= now;
  });

  // Группируем по категории
  const byCategory = {};
  let totalExpense = 0;

  expenses.forEach(t => {
    const cat = t.category || 'Без категории';
    const amount = parseFloat(t.amount) || 0;
    byCategory[cat] = (byCategory[cat] || 0) + amount;
    totalExpense += amount;
  });

  const sorted = Object.entries(byCategory)
    .sort((a, b) => b[1] - a[1]);

  // Рисуем график
  renderChart(sorted);
  renderCategoryBars(sorted, totalExpense);
}

function renderChart(data) {
  const canvas = document.getElementById('expense-chart');
  const ctx = canvas.getContext('2d');

  if (state.chart) state.chart.destroy();

  const colors = [
    '#6c5ce7', '#a29bfe', '#fd79a8', '#00cec9', '#fdcb6e',
    '#e17055', '#00b894', '#74b9ff', '#ff7675', '#55efc4',
  ];

  state.chart = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: data.map(d => d[0]),
      datasets: [{
        data: data.map(d => d[1]),
        backgroundColor: colors.slice(0, data.length),
        borderWidth: 0,
        borderRadius: 4,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '65%',
      plugins: {
        legend: {
          display: false,
        },
      },
    },
  });
}

function renderCategoryBars(data, total) {
  const container = document.getElementById('category-bars');
  const colors = [
    '#6c5ce7', '#a29bfe', '#fd79a8', '#00cec9', '#fdcb6e',
    '#e17055', '#00b894', '#74b9ff', '#ff7675', '#55efc4',
  ];

  container.innerHTML = data.map(([name, amount], i) => {
    const pct = total > 0 ? (amount / total * 100) : 0;
    const color = colors[i % colors.length];
    return `
      <div class="category-bar">
        <div class="category-bar-color" style="background:${color}"></div>
        <div class="category-bar-info">
          <div class="category-bar-name">${name}</div>
          <div class="category-bar-progress">
            <div class="category-bar-fill" style="width:${pct}%;background:${color}"></div>
          </div>
        </div>
        <div class="category-bar-amount">${formatMoney(amount)}</div>
      </div>
    `;
  }).join('');
}

// ── Статьи (категории) ──
function showCategoryType(type, btn) {
  state.categoryTypeFilter = type;
  btn.parentElement.querySelectorAll('.toggle-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  renderCategories();
}

function renderCategories() {
  const container = document.getElementById('categories-list');
  const filtered = state.categories.filter(c => c.type === state.categoryTypeFilter);

  if (filtered.length === 0) {
    container.innerHTML = '<div class="empty-state">Нет статей. Добавьте первую.</div>';
    return;
  }

  container.innerHTML = filtered.map(c => `
    <div class="category-item">
      <div>
        <div class="category-item-name">${c.name}</div>
      </div>
      <button class="category-delete-btn" onclick="deleteCategory(${c.id})">✕</button>
    </div>
  `).join('');
}

async function addCategory() {
  const name = document.getElementById('new-category-name').value.trim();
  if (!name) return;

  try {
    await fetch(`${API_BASE}/sheets?sheet=categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, type: state.categoryTypeFilter }),
    });

    document.getElementById('new-category-name').value = '';
    await loadData();
    renderCategories();
  } catch (err) {
    alert('Ошибка: ' + err.message);
  }
}

async function deleteCategory(id) {
  if (!confirm('Удалить эту статью?')) return;

  try {
    await fetch(`${API_BASE}/sheets?sheet=categories`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: String(id) }),
    });

    await loadData();
    renderCategories();
  } catch (err) {
    alert('Ошибка: ' + err.message);
  }
}

// ── Утилиты ──
function formatMoney(amount) {
  const num = parseFloat(amount) || 0;
  return num.toLocaleString('ru-RU', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }) + ' ₽';
}

function parseAmount(value) {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'number') return value;
  // Убираем пробелы и заменяем запятую на точку
  const cleaned = String(value).replace(/\s/g, '').replace(',', '.');
  const num = parseFloat(cleaned);
  return isNaN(num) ? 0 : num;
}

function parseDate(dateStr) {
  if (!dateStr) return null;
  // Поддерживаем форматы: DD.MM.YYYY, YYYY-MM-DD
  if (dateStr.includes('.')) {
    const parts = dateStr.split('.');
    if (parts.length === 3) {
      return new Date(parts[2], parts[1] - 1, parts[0]);
    }
  }
  return new Date(dateStr);
}

function compareDates(a, b) {
  const da = parseDate(a);
  const db = parseDate(b);
  if (!da && !db) return 0;
  if (!da) return -1;
  if (!db) return 1;
  return da - db;
}

function formatDateFromExcel(value) {
  if (!value) return '';
  // Excel serial number
  if (typeof value === 'number') {
    const date = new Date((value - 25569) * 86400 * 1000);
    return formatDateRu(date);
  }
  // Если уже строка
  const str = String(value).trim();
  // Если формат YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    const d = new Date(str);
    return formatDateRu(d);
  }
  // Если формат DD.MM.YYYY
  if (/^\d{2}\.\d{2}\.\d{4}/.test(str)) {
    return str.substring(0, 10);
  }
  return str;
}

function formatDateRu(date) {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  return `${dd}.${mm}.${yyyy}`;
}

function transactionHTML(t) {
  const icon = t.type === 'income' ? '↓' : '↑';
  const sign = t.type === 'income' ? '+' : '−';
  return `
    <div class="transaction-item">
      <div class="transaction-icon">${icon}</div>
      <div class="transaction-info">
        <div class="transaction-desc">${t.description || 'Без описания'}</div>
        <div class="transaction-category">${t.category || 'Без категории'}${t.account ? ' · ' + t.account : ''}</div>
      </div>
      <div>
        <div class="transaction-amount ${t.type}">${sign}${formatMoney(t.amount)}</div>
        <div class="transaction-date">${t.date || ''}</div>
      </div>
    </div>
  `;
}
