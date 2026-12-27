import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { nextScan } from '../core/checkin'
import { usable } from '../core/noise'
import { niceDate, toDate } from '../core/dates'
import type { AppState } from '../shared/api'
import { outdated } from '../scan/measure'
import { UNITS, UPS, type FoundScan, type Comparison, type Issue, type Places, type ReadAs, type Report, type Scan } from '../shared/scan'
import { RadioField } from './fields'
import { Unlock } from './Lock'
import { Changes, coloursOf, type Mode } from './Compare'
import { floorOf, Measurements, MovePlaces, TapeValues } from './Measurements'
import { bodyOf, type Run } from './meals'
import { longDate } from './Photos'
import { Viewer, type Edit } from './Viewer'

const LOOK_EVERY = 30_000
/** A file that may still be copying is looked at again sooner. */
const LOOK_AGAIN = 5_500

export type Scans = ReturnType<typeof useScans>
/** Lives in the app frame, so an import keeps going while you look at another screen. */
export function useScans(state: AppState | null, refresh: () => Promise<void>, onError: (e: unknown) => void) {
  const folder = state?.settings.scanFolder ?? null
  const [found, setFound] = useState<{ files: FoundScan[]; waiting: number; missing: boolean }>({ files: [], waiting: 0, missing: false })
  const [step, setStep] = useState<string | null>(null)
  /** The file Gain couldn't make sense of by itself. */
  const [unclear, setUnclear] = useState<string | null>(null)
  const [shown, setShown] = useState<string | null>(null)
  /** The scan that was just turned around to match the first one. */
  const [swapped, setSwapped] = useState<string | null>(null)

  const look = useCallback(async () => {
    const now = await window.gain.newScans()
    setFound(now)
    return now
  }, [])
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    let gone = false
    const again = async () => {
      const waiting = await look().then((f) => f.waiting, () => 0)
      if (!gone) timer = setTimeout(() => void again(), waiting ? LOOK_AGAIN : LOOK_EVERY)
    }
    void again()
    return () => {
      gone = true
      clearTimeout(timer)
    }
  }, [folder, look])
  useEffect(() => window.gain.onScanStep((s) => setStep((now) => now && s)), [])

  const start = (path: string, as: ReadAs | null = null) => {
    setStep('Starting')
    setUnclear(null)
    window.gain.importScan(path, as).then(async (r) => {
      if (r.kind === 'unclear') setUnclear(path)
      if (r.kind !== 'saved') return
      setShown(r.id)
      setSwapped(r.swapped ? r.id : null)
      await refresh()
      await look()
    }).catch(onError).finally(() => setStep(null))
  }
  /** Resolves to true once everything is measured and saved. */
  const measure = useCallback(async (places: Places | 'auto' | null) => {
    setStep('Measuring')
    try {
      const done = await window.gain.measureScans(places)
      if (done) await refresh()
      return done
    } catch (e) {
      onError(e)
      return false
    } finally {
      setStep(null)
    }
  }, [refresh, onError])
  /** `done` gets null when stopped or failed. */
  const compare = useCallback(async (id: string, before: string, done: (result: Comparison | null) => void) => {
    setStep('Comparing the two scans')
    try {
      done(await window.gain.compareScans(id, before))
    } catch (e) {
      onError(e)
      done(null)
    } finally {
      setStep(null)
    }
  }, [onError])
  // After an update, or a new height in the profile. Tried once: if it fails or is cancelled, there's a button.
  const old = state?.profile && state.lock !== 'locked' ? state.scans.filter((s) => outdated(s, state.profile!.about.heightCm)).map((s) => s.id).join() + state.profile.about.heightCm : ''
  const tried = useRef('')
  useEffect(() => {
    if (old.length < 10 || step !== null || tried.current === old) return
    tried.current = old
    void measure(null)
  }, [old, step, measure])
  const skip = (path: string) => void window.gain.skipScan(path).then(look).catch(onError)
  const pick = () => void window.gain.pickScan().then((path) => path && start(path)).catch(onError)
  return { found, step, unclear, shown, swapped, measure, compare, start, skip, pick, show: setShown, giveUp: () => setUnclear(null) }
}

export function ScanFolder({ state, run }: { state: AppState; run: Run }) {
  const folder = state.settings.scanFolder
  return (
    <>
      <p>{folder ? <>Gain looks for new scans in <strong className="path">{folder}</strong></> : 'Choose the folder your scans arrive in, for example in OneDrive or iCloud Drive. Gain then offers every new scan by itself.'}</p>
      <div className="buttons">
        <button type="button" onClick={() => run(async () => void (await window.gain.chooseScanFolder()))}>{folder ? 'Change scan folder' : 'Choose scan folder'}</button>
        {folder && <button type="button" className="quiet" onClick={() => run(() => window.gain.stopScanFolder())}>Stop looking</button>}
      </div>
    </>
  )
}

const QUALITY = { good: '✓ Good scan', warnings: '⚠ Usable, with warnings', poor: '✗ Poor scan' }
const HELP: Record<Issue, (r: Report) => string> = {
  height: (r) => `The scan is ${r.heightCm.toFixed(1)} cm tall, but your profile says ${r.expectedCm} cm. Check your height in My profile. If that's right, the scan is stretched or squashed: scan again, slower.`,
  holes: (r) => `About ${r.holePercent < 1.5 ? 1 : Math.round(r.holePercent)}% of the surface is missing. Move slower, and point the phone at every side, also from below and above.`,
  arms: () => 'Your arms touch your body in the scan, so they can\'t be told apart. Hold them out further. "How to scan" shows the pose.',
  'one-arm': () => 'One arm touches your body, or part of it is missing. Hold both arms out the same way.',
  legs: () => 'Your legs touch each other. Stand with your feet hip-width apart.',
  moved: () => 'Some of the surface is there twice, which happens when you move. Rest your eyes on one point and breathe calmly.',
  front: () => 'Gain couldn\'t tell which side is the front. Check the picture, and turn it around if needed.',
  'no-floor': () => 'The floor isn\'t in the scan, so Gain can\'t check that you stand straight. Include some floor around your feet.'
}

function Result({ scan, state, scans: { step, swapped, measure, compare }, run, earlier, against, onAgainst }: { scan: Scan; state: AppState; scans: Scans; run: Run; earlier: { scan: Scan; name: string }[]; against: Scan | undefined; onAgainst: (id: string) => void }) {
  const { report, measured } = scan
  const { scans } = state
  const [places, setPlaces] = useState<Places | null>(null)
  const [active, setActive] = useState<Edit['active']>(null)
  const move: Edit['onMove'] = (area, share) => setPlaces((now) => now && { ...now, [area]: share })
  const today = toDate(new Date())
  const [mode, setMode] = useState<Mode>('places')
  const [amount, setAmount] = useState(1)
  const [compared, setCompared] = useState<{ key: string; result: Comparison } | null>(null)
  const key = against ? `${scan.id} ${scan.turned} ${against.id} ${against.turned}` : ''
  const result = compared?.key === key ? compared.result : null
  const busy = step !== null
  useEffect(() => {
    if (mode === 'places' || !against || result || busy) return
    void compare(scan.id, against.id, (r) => (r ? setCompared({ key, result: r }) : setMode('places')))
  }, [mode, key, result, busy, compare])
  const floor = floorOf(scans)
  const floors = JSON.stringify(floor)
  const colours = useMemo(() => (mode === 'change' && result ? coloursOf(result, floor) : null), [mode, result, floors])
  const [deleting, setDeleting] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (deleting) dialog.current?.showModal()
    else dialog.current?.close()
  }, [deleting])
  const change = (part: Partial<Pick<Scan, 'date' | 'turned'>>) => run(() => window.gain.changeScan(scan.id, { date: scan.date, turned: scan.turned, ...part }))
  return (
    <div className="align scan">
      <div>
      {!places && against && report.quality !== 'poor' && <Changes mode={mode} onMode={setMode} result={result} floor={floor} earlier={earlier} against={against} onAgainst={onAgainst} amount={amount} onAmount={setAmount} date={scan.date} />}
      <Viewer key={scan.id} id={scan.id} turned={scan.turned} heightCm={report.heightCm} label={`3D body scan from ${longDate(scan.date)}`} measured={mode === 'places' ? measured : null} colours={colours}
        fade={mode === 'fade' && result && against ? { id: against.id, turned: against.turned, turn: result.turn, shift: result.shift, amount } : null}
        edit={places && { places, active, onActive: setActive, onMove: move }} />
      </div>
      {places ? (
        <MovePlaces places={places} height={measured!.height} busy={step !== null} count={scans.length} onMove={move} onActive={setActive}
          onCancel={() => setPlaces(null)} onSave={(to) => void measure(to).then((done) => done && setPlaces(null))} />
      ) : <div>
        {swapped === scan.id && <p className="notice" role="status">Front and back were the other way around than in your first scan, so Gain swapped them.</p>}
        <h3 className={report.quality === 'good' ? 'up' : 'warning'}>{QUALITY[report.quality]}</h3>
        {report.quality === 'poor' && <p>This scan is too poor to trust, so it isn't compared with others. Scan again if you can, and delete this one. Or enter tape values for this date below.</p>}
        {report.issues.length > 0 && <ul className="issues">{report.issues.map((i) => <li key={i}>{HELP[i](report)}</li>)}</ul>}
        <dl className="lines">
          <dt>Height</dt><dd>{report.heightCm.toFixed(1)} cm <small>(profile: {report.expectedCm} cm)</small></dd>
          <dt>Detail</dt><dd>{report.triangles.toLocaleString('en-GB')} triangles</dd>
          <dt>File</dt><dd className="path">{scan.name}</dd>
        </dl>
        <label>
          Scanned on
          <input type="date" value={scan.date} max={today} onChange={(e) => {
            const date = e.target.value
            // Typing a year passes through 0002, 0020 and 0202.
            if (date >= '2000' && date <= today) change({ date })
          }} />
        </label>
        <div className="buttons">
          {measured && report.quality !== 'poor' && <button type="button" onClick={() => (setMode('places'), setPlaces(state.places ?? measured.places))}>Move the measuring places</button>}
          <button type="button" onClick={() => change({ turned: !scan.turned })}>Swap front and back</button>
          <button type="button" className="quiet" onClick={() => setDeleting(true)}>Delete scan</button>
        </div>
        {scans.length === 1 && scan.date === today && <p className="hint">Scan a second time today if you can. Two scans on the first day show how exact your scans are.</p>}
        {usable(scans)[0]?.id === scan.id && usable(scans).length === 1 && <p className="hint">The rings show where Gain measures. Check them once: all later scans use the same places.</p>}
      </div>}
      <dialog ref={dialog} aria-labelledby="delete-scan" onClose={() => setDeleting(false)}>
        <h2 id="delete-scan">Delete this scan?</h2>
        <p>The scan from {longDate(scan.date)} is deleted here and from your backup folder. This can't be undone. The file in your scan folder stays.</p>
        <div className="buttons">
          <button type="button" onClick={() => setDeleting(false)}>Cancel</button>
          <button type="button" className="primary" onClick={() => run(async () => (await window.gain.deleteScan(scan.id), setDeleting(false)))}>Delete scan</button>
        </div>
      </dialog>
    </div>
  )
}

const UNIT_NAMES = { m: 'Metres', cm: 'Centimetres', mm: 'Millimetres', in: 'Inches' }
/** Only asked when nobody of about the right height was found. */
function Unclear({ path, height, onRead, onCancel }: { path: string; height: number; onRead: (as: ReadAs) => void; onCancel: () => void }) {
  const [as, setAs] = useState<ReadAs>({ unit: 'm', up: 'y' })
  return (
    <div className="panel" role="group" aria-labelledby="unclear">
      <h3 id="unclear">Gain couldn't find you in this scan</h3>
      <p>Nobody of about {height} cm is standing in {path.split(/[\\/]/).at(-1)}. First check your height in My profile, and that your whole body is in the scan. If both are right, tell Gain how to read the file.</p>
      <RadioField label="Unit in the file" value={as.unit} onChange={(unit) => setAs({ ...as, unit })} options={UNITS.map((value) => ({ value, label: UNIT_NAMES[value] }))} />
      <RadioField label="Which direction is up?" value={as.up} onChange={(up) => setAs({ ...as, up })} options={UPS.map((value) => ({ value, label: value.length > 1 ? `${value[1]!.toUpperCase()}, upside down` : value.toUpperCase() }))} />
      <div className="buttons">
        <button type="button" className="primary" onClick={() => onRead(as)}>Try again</button>
        <button type="button" className="quiet" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  )
}

function Pose() {
  return (
    <svg className="pose" viewBox="0 0 240 300" role="img" aria-label="The pose from the front: standing tall, feet hip-width apart, straight arms held 30 to 45 degrees away from the body, palms facing your legs.">
      <g className="person">
        <circle cx="120" cy="38" r="19" />
        <path d="M120 60 V72" strokeWidth="16" />
        <path d="M100 88 Q120 78 140 88 L136 160 H104 Z" strokeWidth="14" />
        <path d="M94 90 L46 158 M146 90 L194 158" strokeWidth="16" />
        <path d="M107 166 L100 270 M133 166 L140 270" strokeWidth="22" />
        <path d="M98 278 H92 M142 278 H148" strokeWidth="14" />
      </g>
      <g className="marks">
        <path d="M94 90 V158 M146 90 V158" strokeDasharray="4 4" />
        <path d="M94 146 A56 56 0 0 1 62 136 M146 146 A56 56 0 0 0 178 136" />
        <path d="M20 284 H220" />
      </g>
      <text x="196" y="112">30–45°</text>
    </svg>
  )
}

function Guide({ open }: { open: boolean }) {
  return (
    <details open={open}>
      <summary>How to scan with your iPhone</summary>
      <div className="guide">
        <Pose />
        <div>
          <h3>Every time the same</h3>
          <ul className="bullets">
            <li>In the morning, before eating and before training.</li>
            <li>The same tight shorts, no shirt, hair flat.</li>
            <li>The same spot, with even light and some free floor around you.</li>
            <li>Stand tall and relaxed, feet hip-width apart. Hold your arms out as in the picture and don't tense your muscles.</li>
          </ul>
        </div>
      </div>
      <h3>1. Get an app</h3>
      <p><strong>3d Scanner App</strong> first: it uses LiDAR and lists OBJ and GLB as export formats. If it gives you trouble, try <strong>Scaniverse</strong>. Polycam's free plan only exports GLB and glTF, which also works. These apps change often. This was looked up in December 2026.</p>
      <h3>2. Scan</h3>
      <ul className="bullets">
        <li><strong>With a helper (try this first):</strong> stand still while they walk slowly around you, about 1 to 1.5 m away. One round at chest height, one lower for the legs. About a minute in total.</li>
        <li><strong>Alone:</strong> put the phone upright on a tripod or shelf at chest height, about 1.5 m away. Turn slowly in place, in small steps, keeping your arms still.</li>
        <li>Standing still should give a cleaner scan, because arms drift when you turn. Gain hasn't been tested with both ways, so try each on your first day and keep the one that looks better.</li>
        <li>Scan twice on the first day. That shows how much two scans of the same body differ.</li>
      </ul>
      <h3>3. Export</h3>
      <p>Export the scan as a <strong>mesh</strong>, in <strong>GLB</strong> or <strong>OBJ</strong>. Not as USDZ, point cloud or splat: Gain can't use those. PLY works only if it's a mesh.</p>
      <h3>4. Get it onto this laptop</h3>
      <ul className="bullets">
        <li><strong>Easiest:</strong> save it to a OneDrive or iCloud Drive folder, and choose that folder above. This does put the scan in that cloud account, so delete it there once it's in Gain.</li>
        <li><strong>More private:</strong> connect the iPhone with a cable and copy the file. AirDrop doesn't work with Windows.</li>
      </ul>
    </details>
  )
}

export function ScanScreen({ state, scans, run }: { state: AppState; scans: Scans; run: Run }) {
  const { found, step, unclear } = scans
  const list = state.scans.toReversed()
  const shown = list.find((s) => s.id === scans.shown) ?? list[0]
  const [picked, setPicked] = useState<string | null>(null)
  const earlier = shown ? usable(state.scans).filter((s) => s.date < shown.date).toReversed() : []
  const against = earlier.find((s) => s.id === picked) ?? earlier[0]
  const due = nextScan(state.scans)
  const today = toDate(new Date())
  const names = (s: Scan) => {
    const same = state.scans.filter((x) => x.date === s.date)
    return longDate(s.date) + (same.length > 1 ? `, scan ${same.indexOf(s) + 1}` : '')
  }
  if (state.lock === 'locked') {
    return (
      <section className="wide">
        <h1>Body scan</h1>
        <Unlock run={run} />
      </section>
    )
  }
  return (
    <section className="wide">
      <h1>Body scan</h1>
      <p className="intro">Accurate to roughly ±1 cm. Shows size and shape only, not muscle versus fat. Trust the trend over 2-3 scans.</p>
      {found.files.length > 0 && !step && (
        <div className="panel">
          <h3>{found.files.length === 1 ? 'New scan found' : `${found.files.length} new scans found`}</h3>
          <ul className="photo-list new-scans">
            {found.files.map((f) => (
              <li key={f.path}>
                <span className="path">{f.name} <small>{niceDate(f.date)}, {f.sizeMb < 0.1 ? 'under 0.1' : f.sizeMb} MB</small></span>
                <button type="button" className="primary" aria-label={`Import ${f.name}`} onClick={() => scans.start(f.path)}>Import</button>
                <button type="button" className="quiet" aria-label={`Skip ${f.name}`} onClick={() => scans.skip(f.path)}>Skip</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {step && (
        <div className="notice">
          <span role="status">{step}… <small>This can take a minute. You can keep using Gain.</small></span>
          <button type="button" onClick={() => void window.gain.cancelScan()}>Cancel</button>
        </div>
      )}
      {unclear && <Unclear key={unclear} path={unclear} height={state.profile!.about.heightCm} onRead={(as) => scans.start(unclear, as)} onCancel={scans.giveUp} />}
      {shown && (
        <>
          {list.length > 1 && (
            <label className="field">
              Scan
              <select value={shown.id} onChange={(e) => scans.show(e.target.value)}>
                {list.map((s) => <option key={s.id} value={s.id}>{names(s)}</option>)}
              </select>
            </label>
          )}
          <Result key={shown.id} scan={shown} state={state} scans={scans} run={run} earlier={earlier.map((s) => ({ scan: s, name: names(s) }))} against={against} onAgainst={setPicked} />
          {!step && state.scans.some((s) => outdated(s, state.profile!.about.heightCm)) && (
            <div className="notice">
              <span>Some scans still have to be measured.</span>
              <button type="button" onClick={() => void scans.measure(null)}>Measure now</button>
            </div>
          )}
          {shown.report.quality !== 'poor' && shown.measured && <Measurements scans={state.scans} date={shown.date} against={against?.date ?? null} growth={bodyOf(state, today).growth} />}
        </>
      )}
      <TapeValues key={shown?.report.quality === 'poor' ? shown.date : 'today'} tape={state.tape} date={shown?.report.quality === 'poor' ? shown.date : today} open={shown?.report.quality === 'poor'} run={run} />
      <h2>{shown ? 'Add a scan' : 'Add your first scan'}</h2>
      {due !== null && <p>{due <= today ? 'Your next scan is due.' : `The next one is due on ${niceDate(due)}.`} Every 4 weeks is enough: muscle changes slowly.</p>}
      <div className="buttons">
        <button type="button" className={shown ? '' : 'primary'} disabled={step !== null} onClick={scans.pick}>Import a scan file</button>
      </div>
      <ScanFolder state={state} run={run} />
      {found.missing && <p className="warning">⚠ This folder can't be found. Choose it again.</p>}
      {found.waiting > 0 && <p className="hint" role="status">A new file is still being copied. Gain offers it once it's complete.</p>}
      <Guide open={!shown} />
    </section>
  )
}
