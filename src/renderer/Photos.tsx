import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { niceDate, toDate } from '../core/dates'
import { NO_ALIGN, POSES, type Align, type Photo, type Pose } from '../shared/progress'
import { TextField } from './fields'
import type { Run } from './meals'

const MAX_SIDE = 2000
const COUNTDOWN = 10
export const longDate = (date: string) => `${niceDate(date)} ${date.slice(0, 4)}`

/** Any picture as an upright JPEG without its location and other hidden details. */
async function toJpeg(file: File): Promise<Uint8Array<ArrayBuffer>> {
  let blob: Blob = file
  const start = new TextDecoder('latin1').decode(await file.slice(4, 12).arrayBuffer())
  if (/^ftyp(hei|hev|mif|msf)/.test(start)) blob = new Blob([await window.gain.heicToJpeg(new Uint8Array(await file.arrayBuffer()))])
  const bitmap = await createImageBitmap(blob).catch(() => {
    throw new Error(`${file.name} isn't a photo Gain can read. Use JPEG, PNG or HEIC.`)
  })
  return draw(bitmap, bitmap.width, bitmap.height)
}

async function draw(source: CanvasImageSource, width: number, height: number): Promise<Uint8Array<ArrayBuffer>> {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height))
  const canvas = new OffscreenCanvas(Math.round(width * scale), Math.round(height * scale))
  canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height)
  return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 })).arrayBuffer())
}

const styleOf = (a: Align) => ({ transform: `translate(${a.x * 100}%, ${a.y * 100}%) scale(${a.scale})` })

/** One stored photo, lined up as saved. Goes inside a .frame. */
export function Picture({ photo, className }: { photo: Photo; className?: string }) {
  const [url, setUrl] = useState<string | null>(null)
  const [missing, setMissing] = useState(false)
  useEffect(() => {
    let made: string | null = null
    let gone = false
    window.gain.readPhoto(photo.id).then((bytes) => {
      if (gone) return
      if (!bytes) return setMissing(true)
      made = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }))
      setUrl(made)
    }, () => setMissing(true))
    return () => {
      gone = true
      if (made) URL.revokeObjectURL(made)
    }
  }, [photo.id])
  if (missing) return <p className="hint">This photo's file is missing.</p>
  return url && <img className={className} src={url} alt={`${photo.pose} photo, ${longDate(photo.date)}`} style={styleOf(photo.align)} />
}

/** Moves a new photo until it matches the earlier one, which lies see-through on top. */
function AlignEditor({ picture, earlier, start, onSave, onCancel, saveLabel }: { picture: (a: Align) => ReactNode; earlier: Photo | null; start: Align; onSave: (a: Align) => void; onCancel: () => void; saveLabel: string }) {
  const [align, setAlign] = useState(start)
  const [strength, setStrength] = useState(50)
  const id = useId()
  const slider = (key: keyof Align, label: string, min: number, max: number) => (
    <label>
      {label}
      <input type="range" min={min} max={max} step={0.005} value={align[key]} onChange={(e) => setAlign({ ...align, [key]: Number(e.target.value) })} />
    </label>
  )
  return (
    <div className="align">
      <div className="frame">
        {picture(align)}
        {earlier && <div className="ghost" style={{ opacity: strength / 100 }}><Picture photo={earlier} /></div>}
      </div>
      <div role="group" aria-labelledby={id}>
        <h3 id={id}>{earlier ? `Line it up with ${longDate(earlier.date)}` : 'Place yourself in the middle'}</h3>
        <p className="hint">{earlier ? 'The earlier photo lies see-through on top. Match your shoulders and hips.' : 'Later photos are lined up with this one.'}</p>
        {slider('x', 'Left and right', -0.5, 0.5)}
        {slider('y', 'Up and down', -0.5, 0.5)}
        {slider('scale', 'Size', 0.5, 2)}
        {earlier && (
          <label>
            Earlier photo
            <input type="range" min={0} max={100} value={strength} onChange={(e) => setStrength(Number(e.target.value))} />
          </label>
        )}
        <div className="buttons">
          <button type="button" className="primary" onClick={() => onSave(align)}>{saveLabel}</button>
          <button type="button" onClick={() => setAlign(NO_ALIGN)}>Reset</button>
          <button type="button" className="quiet" onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </div>
  )
}

function Camera({ earlier, onTaken, onCancel, onError }: { earlier: Photo | null; onTaken: (jpeg: Uint8Array<ArrayBuffer>) => void; onCancel: () => void; onError: (e: unknown) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [ready, setReady] = useState(false)
  const [left, setLeft] = useState<number | null>(null)
  const [problem, setProblem] = useState(false)
  useEffect(() => {
    let stream: MediaStream | null = null
    let gone = false
    navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 } } }).then((s) => {
      stream = s
      // Closed before Windows answered: the camera light must not stay on.
      if (gone) s.getTracks().forEach((t) => t.stop())
      else video.current!.srcObject = s
    }, () => setProblem(true))
    return () => {
      gone = true
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [])
  useEffect(() => {
    if (left === null) return
    if (left > 0) {
      const timer = setTimeout(() => setLeft(left - 1), 1000)
      return () => clearTimeout(timer)
    }
    const v = video.current!
    // The preview shows the middle 3:4 part, so that is what is kept.
    const width = Math.min(v.videoWidth, (v.videoHeight * 3) / 4)
    createImageBitmap(v, (v.videoWidth - width) / 2, 0, width, v.videoHeight).then((b) => draw(b, b.width, b.height)).then(onTaken).catch(onError)
  }, [left, onTaken, onError])
  if (problem) {
    return (
      <div>
        <p className="warning" role="alert">⚠ The camera can't be used. Check that it's connected, that no other app is using it, and that Windows Settings, Privacy, Camera allows desktop apps.</p>
        <button type="button" onClick={onCancel}>Back</button>
      </div>
    )
  }
  return (
    <div className="align">
      {/* Mirrored like a mirror, with the earlier photo mirrored too. */}
      <div className="frame mirror">
        <video ref={video} autoPlay muted playsInline onLoadedData={() => setReady(true)} aria-label="Camera picture" />
        {earlier && <div className="ghost" style={{ opacity: 0.4 }}><Picture photo={earlier} /></div>}
        {left !== null && left > 0 && <strong className="count" role="timer">{left}</strong>}
      </div>
      <div>
        <h3>{earlier ? `Match your pose from ${longDate(earlier.date)}` : 'Stand so your whole body fits'}</h3>
        <p className="hint">Same spot, same light, same clothes. You have {COUNTDOWN} seconds to get into place.</p>
        <div className="buttons">
          <button type="button" className="primary" disabled={!ready || left !== null} onClick={() => setLeft(COUNTDOWN)}>Take photo in {COUNTDOWN} seconds</button>
          <button type="button" className="quiet" onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </div>
  )
}

const earlierThan = (photos: Photo[], pose: Pose, date: string) => photos.filter((p) => p.pose === pose && p.date < date).at(-1) ?? null

/** Front, side and back photos for one day. */
export function PhotoDay({ photos, date, run, onError }: { photos: Photo[]; date: string; run: Run; onError: (e: unknown) => void }) {
  const [step, setStep] = useState<{ pose: Pose; jpeg: Uint8Array<ArrayBuffer> | null; url?: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const url = step?.url
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url])
  // Steady functions, because the camera's countdown must not restart when this redraws.
  const pose = step?.pose
  const [taken] = useState(() => (jpeg: Uint8Array<ArrayBuffer>) => setStep((s) => s && { pose: s.pose, jpeg, url: URL.createObjectURL(new Blob([jpeg], { type: 'image/jpeg' })) }))
  const done = () => setStep(null)

  if (step && pose) {
    const earlier = earlierThan(photos, pose, date)
    const { jpeg } = step
    return (
      <div className="panel">
        <h3>{pose[0]!.toUpperCase() + pose.slice(1)} photo</h3>
        {!jpeg ? (
          <Camera earlier={earlier} onTaken={taken} onCancel={done} onError={onError} />
        ) : (
          <AlignEditor
            earlier={earlier}
            start={NO_ALIGN}
            saveLabel="Save photo"
            picture={(a) => <img src={url} alt="New photo" style={styleOf(a)} />}
            onCancel={done}
            onSave={(align) => run(async () => {
              const old = photos.filter((p) => p.pose === pose && p.date === date)
              await window.gain.addPhoto({ id: crypto.randomUUID(), date, pose, align }, jpeg)
              for (const p of old) await window.gain.deletePhoto(p.id)
              done()
            })}
          />
        )}
      </div>
    )
  }
  return (
    <ul className="poses">
      {POSES.map((p) => {
        const now = photos.find((x) => x.pose === p && x.date === date)
        const earlier = earlierThan(photos, p, date)
        return (
          <li key={p}>
            <h3>{p[0]!.toUpperCase() + p.slice(1)}</h3>
            <div className="frame">{now ? <Picture key={now.id} photo={now} /> : earlier ? <div className="ghost" style={{ opacity: 0.25 }}><Picture key={earlier.id} photo={earlier} /></div> : null}</div>
            <p className="hint">{now ? '✓ Added' : earlier ? `Last: ${longDate(earlier.date)}` : 'No photo yet'}</p>
            <div className="buttons">
              <label className="file">
                {now ? 'Replace' : 'Choose photo'}
                <input
                  type="file"
                  aria-label={`${now ? 'Replace' : 'Choose'} ${p} photo`}
                  accept="image/*,.heic,.heif"
                  disabled={busy}
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (!file) return
                    setBusy(true)
                    toJpeg(file).then((jpeg) => setStep({ pose: p, jpeg, url: URL.createObjectURL(new Blob([jpeg], { type: 'image/jpeg' })) })).catch(onError).finally(() => setBusy(false))
                  }}
                />
              </label>
              <button type="button" aria-label={`Use camera for ${p} photo`} disabled={busy} onClick={() => setStep({ pose: p, jpeg: null })}>Use camera</button>
            </div>
          </li>
        )
      })}
      {busy && <li role="status">Reading the photo…</li>}
    </ul>
  )
}

/** Two dates of one pose on top of each other, with a line to drag. */
export function Compare({ photos, run }: { photos: Photo[]; run: Run }) {
  const [pose, setPose] = useState<Pose>(photos.at(-1)?.pose ?? 'front')
  const list = photos.filter((p) => p.pose === pose)
  const [ids, setIds] = useState<{ before?: string; after?: string }>({})
  const [split, setSplit] = useState(50)
  const [aligning, setAligning] = useState<Photo | null>(null)
  const [deleting, setDeleting] = useState<Photo | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (deleting) dialog.current?.showModal()
    else dialog.current?.close()
  }, [deleting])
  const after = list.find((p) => p.id === ids.after) ?? list.at(-1)
  const before = list.find((p) => p.id === ids.before) ?? list[0]
  const pick = (label: string, value: Photo, key: 'before' | 'after') => (
    <label>
      {label}
      <select value={value.id} onChange={(e) => setIds({ ...ids, [key]: e.target.value })}>
        {list.map((p) => <option key={p.id} value={p.id}>{longDate(p.date)}</option>)}
      </select>
    </label>
  )
  return (
    <>
      <div className="tabs" role="group" aria-label="Pose">
        {POSES.map((p) => (
          <button key={p} type="button" aria-pressed={p === pose} onClick={() => { setPose(p); setIds({}); setAligning(null) }}>{p[0]!.toUpperCase() + p.slice(1)}</button>
        ))}
      </div>
      {!before || !after ? (
        <p className="hint">No {pose} photos yet.</p>
      ) : aligning ? (
        <AlignEditor
          key={aligning.id}
          earlier={earlierThan(photos, pose, aligning.date)}
          start={aligning.align}
          saveLabel="Save position"
          picture={(a) => <Picture photo={{ ...aligning, align: a }} />}
          onCancel={() => setAligning(null)}
          onSave={(align) => run(async () => (await window.gain.alignPhoto(aligning.id, align), setAligning(null)))}
        />
      ) : (
        <div className="align">
          <div>
            <div className="frame">
              <Picture key={before.id} photo={before} />
              {before !== after && (
                <>
                  <div className="over" style={{ clipPath: `inset(0 0 0 ${split}%)` }}><Picture key={after.id} photo={after} /></div>
                  <span className="split" style={{ left: `${split}%` }} />
                  <span className="tag">{niceDate(before.date).slice(4)}</span>
                  <span className="tag right">{niceDate(after.date).slice(4)}</span>
                </>
              )}
            </div>
            {before !== after && <input type="range" aria-label="Move between the earlier and the later photo" min={0} max={100} value={split} onChange={(e) => setSplit(Number(e.target.value))} />}
          </div>
          <div>
            {list.length < 2 ? <p className="hint">Add a second {pose} photo on another day to compare.</p> : <>{pick('Earlier', before, 'before')}{pick('Later', after, 'after')}</>}
            <ul className="photo-list">
              {list.toReversed().map((p) => (
                <li key={p.id}>
                  <span>{longDate(p.date)}</span>
                  <button type="button" className="quiet" aria-label={`Line up photo from ${longDate(p.date)}`} onClick={() => setAligning(p)}>Line up</button>
                  <button type="button" className="quiet" aria-label={`Delete photo from ${longDate(p.date)}`} onClick={() => setDeleting(p)}>Delete</button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      <dialog ref={dialog} aria-labelledby="delete-title" onClose={() => setDeleting(null)}>
        <h2 id="delete-title">Delete this photo?</h2>
        <p>{deleting && `The ${deleting.pose} photo from ${longDate(deleting.date)}`} is deleted here and from your backup folder. This can't be undone.</p>
        <div className="buttons">
          <button type="button" onClick={() => setDeleting(null)}>Cancel</button>
          <button type="button" className="primary" onClick={() => deleting && run(async () => (await window.gain.deletePhoto(deleting.id), setDeleting(null)))}>Delete photo</button>
        </div>
      </dialog>
    </>
  )
}

/** Photos for any day, also old ones. */
export function AddPhotos({ photos, run, onError }: { photos: Photo[]; run: Run; onError: (e: unknown) => void }) {
  const today = toDate(new Date())
  const [date, setDate] = useState(today)
  const valid = date >= '2000' && date <= today
  return (
    <details>
      <summary>Add photos</summary>
      <TextField label="Taken on" type="date" value={date} onChange={setDate} error={valid ? undefined : 'Choose a day up to today.'} />
      {valid && <PhotoDay key={date} photos={photos} date={date} run={run} onError={onError} />}
    </details>
  )
}
