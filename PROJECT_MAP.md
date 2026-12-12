# Карта проекта

Если мало времени, пройди один путь сверху вниз: [форма запуска](web/src/Launch.tsx) → [публичный API](server/index.mjs) → [движок](server/engine.mjs) → [граф Support](workflows/exports/support.json) → [обработчик](server/workflows.mjs) → [хранилище](server/store.mjs) → [карточка результата](web/src/Runs.tsx).

## Где искать изменение

| Задача | Файлы и ответственность |
|---|---|
| Переименовать вкладку, изменить навигацию | `web/app/page.tsx` и `web/app/layout.tsx` — вход Next.js; `web/src/Hub.tsx` — оболочка, hash-маршруты, обновление данных и тема |
| Поменять график, каталог или обзор | `web/src/Overview.tsx`; проверь смысл метрики в `Store.stats()` |
| Изменить форму или чтение файла | `web/src/Launch.tsx` — UTF-8, предварительный просмотр, ключ повторной доставки; сервер перепроверяет вход |
| Найти решение оператора или повтор | `web/src/Runs.tsx`, затем `server/index.mjs`, `Store.decide()`, `Store.reserve()` |
| Изменить интеграции и настройки | `web/src/Workspace.tsx` — статьи, режимы, локальная CRM, документы и очередь |
| Обновить схему и обучение | `web/src/Guides.tsx` читает [docs/learning.json](docs/learning.json) во время сборки; `node docs/check-learning.mjs` сравнивает имена и переходы с экспортами |
| Изменить типы, подписи, запросы | `web/src/model.ts` — модели данных и клиент /api; `web/src/Widgets.tsx` — общие элементы |
| Настроить мобильную версию | `web/app/globals.css`, `components.css`, `dashboard.css`, `mobile.css` рядом с layout; `web/next.config.ts` — настройки сборки и заголовки |
| Найти ограничение публичного API | `web/app/api/[...path]/route.ts` — серверный прокси с разрешённым списком; `server/index.mjs` — HTTP-маршруты Hub |
| Изменить формат входа или проверку ключа | `server/contract.mjs` — настройки, лимиты, нормализация, подпись JWT, производный ключ callback и правила маршрута |
| Понять взаимные HTTP-вызовы | `server/engine.mjs` — резервирование, список активных задач, ожидание webhook, сверка ответа и обработка сбоев |
| Добавить статью или пример | `server/catalog.mjs` — вымышленные примеры, статьи и справки; `server/store.mjs` — создание таблиц и начальное заполнение |
| Найти правила разбора | `server/workflows.mjs` — поиск, поддержка, почта, исследование, монитор; `server/extraction.mjs` — лиды и документы |
| Проверить поведение модели | `server/model.mjs` — Chat Completions, ограничения, проверка JSON и резервный режим; предметная сверка выполняется по правилам сценария |
| Изменить БД | `server/store.mjs` — операции, события, знания, лиды, документы, согласования и локальная очередь |
| Изменить узел графа | `workflows/generate.mjs` — источник; `workflows/exports/*.json` — шесть импортируемых экспортов; `workflows/import-publish.mjs` — проверка выделенной базы, привязка credentials, импорт и публикация |
| Проверить изменения | `server/*.test.mjs`, `server/evaluate.mjs`, `workflows/exports.test.mjs`, `workflows/verify-webhooks.mjs`, `tests/e2e.mjs`, `.github/workflows/ci.yml`. См. [матрицу проверок](TESTING.md) |

## Запуск и данные

- [compose.yaml](compose.yaml), [Dockerfile.server](Dockerfile.server), [Dockerfile.web](Dockerfile.web) задают три сервиса и два отдельных тома. Вариант без Docker — [scripts/local.mjs](scripts/local.mjs).
- [scripts/setup.mjs](scripts/setup.mjs) создаёт локальный `.env` по [шаблону](.env.example). [scripts/bootstrap.mjs](scripts/bootstrap.mjs) управляет первой установкой в Docker. Обычный запуск отличается от принудительного импорта.
- `.local/`, `.env`, базы, логи, `node_modules/` и `.next/` — не исходный код. Никогда не загружай их в Git. Изменение статьи в каталоге не должно стирать данные существующей БД: начальное заполнение использует INSERT OR IGNORE. Для обновления уже сохранённой статьи нужен отдельный осознанный шаг.

## Документация по ролям

- Оператор: [установка](QUICK_START.md), [пошаговое демо](docs/DEMO.md).
- Разработчик: [архитектура](ARCHITECTURE.md), [контракт](docs/API.md), [решения](DECISIONS.md), [безопасность](SECURITY.md), [тесты](TESTING.md).
- Кандидат: [практикум](LEARNING_GUIDE.md), [интервью](INTERVIEW_GUIDE.md).
- Дальнейшая разработка: [следующие шаги](ROADMAP.md), [изменения](CHANGELOG.md).
