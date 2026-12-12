# Пройти один запрос по API

Базовый адрес для обоих вариантов установки: `http://127.0.0.1:3000/api`. Подставь выбранный порт кабинета. Обращайся через публичные маршруты Hub, не передавай секрет webhook в браузер. Примеры ниже создают синтетические записи и рассчитаны на `AI_MODE=demo`.

## Проверить повторную доставку из PowerShell

```powershell
$api = 'http://127.0.0.1:3000/api'
$catalog = (Invoke-RestMethod "$api/automations").automations
$example = ($catalog | Where-Object { $_.id -eq 'sales' }).example
$request = @{
  workflowId = 'sales'
  input = $example
  idempotencyKey = [guid]::NewGuid().ToString()
}
$bytes = [Text.Encoding]::UTF8.GetBytes(($request | ConvertTo-Json -Depth 5))
$one = (Invoke-RestMethod "$api/runs" -Method Post -ContentType 'application/json' -Body $bytes).run
$two = (Invoke-RestMethod "$api/runs" -Method Post -ContentType 'application/json' -Body $bytes).run
$one.id -eq $two.id
$one.status
$one.output.lead
(Invoke-RestMethod "$api/runs/$($one.id)/events").events
```

Ожидай `True`, `succeeded` и одну запись по этому ID в `/api/crm`. Чтобы проверить конфликт, поменяй `input.text`, но не ключ, заново сериализуй тело и повтори POST: ожидается 409. Если первый HTTP-ответ потерялся, не генерируй новый ключ для доставки того же события.

## Запуск и решение на уровне JSON

`POST /api/runs` с `Content-Type: application/json`:

```json
{
  "workflowId": "email",
  "input": {
    "title": "Условия интеграции",
    "email": "alex@example.org",
    "text": "Пришлите, пожалуйста, предложение по интеграции CRM."
  },
  "idempotencyKey": "sample-mail-001"
}
```

Найди в ответе `run.id`, `run.engine`, `run.status`, `run.output.ai`, `run.output.tasks` и `run.output.draft`. При `pending_approval` оператор может сделать **одно** из двух:

- `POST /api/runs/:id/decision` с `{"decision":"approve"}` — локальное одобрение и одна запись в очереди;
- тот же путь с `{"decision":"reject"}` — отказ без записи в очереди.

Для альтернативного решения создай другую попытку с **новым** ключом. Повтор старого согласованного входа с прежним ключом вернёт исходную запись.

## Контракт

| Метод и путь после /api | Результат |
|---|---|
| GET /health | Настройки движка и модели, `aiReady` означает наличие конфигурации, не доступность провайдера |
| GET /automations | `automations[]`: каталог с готовыми `example` |
| POST /runs | `{run}`. Смотри `run.status`: сохранённая неудачная попытка тоже может прийти с HTTP 200 |
| GET /runs?limit=100&offset=0&status=failed | `runs[]` по времени создания, все параметры необязательны, limit от 1 до 500 |
| GET /runs/:id | `{run}` по UUID, в том числе `parentId` при повторе |
| GET /runs/:id/events | `events[]` от резервирования до согласования |
| POST /runs/:id/decision | `{run}`, только действие approve или reject |
| POST /runs/:id/retry | Тело `{}`, новая связанная попытка для `failed` при `canRetry=true`; при повторе запроса к родителю возвращается уже созданный потомок |
| GET /knowledge | `documents[]`: статьи поддержки, не загруженные счета |
| GET /documents | `documents[]`: обработанные документы, включая исходный текст |
| GET /crm | `leads[]`: локальная CRM |
| GET /outbox | `messages[]`: локальные уведомления и одобренные ответы, не доставка |
| GET /stats | Счётчики, техническая успешность, средняя длительность, разбивки по сценариям и дням |

Допустимые `workflowId`: `support`, `sales`, `documents`, `research`, `email`, `monitor`. Поле `input.text` обязательно, до 32 000 кодовых единиц JavaScript. Необязательные строки: `title` (240), `email` (254), `fileName` (255), `mimeType` (100). Ключ до 128 знаков: латинские буквы, цифры и `._:-`. Тело запроса ограничено 256 КиБ. Файл передаётся как уже прочитанный UTF-8 текст, **не** multipart.

Ошибки API возвращают `{error}`: 400 — структура или параметры; 403 — недопустимый источник браузерного запроса; 404 — неизвестный маршрут или запуск; 409 — ключ либо переход состояния; 413 — размер; 415 — формат. Сбой связи Next.js с Hub может дать 502: сначала сверь историю. `/internal/process` предназначен только для активного вызова из графа, не является публичным маршрутом.
