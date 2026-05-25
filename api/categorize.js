const Anthropic = require('@anthropic-ai/sdk');

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Метод не поддерживается' });
  }

  const { descriptions, categories } = req.body;

  if (!descriptions || !Array.isArray(descriptions) || descriptions.length === 0) {
    return res.status(400).json({ error: 'Нет описаний для категоризации' });
  }

  if (!categories || categories.length === 0) {
    return res.status(400).json({ error: 'Нет категорий. Сначала создайте статьи расходов.' });
  }

  try {
    const client = new Anthropic({
      apiKey: process.env.ANTHROPIC_API_KEY,
    });

    const prompt = `Ты категоризатор банковских транзакций. 
Вот список категорий: ${categories.join(', ')}.

Для каждой транзакции ниже определи наиболее подходящую категорию из списка.
Если не можешь определить однозначно — поставь пустую строку.

Транзакции:
${descriptions.map((d, i) => `${i + 1}. ${d}`).join('\n')}

Ответь ТОЛЬКО JSON-массивом строк с категориями, без пояснений. Пример: ["Еда","Транспорт",""]`;

    const message = await client.messages.create({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 1024,
      messages: [{ role: 'user', content: prompt }],
    });

    const text = message.content[0].text.trim();

    // Парсим JSON из ответа
    let results;
    try {
      // Ищем JSON-массив в ответе
      const match = text.match(/\[[\s\S]*\]/);
      if (match) {
        results = JSON.parse(match[0]);
      } else {
        results = JSON.parse(text);
      }
    } catch (parseErr) {
      console.error('Ошибка парсинга ответа Claude:', text);
      return res.status(500).json({ error: 'Не удалось распознать ответ AI' });
    }

    return res.status(200).json({ results });
  } catch (error) {
    console.error('Claude API error:', error);
    return res.status(500).json({ error: 'Ошибка AI: ' + error.message });
  }
};
