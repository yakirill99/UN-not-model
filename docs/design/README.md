# Набор «Дипломатическая папка» — точка 1 (фундамент)

Как разложить по репозиторию. Порядок важен: сначала то, что не конфликтует с параллельной веткой.

> Статус: шаг 1 раскладки влит в `main` (PR #87), шрифты — всеми сабсетами
> (спринт D0, issue #88). Дальше — `docs/plans/PLAN_design.md`.

## Раскладка

```
frontend/src/styles/tokens.css      ← НОВЫЙ файл: единственный источник значений
frontend/public/favicon.svg         ← ЗАМЕНА дефолтной Vite-молнии
docs/design/CONTRACT.md             ← НОВЫЙ: правила дизайна для людей и агентов
docs/design/SURFACES.md             ← НОВЫЙ: телефон / ведущий / зал
docs/design/AGENTS-diff.md          ← НОВЫЙ: что именно вписать в AGENTS.md и justfile
docs/design/README.md              ← этот файл: как раскладывался кит
docs/design/reference/reference.html← НОВЫЙ: визуальный эталон (открыть в браузере)
docs/design/shots/                  ← пусто; сюда падают скриншоты из shots.mjs
scripts/design-lint.sh              ← НОВЫЙ: гейт §8 контракта
frontend/scripts/shots.mjs          ← НОВЫЙ: скриншоты поверхностей
```

## Правки в существующих файлах — их всего три строки

1. `frontend/src/main.tsx` — импорт **после** `./index.css`:

```ts
import "./index.css";
import "./styles/tokens.css"; // последним: его :root перекрывает старые значения
```

2. `frontend/index.html` — `theme-color` на бумагу:

```html
<meta name="theme-color" content="#f4f1e8" />
```

3. `frontend/package.json` — шрифты (self-host, без обращений к Google в рантайме):

```bash
cd frontend && pnpm add @fontsource-variable/golos-text @fontsource/pt-serif @fontsource-variable/literata @fontsource-variable/jetbrains-mono
```

и в `main.tsx` до стилей (актуальная раскладка — см. `main.tsx` в репо):

```ts
import "@fontsource-variable/golos-text"; // все сабсеты с unicode-range: грузится только нужный
import "@fontsource-variable/literata"; // --font-doc: кириллица в пакете есть
import "@fontsource/pt-serif/cyrillic-400.css";
import "@fontsource/pt-serif/cyrillic-700.css";
import "@fontsource/pt-serif/latin-400.css"; // без латиницы латинские буквы заголовка
import "@fontsource/pt-serif/latin-700.css"; // проваливаются в Georgia посреди слова
import "@fontsource-variable/jetbrains-mono";
```

> Правка по ревью issue #88: в исходном README здесь стояли импорты отдельных
> сабсетов (`/cyrillic.css`, `/latin.css`), которых в переменных пакетах нет в
> таком виде — у variable-шрифтов один входной `index.css`, сабсеты внутри с
> `unicode-range`. Literata ставится сразу: `@fontsource-variable/literata@5.3.0`
> содержит `literata-cyrillic-*-wght-normal.woff2`, кириллица есть. PT Serif
> остаётся в стеке `--font-doc` как сосед Literata и требует латиницу.

## Порядок для промежуточного фикса (пока идёт параллельная ветка)

Шаг 1 — только добавление файлов и три строки выше. `.tsx` не трогаем: старые имена
(`--bg`, `--fg`, `--muted`, `--card`, `--ok`, `--bad`) уже переопределены в `tokens.css`,
поэтому перекраска происходит без правок компонентов. Ребейз параллельной ветки — без конфликтов. — **влито (PR #87)**.

Шаг 2 — **после** ребейза: вычистить из `index.css` старый блок `:root` с 12 hex-литералами
и 15 размеров, перевести их на токены. Только тогда `design-lint` можно добавить в `just check` —
иначе CI красный по причине, не связанной с фичей, которую делает агент.
— это спринт D2 из `docs/plans/PLAN_design.md`: не один `:root`, а четыре подзадачи
(D2.1–D2.6) против 81 нарушения.

Шаг 3 — `just design-shots`, снять baseline в `docs/design/shots/`, приложить к PR.
Авторизованные страницы снимаются вручную с cookie — вход в проекте на httpOnly
cookie, неавторизованный прогон снимет логины под именами play/host/hall.

## Проверка набора

```bash
./scripts/design-lint.sh     # на main @ 01831cf — 81 нарушение: 45 размеров, 24 hex,
                             # 7 радиусов, 4 маски флагов, 1 !important
just design-lint             # то же через justfile (спринт D0)
```

81 — это ожидаемо до спринта D2; ноль — критерий его готовности.

## Эталон

`docs/design/reference/reference.html` открывается в браузере как есть (шрифты лежат рядом,
в `reference/fonts/`). Это не «красивая картинка», а образец для агентов: «сделай как здесь,
с этими токенами». PNG-версии — `mark.png`, `phone.png`, `hall.png` рядом.
