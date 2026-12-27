import { useState, type FormEvent, type ReactNode } from 'react'
import type { AppState } from '../shared/api'
import type { Run } from './meals'

const text = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** A form with password boxes. Shows its own problems, next to the boxes. */
function Secrets({ fields, button, onDone, cancel, children }: { fields: { name: string; label: string; plain?: boolean }[]; button: string; onDone: (values: Record<string, string>) => Promise<void>; cancel?: () => void; children?: ReactNode }) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const values = Object.fromEntries([...new FormData(e.currentTarget)].map(([k, v]) => [k, String(v)]))
    if (values.again !== undefined && values.again !== values.password) return setError("The two passwords aren't the same.")
    setBusy(true)
    setError(null)
    // Checking takes about a second on purpose: it makes guessing slow.
    onDone(values).catch((x) => setError(text(x))).finally(() => setBusy(false))
  }
  return (
    <form className="panel secrets" onSubmit={submit}>
      {children}
      {fields.map((f) => (
        <label key={f.name} className="field">
          {f.label}
          <input name={f.name} type={f.plain ? 'text' : 'password'} autoComplete="off" spellCheck={false} required aria-invalid={error ? true : undefined} />
        </label>
      ))}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="buttons">
        <button type="submit" className="primary" disabled={busy}>{busy ? 'One moment…' : button}</button>
        {cancel && <button type="button" className="quiet" onClick={cancel}>Cancel</button>}
      </div>
    </form>
  )
}

const NEW = [{ name: 'password', label: 'New password' }, { name: 'again', label: 'New password again' }]

/** Shown instead of photos and scans until the password is entered. */
export function Unlock({ run }: { run: Run }) {
  const [forgot, setForgot] = useState(false)
  // run() refreshes the screen, which then shows what was locked.
  const refresh = () => run(async () => {})
  return forgot ? (
    <Secrets key="code" button="Set new password" cancel={() => setForgot(false)} fields={[{ name: 'code', label: 'Recovery code', plain: true }, ...NEW]} onDone={async (v) => (await window.gain.newPassword(v.code!, v.password!), refresh())}>
      <h3>Use your recovery code</h3>
      <p className="hint">It has 20 letters and numbers. Without the password or this code, nobody can open these files, also not Gain.</p>
    </Secrets>
  ) : (
    <Secrets key="password" button="Unlock" fields={[{ name: 'password', label: 'Password' }]} onDone={async (v) => (await window.gain.unlock(v.password!), refresh())}>
      <h3>Photos and scans are locked</h3>
      <p className="hint">They stay open until you close Gain. <button type="button" className="quiet" onClick={() => setForgot(true)}>Forgot the password?</button></p>
    </Secrets>
  )
}

export function LockSettings({ state, refresh }: { state: AppState; refresh: () => Promise<void> }) {
  const [form, setForm] = useState<'on' | 'change' | 'off' | null>(null)
  const [code, setCode] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const finish = async (message: string) => {
    await refresh()
    setForm(null)
    setNotice(message)
  }
  const show = (f: typeof form) => {
    setForm(f)
    setNotice('')
  }
  return (
    <>
      <h2>Password for photos and scans</h2>
      {code ? (
        <div className="panel">
          <h3>Write down your recovery code</h3>
          <p className="code">{code}</p>
          <p className="warning">⚠ This is the only time you see it. If you lose both the password and this code, your photos and scans can't be recovered.</p>
          <div className="buttons">
            <button type="button" className="primary" onClick={() => { setCode(null); setNotice('The password is on.') }}>I've written it down</button>
            <button type="button" onClick={() => void window.gain.copyText(code)}>Copy</button>
          </div>
        </div>
      ) : (
        <>
          <p>{state.lock === 'off' ? 'Optional. Encrypts your photos and scans, also in backups. Everything else, such as weights and measurements, stays readable.' : `On. Your photos and scans are encrypted${state.lock === 'open' ? ', and open until you close Gain' : ''}.`}</p>
          {form === 'on' && (
            <Secrets button="Turn on password" fields={NEW} cancel={() => show(null)} onDone={async (v) => (setCode(await window.gain.turnOnLock(v.password!)), await finish(''))}>
              <p className="hint">At least 8 characters. Next you get a recovery code to write down.</p>
              {state.backup.cloud && <p className="hint">Your backup folder syncs online. The copies there are replaced, but your cloud account may keep old versions for a while. Empty its recycle bin too.</p>}
            </Secrets>
          )}
          {form === 'change' && <Secrets button="Change password" fields={[{ name: 'old', label: 'Current password or recovery code' }, ...NEW]} cancel={() => show(null)} onDone={async (v) => (await window.gain.newPassword(v.old!, v.password!), await finish('Password changed. The recovery code is still the same.'))} />}
          {form === 'off' && <Secrets button="Turn off password" fields={[{ name: 'password', label: 'Password' }]} cancel={() => show(null)} onDone={async (v) => (await window.gain.turnOffLock(v.password!), await finish('The password is off. Your photos and scans are no longer encrypted.'))} />}
          {!form && (
            <div className="buttons">
              {state.lock === 'off' && <button type="button" onClick={() => show('on')}>Set a password</button>}
              {state.lock === 'open' && <button type="button" onClick={() => void window.gain.lockNow().then(() => finish('Locked.'))}>Lock now</button>}
              {state.lock !== 'off' && <button type="button" onClick={() => show('change')}>Change password</button>}
              {state.lock !== 'off' && <button type="button" onClick={() => show('off')}>Turn off password</button>}
            </div>
          )}
          <p role="status">{notice}</p>
        </>
      )}
    </>
  )
}
