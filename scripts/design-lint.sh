#!/usr/bin/env bash
# Дизайн-контракт как гейт, а не как договорённость.
# Проверяет то, что нельзя проверить скриншотом: правила из docs/design/CONTRACT.md §8.
# Выход: 0 — чисто, 1 — есть нарушения.
set -uo pipefail

cd "$(dirname "$0")/.."
SRC="frontend/src"
TOKENS="frontend/src/styles/tokens.css"
fail=0

if [ ! -d "$SRC" ]; then
  printf '\033[31mНе найден каталог %s — запускай из корня репозитория (just design-lint).\033[0m\n' "$SRC"
  exit 1
fi

note() { printf '\n\033[1m%s\033[0m\n' "$1"; }

# Важно: отчёт вне пайпа. `echo | while read` работает в подоболочке и теряет fail=1 —
# именно так гейт превращается в зелёную галочку.
check() {
  local title="$1" hits="$2"
  note "$title"
  if [ -z "$hits" ]; then return 0; fi
  printf '%s\n' "$hits" | sed 's/^/  ✗ /'
  fail=1
}

search() { # $1 = ERE, $2 = include-шаблон(ы)
  # Тесты (*.test.tsx) не задают дизайн — они сверяют значения (D2.7:
  # theme.test проверяет бумажные hex кит-а в meta). Гейт проверяет продукт,
  # а не его проверяющих.
  grep -rnE "$1" "$SRC" --include="$2" --include="${3:-}" 2>/dev/null \
    | grep -v "^$TOKENS:" | grep -v 'src/api/' | grep -v '\.test\.tsx:'
}

check "hex-литералы вне tokens.css" \
  "$(search '#[0-9a-fA-F]{3,8}\b' '*.tsx' '*.css')"

check "system-ui как первый шрифт" \
  "$(search 'font-family:[^;]*system-ui' '*.tsx' '*.css')"

check "размеры и радиусы не из шкалы" \
  "$(search 'font-size:[[:space:]]*[0-9.]+(px|rem|em)' '*.tsx' '*.css' \
     | grep -vE 'font-size:[[:space:]]*(var\(|inherit|1em|100%)')"

check "радиус больше 2px" \
  "$(search 'border-radius:[[:space:]]*([3-9]|[1-9][0-9])' '*.css')"

check "произвольные значения в классах (Tailwind-синтаксис)" \
  "$(search '\b[a-z-]+-\[[0-9.]+(px|rem)\]' '*.tsx')"

# Градиенты. Исключение §8.6: маска флаг-полосы помечена field-rule.
# Prettier может разорвать многострочную декларацию: строка «gradient(» без
# комментария, а соседняя несёт field-rule — исключение покрывает декларацию.
GRAD_RAW="$(search '(linear|radial)-gradient' '*.css' '*.tsx')"
GRAD_KEEP="$(
  printf '%s\n' "$GRAD_RAW" | awk '
    {lines[NR]=$0}
    END {
      for (i=1; i<=NR; i++) {
        if (lines[i] ~ /field-rule/) continue
        if (lines[i] ~ /gradient\($/ && lines[i+1] ~ /field-rule/) continue
        print lines[i]
      }
    }
  '
)"
check "градиенты" "$GRAD_KEEP"

check "!important" \
  "$(search '!important' '*.css')"

check "инлайн-стили со значениями" \
  "$(search 'style=\{\{[^}]*(#[0-9a-f]{3,8}|[0-9]+px)' '*.tsx')"

check "outline: none без замены" \
  "$(search 'outline:[[:space:]]*none' '*.css')"

check "машинные идентификаторы в тексте интерфейса" \
  "$(search '>[[:space:]]*(russia|usa|france|iran|dprk|bot:)[[:space:]]*<' '*.tsx')"

if [ "$fail" -eq 0 ]; then
  printf '\n\033[32mДизайн-контракт соблюдён.\033[0m\n'
else
  printf '\n\033[31mЕсть нарушения docs/design/CONTRACT.md. Значения — только из tokens.css.\033[0m\n'
fi
exit "$fail"
