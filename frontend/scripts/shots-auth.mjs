import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'

// Базлайн авторизованных поверхностей — «вручную с cookie» (PLAN_design.md §4/§12),
// автоматизировано: токены сессий в /tmp/host.txt и /tmp/rus.txt, пути/вьюпорты —
// как в scripts/shots.mjs, но с cookie вместо STORAGE_STATE.
const GAME = process.env.GAME_ID
const BASE = process.env.BASE_URL ?? 'http://localhost:5173'
const OUT = process.env.OUT ?? '../docs/design/shots'

const hostToken = readFileSync('/tmp/host.txt', 'utf8').trim()
const playerToken = readFileSync('/tmp/rus.txt', 'utf8').trim()

const SURFACES = [
    {
        name: 'play',
        path: `/play/${GAME}`,
        surface: 'player',
        viewports: ['phone'],
        token: playerToken,
    },
    {
        name: 'host',
        path: `/host/${GAME}`,
        surface: 'host',
        viewports: ['laptop'],
        token: hostToken,
    },
]

const VIEWPORTS = {
    phone: { width: 390, height: 844, deviceScaleFactor: 2 },
    laptop: { width: 1280, height: 900, deviceScaleFactor: 1 },
    hall: { width: 1920, height: 1080, deviceScaleFactor: 1 },
}

const browser = await chromium.launch()
const made = []
for (const s of SURFACES) {
    for (const vp of s.viewports) {
        const ctx = await browser.newContext({
            viewport: { width: VIEWPORTS[vp].width, height: VIEWPORTS[vp].height },
            deviceScaleFactor: VIEWPORTS[vp].deviceScaleFactor,
            colorScheme: s.surface === 'hall' ? 'dark' : 'light',
        })
        await ctx.addCookies([{ name: 'arena_token', value: s.token, url: BASE }])
        const page = await ctx.newPage()
        await page.goto(BASE + s.path, { waitUntil: 'networkidle' })
        await page.evaluate(() => document.fonts.ready)
        await page.waitForTimeout(150)
        const file = `${OUT}/${s.name}-${vp}.png`
        await page.screenshot({ path: file, fullPage: true })
        made.push(file)
        await ctx.close()
    }
}
await browser.close()
console.log(`Готово: ${made.length} скриншотов в ${OUT}`)
for (const f of made) console.log('  ' + f)
