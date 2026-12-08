import { Navigate, Route, Routes } from 'react-router'
import { BuildVersion } from './BuildVersion'
import HostPage from './pages/HostPage'
import JoinPage from './pages/JoinPage'
import NewGamePage from './pages/NewGamePage'
import PickPage from './pages/PickPage'
import PlayPage from './pages/PlayPage'
import ReplayPage from './replay/ReplayPage'
import RequireRole from './pages/RequireRole'
import TeamPage from './pages/TeamPage'
import HallPage from './pages/HallPage'
import RulesPage from './pages/RulesPage'
import { ThemeToggle } from './ThemeToggle'

export default function App() {
  return (
    <>
      <ThemeToggle />
      <BuildVersion />
      <Routes>
        <Route path="/" element={<JoinPage />} />
        <Route path="/new" element={<NewGamePage />} />
        {/* The rules are public on purpose: a delegate (or the curious) reads
            them without joining a game. */}
        <Route path="/rules" element={<RulesPage />} />
        {/* The projector screen: public route, the hall TOKEN in ?t= is the
            credential (design D7) — no session, no login redirect. */}
        <Route path="/hall/:gameId" element={<HallPage />} />
        {/* The hall QR lands here (репорт 2026-12-08, п.3): tap your country. */}
        <Route path="/pick/:token" element={<PickPage />} />
        {/* The journal file replays here (репорт 2026-12-08, п.8): the file is
            the credential, no session needed. */}
        <Route path="/replay" element={<ReplayPage />} />
        <Route element={<RequireRole role="host" />}>
          <Route path="/host/:gameId" element={<HostPage />} />
          <Route path="/host/:gameId/team/:countryId" element={<TeamPage />} />
        </Route>
        <Route element={<RequireRole role="player" />}>
          <Route path="/play/:gameId" element={<PlayPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  )
}
