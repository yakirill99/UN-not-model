# Обновление, проверки и сборка актуального образа (Usage)

Пошаговая инструкция «как подтянуть чужую ветку, убедиться, что всё цело, и собрать из неё
актуальный прод-образ». Написана после реального прогона ветки `test/d9-hardening`
(декабрь 2026): все команды и ожидаемые числа ниже — с живой машины, включая две
типичные ошибки и способы их избежать. Установка с нуля — в `docs/SETUP.md`,
политика проверок — в `docs/QUALITY_GATES.md`; этот документ — про рутину между ними.

---

## 1. Переключиться на ветку и подтянуть код

```bash
cd ~/UN-not-model
git fetch origin
git checkout test/d9-hardening      # или любая нужная ветка
git pull origin test/d9-hardening
git log --oneline -2                # убедиться, что верх — ожидаемый коммит
```

`git fetch` перед `checkout` обязателен: без него локального указателя на свежую ветку
нет, и `pull` тянет не то. `git log --oneline -2` — быстрая проверка, что вы действительно
на том коммите, о котором шла речь (сверяйте хеш с PR).

## 2. Зависимости

```bash
just sync                                    # бэкенд: uv sync
cd frontend && npx pnpm install --frozen-lockfile && cd ..
```

`--frozen-lockfile` — не пожелание, а часть контракта: локfile не должен отличаться от
того, по которому собирался CI. Если `pnpm` в системе нет, `npx pnpm` поставит его сам.

## 3. Проверки: один гейт — одна команда

```bash
just check
```

Рецепт `check` гоняет всё, что гоняет CI: **lint** (ruff check + ruff format --check),
**typecheck** (mypy), **test** (pytest), **web-lint** (oxlint), **web-coverage** и
**web-build** (vitest + tsc + vite). Ожидания после спринта «40 стран + версия»:

| Гейт | Ожидание |
|---|---|
| pytest | `330 passed, 1 deselected` |
| vitest | `Test Files 50 passed (50)`, `Tests 624 passed (624)` |
| mypy | `Success: no issues found` |
| ruff / oxlint / prettier | без ошибок |
| vite build | `✓ built` |

Отдельно фронт-тесты: `just web-test`. Снимок OpenAPI отдельной команды не требует —
его проверяет сам pytest (`test_openapi_snapshot`): если контракт API изменился без
обновления снапшота, `just check` упадёт на конкретном тесте.

> **Урок D9:** гейт имеет смысл только целиком. Коммит D9 уехал в ветку с зелёными
> pytest/vitest/tsc, но упавшим `ruff` — потому что автор прогнал гейты выборочно.
> Запускайте `just check`, а не «те проверки, которые я трогал».

## 4. Собрать актуальный образ и поднять стенд

```bash
cp -n .env.prod.example .env.prod            # один раз; переменные ARENA_JWT_SECRET,
                                             # POSTGRES_PASSWORD и т.д.
just prod-up
```

`prod-up` делает три вещи: вызывает `scripts/prod-up.sh`, который штампует
**git-версию сборки** — `v0.5.0-38-g77687c1` (semver + номер коммита + короткий
хеш, плюс `-dirty` для незакоммиченных правок) — и передаёт её в compose как
`APP_VERSION`; затем compose собирает `world-arena-prod-api` из
`backend/Dockerfile` и `world-arena-prod-web` из `frontend/Dockerfile`,
поднимает `postgres:17-alpine` и тегирует образы версией
(`world-arena-prod-api:v0.5.0-…`); после этого рецепт накатывает миграции
(`alembic upgrade head`) и печатает адрес стенда: **http://localhost:8080**.
Пересборка после мелкого коммита занимает секунды — слои кэшируются,
пересобирается только изменившееся.

Версия сборки видна в трёх местах: бейдж в правом верхнем углу UI, ответ
`GET /api/version` и тег docker-образа. Проверка после подъёма:

```bash
curl -s http://localhost:8080/api/version   # {"version":"v0.5.0-38-g77687c1",...}
```

Голый `v0.5.0` без хеша или тег образа `manual` означают, что сборка прошла
мимо `scripts/prod-up.sh` (прямой `docker compose up --build` — рабочая, но
«безымянная» запасная дорожка; см. инцидент 2026-12-02 в таблице ниже).

## 5. Проверить, что живой стек действительно жив

```bash
docker compose -f compose.prod.yaml --env-file .env.prod ps   # все контейнеры healthy
curl -s http://localhost:8080/readyz                          # {"status":"ready"}
curl -s http://localhost:8080/healthz                         # {"status":"ok","version":"0.5.0"}
just prod-logs                                               # логи API, Ctrl+C — выйти
just prod-seed                                               # демо-партия с кодами входа
just prod-codes                                              # список партий и кодов
```

`readyz` отвечает «ready» только когда БД доступна и миграции накатаны, поэтому это
главная проверка после `prod-up`. `prod-codes` выводит коды ведущего и игроков —
ими можно сразу войти через http://localhost:8080 и увидеть экран зала.

Остановить стенд: `just prod-down` — контейнеры удалятся, но данные партий останутся
в томе `pgdata` (полный сброс — `docker compose -f compose.prod.yaml --env-file
.env.prod down -v`).

---

## 6. Типичные ошибки и их причины

| Симптом | Причина | Лечение |
|---|---|---|
| `required variable ARENA_JWT_SECRET is missing a value` при `docker compose ps` | команда запущена **без** `--env-file .env.prod` | добавлять флаг к каждой прямой compose-команде либо пользоваться рецептами `just prod-*` — они подставляют его сами |
| бейдж показывает голый `v0.5.0` без хеша, образ тегирован `manual` | сборка прошла мимо `scripts/prod-up.sh`: `APP_VERSION` не задан, образ откатился к semver из `VERSION` (инцидент 2026-12-02) | поднимать через `just prod-up`; проверка — `curl -s localhost:8080/api/version`; проводку охраняет тест `tests/api/test_version_pipeline.py` |
| ruff: `RUF002 ambiguous × / −` в докстринге | в докстрингах проекта принят ASCII: `0.2 x устойчивость - 10 x смены власти` (как в `arena/engine/state.py`) | писать `x` и `-`, типографские `×`/`−` оставлять текстам правил, не коду |
| ruff: `F401 imported but unused` после рефакторинга | импорт остался, когда код переехал | `just fmt` + следить, что `just check` гоняет lint, а не только тесты |
| `vitest` зелёный, а `just check` красный | прогнаны не все гейты | всегда полный `just check` перед пушем |

Если упало что-то из этого списка — чинить до коммита, а не после: ветка с упавшим
гейтом считается неготовой, даже если «всё работает локально».
