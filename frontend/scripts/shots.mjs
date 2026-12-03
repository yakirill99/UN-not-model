#!/usr/bin/env node
// Скриншоты всех поверхностей — «глаза» для агента и для ревью PR с картинкой «до/после».
// Запуск: pnpm add -D playwright && node scripts/shots.mjs
//   BASE_URL=http://localhost:5173  (по умолчанию)
//   OUT=../docs/design/shots        (по умолчанию)
// Требует залогиненной сессии для /host и /play — передай STORAGE_STATE от playwright codegen.

import { chromium } from 'playwright'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'

const BASE = process.env.BASE_URL ?? 'http://localhost:5173'
const OUT = resolve(process.env.OUT ?? '../docs/design/shots')
const STATE = process.env.STORAGE_STATE // необязательный путь к storageState.json

// Что снимаем. Держи список коротким: скриншот, который никто не смотрит, — это налог.
const SURFACES = [
    { name: 'join', path: '/', surface: 'player', viewports: ['phone'] },
    { name: 'join-poster', path: '/', surface: 'player', viewports: ['phone'], tag: 'афиша' },
    { name: 'new-game', path: '/new', surface: 'host', viewports: ['laptop'] },
    { name: 'play', path: '/play/1', surface: 'player', viewports: ['phone'], auth: true },
    { name: 'host', path: '/host/1', surface: 'host', viewports: ['laptop'], auth: true },
    {
        name: 'hall',
        path: `/hall/1?t=${process.env.HALL_TOKEN ?? ''}`,
        surface: 'hall',
        viewports: ['hall'],
    },
    {
        name: 'final-report',
        path: '/host/1/report',
        surface: 'host',
        viewports: ['laptop'],
        auth: true,
    },
]

const VIEWPORTS = {
    phone: { width: 390, height: 844, deviceScaleFactor: 2 },
    laptop: { width: 1280, height: 900, deviceScaleFactor: 1 },
    hall: { width: 1920, height: 1080, deviceScaleFactor: 1 }, // как на проекторе
}

const browser = await chromium.launch()
await mkdir(OUT, { recursive: true })
const made = []

for (const s of SURFACES) {
    for (const vp of s.viewports) {
        const ctx = await browser.newContext({
            viewport: { width: VIEWPORTS[vp].width, height: VIEWPORTS[vp].height },
            deviceScaleFactor: VIEWPORTS[vp].deviceScaleFactor,
            colorScheme: s.surface === 'hall' ? 'dark' : 'light',
            storageState: s.auth && STATE ? STATE : undefined,
        })
        const page = await ctx.newPage()
        await page.goto(BASE + s.path, { waitUntil: 'networkidle' })
        // шрифты и first paint: иначе на скриншоте system-ui вместо Golos
        await page.evaluate(() => document.fonts.ready)
        await page.waitForTimeout(150)
        if (s.surface === 'hall') await page.keyboard.press('Escape') // спрятать курсор/фокус
        const file = `${OUT}/${s.name}-${vp}.png`
        await page.screenshot({ path: file, fullPage: s.surface !== 'hall' })
        made.push(file)
        await ctx.close()
    }
}

await browser.close()
console.log(`Готово: ${made.length} скриншотов в ${OUT}`)
for (const f of made) console.log('  ' + f)
