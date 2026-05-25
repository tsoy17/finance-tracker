const { google } = require('googleapis');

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
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const sheets = getSheets();
  const { sheet } = req.query; // ?sheet=categories или ?sheet=accounts

  if (!sheet || !['categories', 'accounts'].includes(sheet)) {
    return res.status(400).json({ error: 'Укажите sheet=categories или sheet=accounts' });
  }

  try {
    // GET — получить список
    if (req.method === 'GET') {
      const range = sheet === 'categories' ? 'categories!A:C' : 'accounts!A:C';
      const response = await sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID,
        range,
      });

      const rows = response.data.values || [];
      if (rows.length <= 1) {
        return res.status(200).json({ items: [] });
      }

      const headers = rows[0];
      const items = rows.slice(1).map(row => {
        const obj = {};
        headers.forEach((h, i) => {
          obj[h] = row[i] || '';
        });
        return obj;
      });

      return res.status(200).json({ items });
    }

    // POST — добавить запись
    if (req.method === 'POST') {
      const { name, type, balance } = req.body;

      if (!name) {
        return res.status(400).json({ error: 'Укажите название' });
      }

      // Получаем текущие данные для генерации ID
      const range = sheet === 'categories' ? 'categories!A:C' : 'accounts!A:C';
      const existing = await sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID,
        range,
      });

      const existingRows = existing.data.values || [];
      let maxId = 0;
      if (existingRows.length > 1) {
        existingRows.slice(1).forEach(row => {
          const id = parseInt(row[0]) || 0;
          if (id > maxId) maxId = id;
        });
      }

      const newRow = sheet === 'categories'
        ? [maxId + 1, name, type || 'expense']
        : [maxId + 1, name, balance || '0'];

      await sheets.spreadsheets.values.append({
        spreadsheetId: SPREADSHEET_ID,
        range,
        valueInputOption: 'USER_ENTERED',
        requestBody: { values: [newRow] },
      });

      return res.status(200).json({
        id: maxId + 1,
        name,
        ...(sheet === 'categories' ? { type: type || 'expense' } : { balance: balance || '0' }),
      });
    }

    // DELETE — удалить запись
    if (req.method === 'DELETE') {
      const { id } = req.body;
      if (!id) {
        return res.status(400).json({ error: 'Укажите id' });
      }

      const range = sheet === 'categories' ? 'categories!A:C' : 'accounts!A:C';
      const existing = await sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID,
        range,
      });

      const rows = existing.data.values || [];
      const rowIndex = rows.findIndex((row, i) => i > 0 && row[0] === String(id));

      if (rowIndex === -1) {
        return res.status(404).json({ error: 'Запись не найдена' });
      }

      // Удаляем строку
      const sheetId = sheet === 'categories' ? 1 : 2; // порядок листов

      // Получаем реальный sheetId
      const spreadsheet = await sheets.spreadsheets.get({
        spreadsheetId: SPREADSHEET_ID,
      });

      const targetSheet = spreadsheet.data.sheets.find(
        s => s.properties.title === sheet
      );

      if (!targetSheet) {
        return res.status(404).json({ error: 'Лист не найден' });
      }

      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: {
          requests: [{
            deleteDimension: {
              range: {
                sheetId: targetSheet.properties.sheetId,
                dimension: 'ROWS',
                startIndex: rowIndex,
                endIndex: rowIndex + 1,
              },
            },
          }],
        },
      });

      return res.status(200).json({ deleted: true });
    }

    return res.status(405).json({ error: 'Метод не поддерживается' });
  } catch (error) {
    console.error('Sheets API error:', error);
    return res.status(500).json({ error: 'Ошибка сервера: ' + error.message });
  }
};
