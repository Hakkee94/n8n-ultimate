/** Public, synthetic examples. Nothing here is an actual customer record. */
export const automations = [
  {
    id: 'support',
    name: 'AI Customer Support',
    description: 'Определяет тему и приоритет обращения, ищет основание в базе знаний и готовит ответ со ссылкой.',
    example: { text: 'Как вернуть товар? Сколько дней у меня есть на возврат?' },
    steps: ['Классификация', 'Поиск по базе знаний', 'Проверка источника', 'Черновик и маршрутизация'],
  },
  {
    id: 'sales',
    name: 'AI Sales Assistant',
    description: 'Выделяет контакт и бюджет, оценивает заявку и создаёт запись в локальной CRM.',
    example: { text: 'Имя: Анна Орлова\nКомпания: Маяк\nПочта: anna@example.org\nБюджет: 250 000 ₽\nХотим автоматизировать поддержку, старт в этом месяце.' },
    steps: ['Извлечение полей', 'Проверка по заявке', 'Оценка лида', 'Запись в CRM и уведомление'],
  },
  {
    id: 'documents',
    name: 'AI Document Processing',
    description: 'Разбирает текстовый документ, проверяет поля и сохраняет оригинал вместе с результатом.',
    example: { fileName: 'invoice-1042.txt', mimeType: 'text/plain', text: 'Счёт № INV-1042 от 10.12.2026\nПоставщик: ООО «Маяк»\nИнтеграция CRM\nИтого: 145 000,50 ₽' },
    steps: ['Чтение текста', 'Классификация', 'Извлечение реквизитов', 'Валидация и сохранение'],
  },
  {
    id: 'research',
    name: 'AI Research Agent',
    description: 'Сверяет задачу с разрешёнными источниками. Отделяет проверяемые утверждения от гипотез.',
    example: { text: 'Как n8n возвращает ответ на webhook и как избежать повторной обработки событий?' },
    steps: ['Выбор источников', 'Сбор подтверждений', 'Проверка ссылок', 'Факты и гипотезы'],
  },
  {
    id: 'email',
    name: 'AI Email Assistant',
    description: 'Выделяет задачи и готовит черновик письма. Решение человека обязательно, внешняя отправка отключена.',
    example: { title: 'Запрос коммерческого предложения', email: 'alex@example.org', text: 'Добрый день! Пришлите, пожалуйста, предложение по интеграции CRM до пятницы. Подтвердите сроки запуска.' },
    steps: ['Разбор письма', 'Категория и приоритет', 'Извлечение задач', 'Черновик на проверку'],
  },
  {
    id: 'monitor',
    name: 'AI Workflow Monitor',
    description: 'Проверяет журнал выполнений и показывает причины сбоев, задержки и доступность безопасного повтора.',
    example: { text: 'Проверь последние сбои и подскажи, что можно перезапустить.' },
    steps: ['Журнал выполнений', 'Расчёт статистики', 'Анализ ошибок', 'Рекомендации'],
  },
];

export const guides = [
  {
    id: 'returns',
    title: 'Возврат товара',
    text: 'Товар можно вернуть в течение 14 календарных дней после получения. Для возврата укажите номер заказа в форме «Мои заказы» → «Вернуть товар».',
    terms: ['возврат', 'вернуть', 'сдать', 'не подош', 'обмен', 'return item', 'return an item', 'return policy'],
    intent: 'Условия возврата',
  },
  {
    id: 'refund',
    title: 'Зачисление денег после возврата',
    text: 'После приёмки товара деньги поступают на исходный способ оплаты в течение 5–10 рабочих дней. Если срок прошёл, обратитесь в поддержку с номером заказа.',
    terms: ['деньг', 'денег', 'возмещ', 'зачисл', 'refund', 'money back'],
    intent: 'Срок зачисления',
  },
  {
    id: 'shipping',
    title: 'Доставка заказа',
    text: 'Стандартная доставка по Москве занимает 1–3 рабочих дня после оплаты. Текущий статус доступен в разделе «Мои заказы».',
    terms: ['достав', 'привез', 'привезё', 'приедет заказ', 'где заказ', 'трек', 'shipping', 'delivery', 'order status'],
    intent: 'Сроки и статус доставки',
  },
  {
    id: 'account',
    title: 'Восстановление доступа',
    text: 'Нажмите «Забыли пароль?» на экране входа. На почту придёт ссылка, действительная 30 минут. Поддержка никогда не запрашивает пароль или код из письма.',
    terms: ['парол', 'доступ', 'не могу войти', 'войти в кабинет', 'password', 'sign in', 'login'],
    intent: 'Восстановить доступ',
  },
  {
    id: 'payment',
    title: 'Проверка повторного списания',
    text: 'При повторном списании сообщите поддержке номер заказа и дату операции. Не отправляйте реквизиты карты. Возврат средств требует проверки сотрудником.',
    terms: ['списан', 'списали', 'платеж дважды', 'двойн', 'double charge', 'charged twice'],
    intent: 'Проверить списание',
  },
  {
    id: 'service',
    title: 'График поддержки',
    text: 'Специалисты отвечают с 09:00 до 19:00 по Москве в рабочие дни. Заявки через личный кабинет принимаются круглосуточно.',
    terms: ['график поддерж', 'график работ', 'часы работ', 'поддержка работа', 'работает поддерж', 'оператор', 'support hours'],
    intent: 'Связаться с поддержкой',
  },
];

// Human-curated, short paraphrases. Never infer facts from an untrusted link in the prompt.
export const references = [
  {
    id: 'n8n-webhook', title: 'n8n · Webhook',
    url: 'https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook/',
    excerpt: 'Webhook запускает процесс при HTTP-запросе. Тестовый и рабочий URL отличаются. Режим ответа выбирается в параметрах узла.',
    match: /n8n|webhook|вебхук|веб-хук/i,
  },
  {
    id: 'n8n-respond', title: 'n8n · Respond to Webhook',
    url: 'https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.respondtowebhook/',
    excerpt: 'Respond to Webhook формирует HTTP-ответ. Если после первого ответа срабатывает второй такой узел, он игнорируется.',
    match: /n8n|webhook|вебхук|веб-хук/i,
  },
  {
    id: 'sqlite-conflict', title: 'SQLite · UPSERT',
    url: 'https://www.sqlite.org/lang_upsert.html',
    excerpt: 'При конфликте уникальности SQLite позволяет пропустить вставку или обновить существующую запись через ON CONFLICT.',
    match: /дубл|дублик|повтор|идемпот|duplicate|idempoten|retry|sqlite|upsert/i,
  },
  {
    id: 'llm-json', title: 'OpenAI · Structured Outputs',
    url: 'https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=chat',
    excerpt: 'Structured Outputs задаёт ожидаемую JSON-схему, но соответствие схеме не гарантирует, что значения верны по смыслу.',
    match: /llm|openai|json|структурир|схем|structured output/i,
  },
  {
    id: 'ollama-json', title: 'Ollama · Structured Outputs',
    url: 'https://docs.ollama.com/capabilities/structured-outputs',
    excerpt: 'Локальная Ollama принимает JSON-схему для результата. Полученную структуру можно дополнительно проверить в приложении.',
    match: /ollama|локальн.*модел|local llm|структурир|structured output/i,
  },
];
