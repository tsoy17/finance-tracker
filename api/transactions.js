const { google } = require('googleapis');

// Авторизация через Service Account
function getAuth() {
  const credentials = JSON.parse(process.env.GOOGLE_CREDENTIALS);
  return new google.auth.GoogleAuth({
    credentials,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
}

function getSheets() {
  const auth = getAuth();
  return google.sheets({ version: 'v4', auth });
}

const SPREADSHEET_ID = process.env.SPREADSHEET_ID;

module.exports = async function handler(req, res) {
  // Разрешаем CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const sheets = getSheets();

  try {
    // GET — получить транзакции
    if (req.method === 'GET') {
      const response = await sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID,
        range: 'transactions!A:I',
      });

      const rows = response.data.values || [];
      if (rows.length <= 1) {
        return res.status(200).json({ transactions: [] });
      }

      const headers = rows[0];
      const transactions = rows.slice(1).map(row => {
        const obj = {};
        headers.forEach((h, i) => {
          obj[h] = row[i] || '';
        });
        return obj;
      });

      return res.status(200).json({ transactions });
    }

    // POST — добавить транзакции
    if (req.method === 'POST') {
      const { transactions } = req.body;

      if (!transactions || !Array.isArray(transactions) || transactions.length === 0) {
        return res.status(400).json({ error: 'Нет транзакций для добавления' });
      }

      // Получаем существующие транзакции для дедупликации
      const existing = await sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID,
        range: 'transactions!A:I',
      });

      const existingRows = existing.data.values || [];
      const existingIds = new Set();

      // Собираем существующие ключи дедупликации
      if (existingRows.length > 1) {
        const headers = existingRows[0];
        const bankIdIdx = headers.indexOf('bank_id');
        const sourceIdx = headers.indexOf('source');
        const dateIdx = headers.indexOf('date');
        const amountIdx = headers.indexOf('amount');
        const descIdx = headers.indexOf('description');

        existingRows.slice(1).forEach(row => {
          // Основной ключ: source + bank_id
          const bankId = row[bankIdIdx] || '';
          const source = row[sourceIdx] || '';
          if (bankId) {
            existingIds.add(`${source}_${bankId}`);
          }
          // Резервный ключ: source + date + amount + первые 10 символов описания
          const date = row[dateIdx] || '';
          const amount = row[amountIdx] || '';
          const desc = (row[descIdx] || '').substring(0, 10);
          existingIds.add(`${source}_${date}_${amount}_${desc}`);
        });
      }

      // Фильтруем дубликаты
      const newTransactions = transactions.filter(t => {
        const primaryKey = `${t.source}_${t.bank_id}`;
        const backupKey = `${t.source}_${t.date}_${t.amount}_${(t.description || '').substring(0, 10)}`;
        return !existingIds.has(primaryKey) && !existingIds.has(backupKey);
      });

      if (newTransactions.length === 0) {
        return res.status(200).json({
          added: 0,
          duplicates: transactions.length,
          message: 'Все транзакции уже существуют',
        });
      }

      // Генерируем ID для новых транзакций
      let maxId = 0;
      if (existingRows.length > 1) {
        existingRows.slice(1).forEach(row => {
          const id = parseInt(row[0]) || 0;
          if (id > maxId) maxId = id;
        });
      }

      const rows = newTransactions.map((t, i) => [
        maxId + i + 1,           // id
        t.date || '',            // date
        t.amount || '',          // amount
        t.type || '',            // type (income/expense)
        t.category || '',        // category
        t.account || '',         // account
        t.description || '',     // description
        t.bank_id || '',         // bank_id
        t.source || '',          // source (банк)
      ]);

      await sheets.spreadsheets.values.append({
        spreadsheetId: SPREADSHEET_ID,
        range: 'transactions!A:I',
        valueInputOption: 'USER_ENTERED',
        requestBody: { values: rows },
      });

      return res.status(200).json({
        added: newTransactions.length,
        duplicates: transactions.length - newTransactions.length,
      });
    }

    return res.status(405).json({ error: 'Метод не поддерживается' });
  } catch (error) {
    console.error('Sheets API error:', error);
    return res.status(500).json({ error: 'Ошибка сервера: ' + error.message });
  }
};
