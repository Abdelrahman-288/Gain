import type { AppState } from '../shared/api'
import type { Reminders as Choice } from '../shared/progress'

/** Off until turned on, because they only work while Gain stays running. */
export function Reminders({ state, run }: { state: AppState; run: (work: () => Promise<string>) => void }) {
  const { reminders } = state.settings
  const save = (part: Partial<Choice>) => run(async () => (await window.gain.saveReminders({ ...reminders, ...part }), ''))
  const on = reminders.session || reminders.checkin || reminders.scan
  const line = (key: 'session' | 'checkin', time: 'sessionTime' | 'checkinTime', label: string, detail: string) => (
    <div className="reminder">
      <label className="option">
        <input type="checkbox" checked={reminders[key]} onChange={(e) => save({ [key]: e.target.checked })} />
        <span>{label}<small>{detail}</small></span>
      </label>
      <label>
        at <input type="time" aria-label={`Time for: ${label}`} value={reminders[time]} disabled={!reminders[key]} onChange={(e) => e.target.value && save({ [time]: e.target.value })} />
      </label>
    </div>
  )
  return (
    <>
      <h2>Reminders</h2>
      <p>With a reminder on, Gain keeps running when you close its window. You find it next to the clock.</p>
      {line('session', 'sessionTime', 'Log your session', "On training days, if you haven't logged yet")}
      {line('checkin', 'checkinTime', 'Weekly check-in', 'On Sundays')}
      <label className="option">
        <input type="checkbox" checked={reminders.scan} onChange={(e) => save({ scan: e.target.checked })} />
        <span>Body scan<small>Once, 4 weeks after your last scan, at the time of the check-in reminder</small></span>
      </label>
      <label className="option">
        <input type="checkbox" checked={reminders.startWithWindows} disabled={!on} onChange={(e) => save({ startWithWindows: e.target.checked })} />
        <span>Start Gain with Windows<small>Quietly, without opening its window</small></span>
      </label>
      {on && !reminders.startWithWindows && <p className="hint">Without this, reminders only come after you've opened Gain that day.</p>}
      {on && <div className="buttons"><button type="button" onClick={() => run(async () => (await window.gain.testReminder(), 'A test reminder was sent. If you see nothing, check that Do not disturb is off in Windows.'))}>Show a test reminder</button></div>}
    </>
  )
}
