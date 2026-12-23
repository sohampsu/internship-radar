import { lazy, Suspense, useCallback, useEffect, useState, type MouseEvent } from 'react'
import { loadData } from './data/load'
import type { RadarData, StatusFile } from './data/types'
import { About } from './About'
import { Icon } from './design/Icon'
import { Toast } from './design/Toast'
import { Explore } from './explore/Explore'
import { go, toHash, useRoute, type Route } from './lib/route'
import { storage, useStore } from './lib/store'
import { switchTheme, useTheme } from './lib/theme'
import { dueCount } from './tracker/due'
import { personal } from './tracker/model'

const Tracker = lazy(() => import('./tracker/Tracker'))

export function App() {
  const route = useRoute()
  const [data, setData] = useState<RadarData | null>(null)
  const [failed, setFailed] = useState(false)

  const load = useCallback(() => {
    setFailed(false)
    loadData().then(setData, () => setFailed(true))
  }, [])
  useEffect(load, [load])

  return (
    <>
      <Header route={route} status={data?.status} />
      <main id="main">
        {failed ? (
          <div className="page-note">
            <h1>The openings didn't load</h1>
            <p>Check your connection, then try again. Your tracker is saved and hasn't changed.</p>
            <button type="button" className="btn main" onClick={load}>
              Try again
            </button>
          </div>
        ) : !data ? (
          <p className="page-note" role="status">
            Loading openings
          </p>
        ) : route.view === 'explore' ? (
          <Explore data={data} role={route.role} company={route.company} />
        ) : (
          <Suspense fallback={<p className="page-note">Opening your tracker</p>}>
            <Tracker data={data} tab={route.tab} application={route.application} />
          </Suspense>
        )}
      </main>
      <Toast />
    </>
  )
}

function Header({ route, status }: { route: Route; status?: StatusFile }) {
  const saved = useStore(personal)
  const { ok } = useStore(storage)
  const theme = useTheme()
  const due = dueCount(saved)
  const stale = Date.now() / 1000 - (status?.built_at ?? Infinity) > 3 * 86_400

  const link = (to: Route, name: string, count = 0) => (
    <a
      href={toHash(to)}
      aria-current={route.view === to.view ? 'page' : undefined}
      onClick={(event: MouseEvent) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return
        event.preventDefault()
        go(to)
      }}
    >
      {name}
      {count > 0 && (
        <span className="count" aria-label={`${count} due`}>
          {count}
        </span>
      )}
    </a>
  )

  return (
    <header className="bar">
      <a className="skip" href="#main">
        Skip to openings
      </a>
      <p className="brand">
        <img src="./icon.svg" alt="" width="26" height="26" />
        <span>Internship Radar</span>
      </p>
      <nav aria-label="Main">
        {link({ view: 'explore' }, 'Explore')}
        {link({ view: 'tracker', tab: 'due' }, 'Tracker', due)}
      </nav>
      {!ok && <p className="bar-note late">This browser isn't saving changes</p>}
      {ok && status && <About status={status} stale={stale} />}
      <button
        type="button"
        className="icon-btn"
        onClick={switchTheme}
        aria-label={theme === 'dark' ? 'Switch to light' : 'Switch to dark'}
      >
        <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
      </button>
    </header>
  )
}
