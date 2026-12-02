# Политика проверок (Quality Gates)

Документ описывает, **что обязано произойти до попадания кода в `main`**, кто за это отвечает
и как обходиться с исключениями. Правила игры — в `docs/ROADMAP.md`, процесс ревью — в
`CONTRIBUTING.md`, инструкции для агентов — в `AGENTS.md`.

Термины: **гейт** — автоматическая проверка, которая при провале блокирует переход в следующее
состояние (коммит → PR → `main` → релиз). **Ratchet** — правило, по которому порог качества можно
только поднимать.

---

## 1. Принцип: гейт, а не договорённость

Проверка, которую можно пропустить «понимая, что делаешь», не является проверкой. Разница между
политикой и ритуалом:

| Ритуал (не работает) | Гейт (работает) |
|---|---|
| «В чек-листе PR написано, что тесты добавлены» | CI падает, если покрытие упало |
| «Мы договорились обновлять golden осознанно» | CI падает, если снапшот изменён без изменения движка |
| «Надо не забыть прогнать postgres-тесты» | Отдельная job с Docker, падение блокирует merge |
| «Агент прочитает CONTRIBUTING» | `AGENTS.md` в корне + архитектурный контракт в CI |

Правило: **любая договорённость, которую нельзя проверить командой с кодом возврата 0/1,
должна быть либо автоматизирована, либо признана необязательной.** Полуавтоматических
«важных» шагов не бывает — они исчезают первыми.

---

## 2. Уровни проверок

| Уровень | Момент | Время | Что запускается | Блокирует |
|---|---|---|---|---|
| **L0 — цикл** | каждое изменение | < 15 с | `ruff`, `mypy arena/engine`, `tsc -b`, узкий `pytest -k` / `vitest -t` | только тебя |
| **L1 — pre-commit** | `git commit` | < 45 с | whitespace, yaml/toml, ruff, ruff-format, mypy, gitleaks, oxlint, prettier, `tsc --noEmit` | коммит |
| **L2 — PR** | push / pull_request | < 12 мин | `just check` + покрытие с порогом + postgres-job + openapi drift + golden-intent | merge |
| **L3 — main** | merge | < 20 мин | всё из L2 + сборка образов + `smoke` на compose-стенде | деплой |
| **L4 — ночь** | 03:00 UTC | < 60 мин | balance-симуляции, hypothesis ×500, мутации `arena/engine`, реплеи всех версий правил, аудит зависимостей | утренний разбор, запрет релиза |
| **L5 — релиз правил** | новая версия | вручную | `rules-diff`, отчёт реплеев, playtest, `docs/rules/CHANGELOG.md` | тег версии |

Правило распределения: **L0/L1 — скорость и гигиена, L2 — корректность, L3/L4 — реальность,
L5 — баланс.** Долгие проверки не тащат в L2: они там превращаются в «закомментировал, чтобы
дожить до вечера».

Регламент L2 (что именно блокирует merge):

1. `ruff check` и `ruff format --check` — 0 замечаний.
2. `mypy arena` — 0 ошибок, `strict` для `arena/engine/**`.
3. `pytest` (быстрый набор) — 0 падений, **покрытие не ниже порога** (см. §4).
4. `pytest -m postgres` — 0 падений (реальный Postgres, testcontainers).
5. `pnpm lint`, `pnpm build`, `pnpm coverage` — 0 падений, пороги 99/99/99/95.
6. `pnpm openapi && git diff --exit-code src/api/schema.d.ts` — нет дрейфа.
7. Golden-intent — см. §5.
8. Контракт движка: `arena/engine/**` не импортирует инфраструктуру (см. приложение, п. А5).

---

## 3. Матрица: тип изменения → обязательные проверки

Не всё меряется покрытием. Для каждого вида кода — свой минимум; ниже порога PR не принимается.

| Тип изменения | Обязательно | Дополнительно |
|---|---|---|
| Система движка | unit-тест на эффект + границы; `strict` mypy | property-инвариант, если меняется состояние |
| `resolve_round` / порядок систем | unit + purity + golden | ночной hypothesis ×500 |
| Числа в `rules/vX.yaml` | новая версия файла + `rules-contract` + golden | `just rules-diff` с отчётом |
| `scenarios/*.yaml` | новый файл версии + загрузка в тесте | реплей на сценарии |
| Эндпоинт API | `tests/api` (коды, права, валидация) | postgres-job при работе с БД |
| `services/` (транзакции, права) | unit + api-тест на сценарий | тест на идемпотентность |
| Модель / миграция | `upgrade head` на чистой БД | тест на конкурентность, если есть блокировки |
| Бот / симулятор | unit + детерминизм | `just sim` для метрик |
| Компонент фронтенда | `X.test.tsx` по роли/тексту | покрытие ветвей не ниже 95% |
| Чистая логика фронтенда | `core.test.ts` | граничные значения |
| Схема API (публичная) | `just openapi` + дифф `schema.d.ts` | запись в changelog, если ломающее |
| Промпты LLM (`prompts/`) | фикстура ответа + тест разбора | ночной турнир на записанных ответах |
| Инфра (`deploy/`, compose, k8s) | `docker compose config`, `kubectl --dry-run` | смоук на стенде |

---

## 4. Покрытие и ratchet

Текущее состояние (замер на `main`):

| Часть | Метрика | Факт | Порог в конфиге |
|---|---|---|---|
| Backend | branch coverage, `arena` | 95% (2439 строк, 99 не покрыто) | **не задан** → не блокирует |
| Frontend | lines/statements/functions | 100% | 99 (блокирует) |
| Frontend | branches | 100% | 95 (блокирует) |

Правила:

1. **Порог бэкенда обязателен.** `fail_under = 95` в `pyproject.toml` + `--cov-fail-under` в CI.
   Сейчас покрытие печатается и не блокирует ничего — это и есть главная дыра.
2. **Ratchet.** Порог поднимается, когда фактическое покрытие превышает его на ≥1 п.п., и никогда
   не опускается. Понижение — только отдельным PR с меткой `coverage-drop` и объяснением
   (например, удалили мёртвый модуль).
3. **Покрытие меряется по своей части.** `arena/engine` и `arena/services` — не ниже общего порога;
   `openapi.py`, `seed_demo.py`, `smoke.py` — entrypoints, их можно исключить явно (`omit`),
   но не «потому что неудобно».
4. **Покрытие ≠ доказательство.** 100% на фронтенде и 95% на бэке не гарантируют, что тесты
   что-то утверждают. Поэтому: мутации (ночь) + запрет на пустые ассерты (§7).

Нужно добавить в `pyproject.toml`:

```toml
[tool.coverage.report]
show_missing = true
skip_empty = true
fail_under = 95          # блокирующий порог; поднимать по ratchet, опускать запрещено

[tool.coverage.run]
source = ["arena"]
branch = true
omit = ["arena/openapi.py", "arena/seed_demo.py"]   # entrypoints, не логика
```

---

## 5. Golden-снимки

Golden — самый сильный и самый опасный гейт: он ловит любое изменение чисел движка, но
`UPDATE_GOLDEN=1` превращает регресс в «новый эталон» за одну команду.

Политика:

1. **Golden-тесты запускаются на каждом PR и падают при любом расхождении.** Это уже так.
2. **Обновление снапшота — отдельное, объяснённое действие.** В PR, где меняется `backend/tests/golden/*.json`,
   обязателен блок «почему эти числа изменились» с перечислением затронутых механик.
3. **Автоматическая проверка намерения.** CI падает, если снапшот изменён, но в том же PR нет
   изменений в `backend/arena/**`, `rules/**` или `scenarios/**`. Обратное (код поменялся, снапшот
   нет) ловится самим golden-тестом.
4. **Снапшот не редактируется руками** и не «минимизируется». Изменение — только через
   `just golden-update` с последующим чтением диффа.
5. **Новая версия правил не трогает старые снапшоты.** Для новой версии — новый файл, старый
   остаётся доказательством, что прошлые партии не поехали.
6. **Агентам запрещено** запускать `golden-update` без явного указания человека (`AGENTS.md` §1.6, §9).

---

## 6. Правила игры и версии

1. `rules/v1.0.yaml` — неизменяемый. Изменение чисел: `v1.0.1` (patch: опечатка, не влияет на баланс)
   или `v2.0` (новая механика/баланс). Эксперименты — `rules/experiments/*.yaml`.
2. Каждая версия проходит: `rules-contract` → golden на новой версии → реплеи реальных партий →
   `just rules-diff` против предыдущей → симуляции для гипотез баланса → запись в `CHANGELOG.md`.
3. Проверка совместимости: сохранённая партия должна открываться на своей версии правил всегда.
   Миграция партий на новую версию — отдельное решение, не побочный эффект правки.
4. `docs/rules/generated/` — генерируемые таблицы (`just rules-docs`; в `justfile` цель пока
   закомментирована — включить на этапе 2), вручную не правятся.

---

## 7. Защита от ложной зелени

Гейты обходятся не злым умыслом, а усталостью. Типовые способы и ответ:

| Способ «позеленить» | Ответ |
|---|---|
| Тест без ассертов / ассерт `!= null` | Мутационные тесты в L4; ревью-правило «каждый тест утверждает поведение» |
| `skip`, `xfail`, `it.skip` | Блокируется в ревью; `--strict-markers` + поиск по диффу в CI |
| Понижение порога покрытия | Отдельный PR + метка `coverage-drop`, только человек |
| `UPDATE_GOLDEN=1` | Golden-intent job (§5.3) |
| `# type: ignore`, `any`, `@ts-ignore` | Проверка диффа: новые вхождения требуют объяснения |
| Комментарий-«объяснение» вместо теста | Definition of Done в `AGENTS.md` §6 |
| Удаление теста вместе с кодом | Счётчик уменьшения тестов в CI (предупреждение → ревью) |

**Мутации — обязательный уровень для движка.** `mutmut` на `arena/engine/` в ночном прогоне.
Цель: mutation score ≥ 80% по `engine/systems/**`, ≥ 70% по остальному движку. Отчёт — артефактом,
падение ниже цели — красная ночь. Это единственная проверка, которая отличает «тесты есть» от
«тесты проверяют».

**Ночные прогоны (L4):**

| Проверка | Что даёт |
|---|---|
| hypothesis × 500–2000 примеров | Границы, которые не придумать руками |
| Мутации `arena/engine` | Реальное качество тестов |
| `balance`-симуляции | Числа правил не разъехались с гипотезами |
| Реплеи всех версий правил | Совместимость сохранённых партий |
| `pip-audit`, `pnpm audit`, обновления Dependabot | Безопасность зависимостей |

Ночная проверка не блокирует merge, но **блокирует релиз**: красная ночь разбирается утром,
с записью причины в `docs/reports/`.

---

## 8. Метрики, которые смотрим

| Метрика | Цель | Где |
|---|---|---|
| Покрытие бэкенда (branch) | ≥ 95%, ratchet вверх | CI, L2 |
| Покрытие фронтенда | 99/99/99/95 | CI, L2 |
| Mutation score движка | ≥ 80% systems, ≥ 70% engine | L4 |
| Время L2 | < 12 мин | CI |
| Время L4 | < 60 мин | L4 |
| Побеги (баг в `main`, не поймано) | ↓; каждый — новый тест | разбор инцидента |
| Доля PR с изменённым golden | должна быть низкой; рост = правило меняется чаще кода | L2 |

Метрика «побегов» важнее покрытия: каждый баг, дошедший до `main`, заканчивается тестом,
который его ловит, и записью в разборе. Это единственный способ, чтобы тесты росли в сторону
реальных проблем, а не в сторону красивых цифр.

---

## 9. Роли

- **Автор (человек или агент)** — отвечает за L0/L1 и Definition of Done; не мержит сам, если
  затронуты правила, golden, схема API или миграции.
- **Ревьюер** — проверяет не стиль (это делают линтеры), а: есть ли падавший тест, объяснён ли
  golden-diff, не ослаблены ли проверки, соответствует ли механика `docs/rules/`.
- **Владелец качества (ты)** — держит пороги, разбирает красные ночи, раз в спринт смотрит на
  метрики и двигает ratchet.

Исключения: только через ADR в `docs/adr/` с указанием срока, когда исключение снимается.
Бессрочных исключений не бывает.

---

## Приложение А. Целевая конфигурация (что добавить в репозиторий)

Ниже — минимальные изменения, закрывающие разрывы из аудита. Порядок введения — приложение Б.

**А1. Порог покрытия бэкенда** — `backend/pyproject.toml`:

```toml
[tool.coverage.report]
fail_under = 95
```

и в `.github/workflows/ci.yml`:

```yaml
      - name: Tests
        run: uv run pytest --cov --cov-report=term-missing --cov-fail-under=95
```

**А2. Job с реальным Postgres** (сейчас `postgres`-маркер исключён и в CI не запускается):

```yaml
  postgres:
    name: Backend — concurrency on real Postgres
    runs-on: ubuntu-latest
    defaults: { run: { working-directory: backend } }
    steps:
      - uses: actions/checkout@v4
      - uses: astral-sh/setup-uv@v6
        with: { python-version: "3.13", enable-cache: true }
      - run: uv sync --locked
      - run: uv run pytest -m postgres -q
```

**А3. Golden-intent** — снапшот не меняется без изменения движка или правил:

```yaml
      - name: Golden snapshot changed only with engine/rules changes
        if: github.event_name == 'pull_request'
        run: |
          git fetch origin ${{ github.base_ref }} --depth=1
          changed="$(git diff --name-only origin/${{ github.base_ref }}...HEAD)"
          echo "$changed" | grep -q '^backend/tests/golden/.*\.json$' || exit 0
          echo "$changed" | grep -Eq '^(backend/arena/|rules/|scenarios/)' || {
            echo "::error::Golden-снапшот изменён без изменения движка или правил."; exit 1; }
```

**А4. Ночной workflow** — `.github/workflows/nightly.yml`:

```yaml
name: Nightly
on:
  schedule: [{ cron: "0 3 * * *" }]
  workflow_dispatch:
jobs:
  deep:
    runs-on: ubuntu-latest
    defaults: { run: { working-directory: backend } }
    steps:
      - uses: actions/checkout@v4
      - uses: astral-sh/setup-uv@v6
        with: { python-version: "3.13", enable-cache: true }
      - run: uv sync --locked
      - name: Property × 500
        run: uv run pytest tests/property -q --hypothesis-seed=0 -p no:cacheprovider
        env: { HYPOTHESIS_MAX_EXAMPLES: "500" }
      - name: Balance simulations
        run: uv run pytest -m balance -q
      - name: Replays of every rules version
        run: uv run pytest -m replay -q
      - name: Mutations (engine)
        run: |
          uv pip install mutmut
          uv run mutmut run --paths-to-mutate arena/engine --tests-dir tests || true
          uv run mutmut results
      - name: Dependency audit
        run: uv run pip-audit || true
```

**А5. Контракт чистоты движка** — `backend/.importlinter` (пакет `import-linter` в dev-группу):

```ini
[importlinter]
root_package = arena

[importlinter:contract:engine-is-pure]
name = engine must not depend on infrastructure
type = forbidden
source_modules =
    arena.engine
forbidden_modules =
    arena.api
    arena.db
    arena.services
    arena.ws
    sqlalchemy
    fastapi
    httpx
```

Плюс тест-страховка в `tests/unit/test_engine_purity.py`: обойти `ast` по `arena/engine/**`
и упасть на импортах `time`, `random`, `datetime`, `os.environ`. Контракт в CI: `lint-imports`.

**А6. Pre-commit: тесты и фронтенд** — добавить в `.pre-commit-config.yaml`:

```yaml
  - repo: local
    hooks:
      - id: pytest-fast
        name: pytest (fast suite)
        entry: bash -c 'cd backend && uv run pytest -q -x'
        language: system
        pass_filenames: false
        files: ^backend/
      - id: oxlint
        name: oxlint (frontend)
        entry: bash -c 'cd frontend && pnpm oxlint'
        language: system
        pass_filenames: false
        files: ^frontend/src/
      - id: tsc
        name: tsc --noEmit (frontend)
        entry: bash -c 'cd frontend && pnpm typecheck'
        language: system
        pass_filenames: false
        files: ^frontend/src/
```

**А7. Защита от старого Node** — `frontend/.npmrc`:

```ini
engine-strict=true
```

Тогда на Node < 22 будет внятная ошибка вместо `Cannot read properties of undefined (reading 'bind')`.

**А8. Пиннинг инструментов** — `mise.toml`: заменить `latest` у `uv`, `pnpm`, `just` на точные версии
(совпадающие с `packageManager` и lock-файлами).

**А9. Dependabot для фронтенда** — `.github/dependabot.yml`:

```yaml
  - package-ecosystem: "npm"
    directory: "/frontend"
    schedule: { interval: "weekly" }
    groups: { npm-deps: { patterns: ["*"] } }
```

---

## Приложение Б. Порядок введения

Не всё сразу: гейт, который ломает привычный процесс, отключают на второй день.

1. **PR 1 — блокирующее покрытие бэкенда** (А1) + пиннинг версий (А8) + `.npmrc` (А7).
   Риск нулевой, эффект немедленный.
2. **PR 2 — postgres-job** (А2). Ожидаемо найдёт, что тест на двойное подведение раунда
   действительно работает; дальше он всегда в CI.
3. **PR 3 — golden-intent** (А3) + правило в `AGENTS.md` (уже описано).
4. **PR 4 — ночной workflow** (А4) с мутациями; первый отчёт — baseline, цель через спринт.
5. **PR 5 — контракт движка** (А5). Если нарушений нет (сейчас движок чистый) — включается без боли.
6. **PR 6 — pre-commit** (А6): сначала только `tsc` и `oxlint`, `pytest -x` после замера времени.
7. **PR 7 — `AGENTS.md`** (этот комплект) и ссылка на него из `README.md` и `CONTRIBUTING.md`.

Критерий готовности политики: новый участник (или агент) без объяснений доводит изменение до
merge, ни разу не спросив «а что тут надо прогнать».
