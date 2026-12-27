import { useEffect, useRef, useState } from 'react'
import type { AppState, BackupInfo } from '../shared/api'
import { RadioField } from './fields'
import { Import } from './Import'
import { LockSettings } from './Lock'
import { Reminders } from './Reminders'
import { ScanFolder } from './Scan'

const when = (b: BackupInfo) => new Date(b.when).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
const PLACES = { chosen: 'in your backup folder', local: 'on this laptop' }

export function Settings({ state, refresh, onRestored, onError }: { state: AppState; refresh: () => Promise<void>; onRestored: () => Promise<void>; onError: (e: unknown) => void }) {
  const { settings, backup } = state
  const [backups, setBackups] = useState<BackupInfo[]>([])
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  /** What to restore after confirming: a backup, or 'file' to browse for one. */
  const [pending, setPending] = useState<BackupInfo | 'file' | null>(null)
  const confirm = useRef<HTMLDialogElement>(null)

  useEffect(() => void window.gain.listBackups().then(setBackups).catch(onError), [state, onError])
  useEffect(() => {
    if (pending) confirm.current?.showModal()
    else confirm.current?.close()
  }, [pending])

  const run = async (work: () => Promise<string>) => {
    setBusy(true)
    setNotice('')
    try {
      setNotice(await work())
    } catch (e) {
      onError(e)
    } finally {
      setBusy(false)
    }
  }

  const restore = (what: BackupInfo | 'file') =>
    run(async () => {
      setPending(null)
      if (!(await window.gain.restore(what === 'file' ? null : what.id))) return ''
      await onRestored()
      return 'Restored. A copy of your earlier data was kept on this laptop.'
    })

  return (
    <section>
      <h1>Settings</h1>

      <h2>Units</h2>
      <RadioField
        label="Show weights in"
        value={settings.unit}
        onChange={(unit) => void run(async () => (await window.gain.setUnit(unit), await refresh(), ''))}
        options={[{ value: 'kg', label: 'Kilograms (kg)' }, { value: 'lb', label: 'Pounds (lb)' }]}
      />

      {state.profile && (
        <>
          <Reminders state={state} run={(work) => void run(async () => {
            const text = await work()
            await refresh()
            return text
          })} />
          <h2>Scan folder</h2>
          <ScanFolder state={state} run={(work) => void run(async () => (await work(), await refresh(), ''))} />
          <LockSettings state={state} refresh={refresh} />
          <h2>Import past training</h2>
          <Import state={state} refresh={refresh} onError={onError} />
        </>
      )}

      <h2>Backup</h2>
      <p>A backup is made on each day you use Gain. The last 14 days and 12 months are kept.</p>
      {backup.problem && <p className="warning">⚠ {backup.problem}</p>}
      <dl className="lines">
        <dt>Last backup</dt>
        <dd>{backup.last ? `${when(backup.last)}, ${PLACES[backup.last.place]}` : 'None yet'}</dd>
        <dt>Saved to</dt>
        <dd className="path">{settings.backupFolder ?? backup.localFolder}</dd>
      </dl>
      {!settings.backupFolder && <p className="warning">⚠ Backups are only on this laptop. Choose a USB drive or OneDrive folder so you're covered if the laptop breaks.</p>}
      {backup.cloud && <p className="warning">⚠ This folder syncs online, so a copy of your data{settings.backupPhotos && ', photos and scans'} will be in that cloud account.{settings.backupPhotos && state.lock === 'off' && ' Turn off photos and scans below, or set a password above to encrypt them.'}</p>}
      {settings.backupFolder && (
        <label className="option">
          <input type="checkbox" checked={settings.backupPhotos} onChange={(e) => {
            const on = e.target.checked
            void run(async () => (await window.gain.setBackupPhotos(on), await refresh(), on ? 'Photos and scans are in your backup folder too.' : 'New photos and scans stay only on this laptop. Copies already in the backup folder were not deleted.'))
          }} />
          <span>Back up photos and scans too<small>Without this, they are lost if the laptop breaks</small></span>
        </label>
      )}
      <div className="buttons">
        <button type="button" disabled={busy} onClick={() => void run(async () => ((await window.gain.chooseBackupFolder()) ? (await refresh(), 'Backup folder changed.') : ''))}>
          Choose backup folder
        </button>
        <button type="button" disabled={busy} onClick={() => void run(async () => (await window.gain.backupNow(), await refresh(), 'Backup finished.'))}>
          Back up now
        </button>
      </div>
      <p role="status">{notice}</p>

      <h2>Restore</h2>
      <p>Goes back to an earlier copy. What you have now is saved first.</p>
      {backups.length > 0 && (
        <ul className="backups">
          {backups.map((b) => (
            <li key={b.id}>
              <span>
                {when(b)} <small>{PLACES[b.place]}</small>
              </span>
              <button type="button" disabled={busy} aria-label={`Restore ${when(b)}`} onClick={() => setPending(b)}>
                Restore
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" disabled={busy} onClick={() => setPending('file')}>
        Restore from a file
      </button>

      <p className="hint version">Gain {state.version}</p>

      <dialog ref={confirm} aria-labelledby="confirm-title" onClose={() => setPending(null)}>
        <h2 id="confirm-title">Replace your current data?</h2>
        <p>
          {pending && pending !== 'file' ? `Gain will go back to ${when(pending)}.` : 'You choose the backup file next.'} Anything entered since that
          backup won't be in it. A copy of your current data is saved first.
        </p>
        <div className="buttons">
          <button type="button" onClick={() => setPending(null)}>
            Cancel
          </button>
          <button type="button" className="primary" onClick={() => pending && void restore(pending)}>
            {pending === 'file' ? 'Choose file' : 'Restore'}
          </button>
        </div>
      </dialog>
    </section>
  )
}
