import { useCallback, useEffect, useState } from 'react'
import type { AppState } from '../shared/api'
import { CheckinScreen } from './Checkin'
import { Coach } from './Coach'
import { Food } from './Food'
import { Log } from './Log'
import { Plan } from './Plan'
import { ProfileForm } from './ProfileForm'
import { Progress } from './Progress'
import { ScanScreen, useScans } from './Scan'
import { Settings } from './Settings'

const SCREENS = [
  { id: 'coach', name: 'Coach' },
  { id: 'plan', name: 'Plan & splits' },
  { id: 'log', name: 'Log session' },
  { id: 'checkin', name: 'Weekly check-in' },
  { id: 'progress', name: 'Progress' },
  { id: 'scan', name: 'Body scan' },
  { id: 'food', name: 'Food & budget' },
  { id: 'profile', name: 'My profile' },
  { id: 'settings', name: 'Settings' }
]

export function App() {
  const [state, setState] = useState<AppState | null>(null)
  const [screen, setScreen] = useState(() => SCREENS.find((s) => s.id === location.hash.slice(1))?.id ?? 'coach')
  const [error, setError] = useState<string | null>(null)
  // Changes after a restore, so open forms are rebuilt from the restored data.
  const [dataVersion, setDataVersion] = useState(0)

  const onError = useCallback((e: unknown) => setError(e instanceof Error ? e.message : String(e)), [])
  const refresh = useCallback(async () => setState(await window.gain.getState()), [])
  useEffect(() => void refresh().catch(onError), [refresh, onError])

  useEffect(() => window.gain.onOpen((id) => void refresh().then(() => setScreen(id)).catch(onError)), [refresh, onError])

  const scans = useScans(state, refresh, onError)

  const run = (work: () => Promise<void>) => void work().then(refresh).catch(onError)

  const alert = error && (
    <div role="alert" className="alert">
      <span>Something went wrong: {error}</span>
      <button type="button" onClick={() => setError(null)}>
        Dismiss
      </button>
    </div>
  )
  if (!state) return <main className="wizard">{alert}</main>

  const open = async (id: string) => {
    // The profile form keeps its own draft, so load the latest before showing it again.
    await refresh().catch(onError)
    setScreen(id)
  }

  const settings = (
    <Settings
      state={state}
      refresh={refresh}
      onError={onError}
      onRestored={async () => {
        await refresh()
        setDataVersion((v) => v + 1)
      }}
    />
  )
  const form = <ProfileForm key={`${dataVersion}-${state.settings.unit}`} state={state} onSaved={refresh} onError={onError} />

  if (!state.profile) {
    return (
      <main className="wizard">
        {alert}
        <header>
          <span className="brand">Gain</span>
          <button type="button" className="quiet" onClick={() => void open(screen === 'settings' ? 'coach' : 'settings')}>
            {screen === 'settings' ? 'Back to setup' : 'Units and restoring a backup'}
          </button>
        </header>
        {screen === 'settings' ? settings : form}
      </main>
    )
  }

  return (
    <div className="shell">
      <nav aria-label="Main" className="sidebar">
        <span className="brand">Gain</span>
        <ul>
          {SCREENS.map((s) => (
            <li key={s.id}>
              <button type="button" aria-current={screen === s.id ? 'page' : undefined} onClick={() => void open(s.id)}>
                {s.name}
                {s.id === 'scan' && scans.found.files.length > 0 && <small>{scans.found.files.length} new</small>}
              </button>
            </li>
          ))}
        </ul>
        {state.sample && <p className="sample">Sample data. Nothing here is yours.</p>}
        {state.backup.problem && (
          <button type="button" className="backup-warning" onClick={() => void open('settings')}>
            ⚠ Backup needs attention
          </button>
        )}
      </nav>
      {/* The key makes every screen start at its top. */}
      <main key={screen}>
        {alert}
        {screen === 'coach' && <Coach state={state} open={(id) => void open(id)} run={run} onError={onError} />}
        {screen === 'checkin' && <CheckinScreen key={dataVersion} state={state} run={run} open={(id) => void open(id)} onError={onError} />}
        {screen === 'progress' && <Progress key={dataVersion} state={state} scans={scans} run={run} onError={onError} />}
        {screen === 'scan' && <ScanScreen key={dataVersion} state={state} scans={scans} run={run} />}
        {screen === 'food' && <Food key={dataVersion} state={state} run={run} onError={onError} />}
        {screen === 'plan' && <Plan key={dataVersion} state={state} refresh={refresh} onError={onError} />}
        {screen === 'log' && <Log key={dataVersion} state={state} refresh={refresh} onError={onError} />}
        {screen === 'profile' && form}
        {screen === 'settings' && settings}
      </main>
    </div>
  )
}
