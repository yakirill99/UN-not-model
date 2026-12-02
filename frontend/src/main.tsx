import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import '@fontsource-variable/golos-text' // все сабсеты c unicode-range: грузится только нужный
import '@fontsource-variable/literata' // --font-doc: сабсеты c unicode-range, кириллица есть
import '@fontsource/pt-serif/cyrillic-400.css'
import '@fontsource/pt-serif/cyrillic-700.css'
// PT Serif latin: без него латиница в заголовке проваливается в Georgia
// посреди слова (review issue #88). Ставится рядом с кириллицей того же веса.
import '@fontsource/pt-serif/latin-400.css'
import '@fontsource/pt-serif/latin-700.css'
import '@fontsource-variable/jetbrains-mono'
import './index.css'
import './styles/tokens.css' // последним: его :root перекрывает старые значения
import App from './App.tsx'
import { SessionProvider } from './session.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <SessionProvider>
        <App />
      </SessionProvider>
    </BrowserRouter>
  </StrictMode>,
)
