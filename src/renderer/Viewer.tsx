import { useEffect, useRef, useState } from 'react'
import { girthAt, HALF_TURN, slicer, type Slice } from '../scan/measure'
import { AREAS, areaOf, PLACE_LIMITS, SITES, type Area, type Measured, type Places } from '../shared/scan'
import { BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, DirectionalLight, GridHelper, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, Scene, TubeGeometry, Vector3, WebGLRenderer } from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { across, transform, unpackMesh, type Mesh as Shape } from '../scan/mesh'

/** Degrees around the body. The person's own left is on the right when seen from the front. */
export const SIDES = [['Front', 0], ['Left side', 90], ['Back', 180], ['Right side', -90]] as const

/** How close to a ring you have to press, in pixels. */
const GRAB = 16

export type Edit = { places: Places; /** The one shown brighter. */ active: Area | null; onActive: (area: Area) => void; onMove: (area: Area, share: number) => void }
/** Another scan to fade from. 0 = only the other one, 1 = only this one. */
export type Fade = { id: string; turned: boolean; turn: number[]; shift: [number, number, number]; amount: number }
type Props = { /** One colour per point, or null for plain. */ colours?: Float32Array | null; fade?: Fade | null; id: string; turned: boolean; heightCm: number; label: string; measured: Measured | null; edit: Edit | null }

/** Opened once per scan (use the scan's id as key). */
export function Viewer({ id, turned, heightCm, label, measured, edit, colours = null, fade = null }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const view = useRef<{ look: (degrees: number) => void; move: (degrees: number, zoom: number) => void; turn: (on: boolean) => void; rings: () => void; paint: (colours: Float32Array | null) => void; other: (shape: Shape | null) => void; mix: (amount: number) => void } | null>(null)
  // Read by the 3D view, which is only started once.
  const now = useRef({ turned, measured, edit })
  now.current = { turned, measured, edit }
  const [status, setStatus] = useState<'loading' | 'ready' | string>('loading')

  useEffect(() => {
    const host = box.current!
    let gone = false
    let clean = () => {}
    const start = (bytes: Uint8Array) => {
      const shape = unpackMesh(bytes)
      const geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(shape.positions, 3)).setIndex(new BufferAttribute(shape.indices, 1))
      geometry.computeVertexNormals()
      const material = new MeshStandardMaterial({ color: '#b9bfae', roughness: 0.85, side: 2 })
      const body = new Mesh(geometry, material)
      // For fading, each body first fills in only its depth. Otherwise you'd see its own back through its front.
      const depth = new MeshBasicMaterial({ colorWrite: false, transparent: true })
      const bodyDepth = new Mesh(geometry, depth)
      const otherMaterial = new MeshStandardMaterial({ color: '#8fa3b8', roughness: 0.85, side: 2, transparent: true })
      const [other, otherDepth] = [new Mesh(new BufferGeometry(), otherMaterial), new Mesh(new BufferGeometry(), depth)]
      ;[otherDepth, other, bodyDepth, body].forEach((m, i) => (m.renderOrder = i + 1))
      bodyDepth.onBeforeRender = () => renderer.clearDepth()
      body.add(bodyDepth)
      for (const m of [other, otherDepth, bodyDepth]) m.visible = false
      const scene = new Scene()
      scene.background = new Color('#1a1d17')
      const grid = new GridHelper(200, 10, '#3a4034', '#2a2f25')
      const light = new DirectionalLight('#ffffff', 2.2)
      const rings = new Group()
      const [normal, bright] = [new MeshBasicMaterial({ color: '#a9cf3a' }), new MeshBasicMaterial({ color: '#ffffff' })]
      scene.add(body, other, otherDepth, rings, grid, new HemisphereLight('#ffffff', '#4a5040', 1.3), light)

      const renderer = new WebGLRenderer({ antialias: true })
      const camera = new PerspectiveCamera(30, 1, 1, 5000)
      const far = heightCm * 2.3
      const controls = new OrbitControls(camera, renderer.domElement)
      controls.enablePan = false
      controls.minDistance = heightCm * 0.5
      controls.maxDistance = heightCm * 4
      controls.target.set(0, heightCm * 0.5, 0)
      // Drawn only when something changes, so a still picture costs nothing.
      const draw = () => {
        light.position.copy(camera.position).add({ x: heightCm * 0.6, y: heightCm, z: 0 })
        renderer.render(scene, camera)
      }
      const place = (angle: number, up: number, distance: number) => {
        camera.position.set(Math.sin(angle) * Math.cos(up) * distance, controls.target.y + Math.sin(up) * distance, Math.cos(angle) * Math.cos(up) * distance)
        controls.update()
        draw()
      }
      controls.addEventListener('change', draw)
      const resize = new ResizeObserver(() => {
        const { clientWidth: w, clientHeight: h } = host
        if (!w || !h) return
        renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
        renderer.setSize(w, h)
        camera.aspect = w / h
        camera.updateProjectionMatrix()
        draw()
      })
      // Rings belong to the body as it is shown, so left and right fit after swapping front and back.
      type Facing = { shape: Shape; at?: ReturnType<typeof slicer>; made: Map<string, TubeGeometry | null> }
      const facing: { true?: Facing; false?: Facing } = {}
      const facingNow = (): Facing => {
        const on = now.current.turned
        return (facing[`${on}`] ??= { shape: on ? transform(shape, HALF_TURN) : shape, made: new Map() })
      }
      const shownSlices = () => {
        const { measured: m, edit: e } = now.current
        if (!m) return []
        const f = facingNow()
        if (e) f.at ??= slicer(f.shape, m.height)
        return SITES.flatMap((site) => {
          const area = areaOf(site)
          const slice = e ? f.at!(site, e.places[area]) : m.girths[site] === null ? null : (m.slices[site] as Slice | null)
          return slice ? [{ site, area, slice }] : []
        })
      }
      const ring = (slice: Slice): TubeGeometry | null => {
        const { shape: s, made } = facingNow()
        const key = JSON.stringify(slice)
        if (!made.has(key)) {
          const [u, v] = across(slice.axis)
          const line = girthAt(s, slice)?.outline.filter((_, i) => i % 2 === 0).map(([a, b]) => new Vector3(...[0, 1, 2].map((k) => slice.centre[k]! + u[k]! * a + v[k]! * b)))
          made.set(key, line ? new TubeGeometry(new CatmullRomCurve3(line, true), 90, 0.45, 6, true) : null)
        }
        return made.get(key)!
      }
      const drawRings = () => {
        rings.clear()
        for (const { area, slice } of shownSlices()) {
          const tube = ring(slice)
          if (tube) rings.add(new Mesh(tube, now.current.edit?.active === area ? bright : normal))
        }
        draw()
      }
      const onScreen = (p: Vector3) => {
        const q = p.clone().project(camera)
        return { x: ((q.x + 1) / 2) * host.clientWidth, y: ((1 - q.y) / 2) * host.clientHeight }
      }
      let drag: { area: Area; from: number; x: number; y: number; cm: { x: number; y: number } } | null = null
      const canvas = renderer.domElement
      // Before OrbitControls sees it, so pulling a ring doesn't turn the body.
      host.addEventListener('pointerdown', (e) => {
        const { edit: active } = now.current
        if (!active || e.button !== 0 || e.target !== canvas) return
        const r = canvas.getBoundingClientRect()
        const [x, y] = [e.clientX - r.left, e.clientY - r.top]
        let best: { area: Area; slice: Slice; far: number; depth: number } | null = null
        for (const { area, slice } of shownSlices()) {
          const path = ring(slice)?.parameters.path
          for (const p of path?.getPoints(60) ?? []) {
            const s = onScreen(p)
            const [far, depth] = [Math.hypot(s.x - x, s.y - y), p.distanceTo(camera.position)]
            if (far < GRAB && (!best || far < best.far - 2 || (far < best.far + 2 && depth < best.depth))) best = { area, slice, far, depth }
          }
        }
        if (!best) return
        const middle = new Vector3(...best.slice.centre)
        const [a, b] = [onScreen(middle), onScreen(middle.clone().add(new Vector3(...best.slice.axis)))]
        const cm = { x: b.x - a.x, y: b.y - a.y }
        // Seen from the end of the limb, there is no direction to pull in.
        if (Math.hypot(cm.x, cm.y) < 0.5) return
        drag = { area: best.area, from: active.places[best.area], x: e.clientX, y: e.clientY, cm }
        controls.enabled = false
        canvas.setPointerCapture(e.pointerId)
        active.onActive(best.area)
      }, true)
      canvas.addEventListener('pointermove', (e) => {
        if (!drag) return
        const moved = ((e.clientX - drag.x) * drag.cm.x + (e.clientY - drag.y) * drag.cm.y) / (drag.cm.x ** 2 + drag.cm.y ** 2)
        // Places on the arm count downward from the shoulder.
        const sign = drag.area === 'upperArm' || drag.area === 'forearm' ? -1 : 1
        const [low, high] = PLACE_LIMITS[drag.area]
        now.current.edit?.onMove(drag.area, Math.round(Math.min(high, Math.max(low, drag.from + (sign * moved) / now.current.measured!.height)) * 1000) / 1000)
      })
      const drop = () => {
        drag = null
        controls.enabled = true
      }
      canvas.addEventListener('pointerup', drop)
      canvas.addEventListener('pointercancel', drop)
      host.append(canvas)
      resize.observe(host)
      view.current = {
        look: (degrees) => place((degrees * Math.PI) / 180, 0, far),
        move: (degrees, zoom) => place(controls.getAzimuthalAngle() + (degrees * Math.PI) / 180, Math.PI / 2 - controls.getPolarAngle(), Math.min(controls.maxDistance, Math.max(controls.minDistance, controls.getDistance() * zoom))),
        turn: (on) => {
          body.rotation.y = on ? Math.PI : 0
          draw()
        },
        rings: drawRings,
        paint: (list) => {
          if (list) geometry.setAttribute('color', new BufferAttribute(list, 3))
          else geometry.deleteAttribute('color')
          material.vertexColors = !!list
          material.color.set(list ? '#ffffff' : '#b9bfae')
          material.needsUpdate = true
          draw()
        },
        other: (s) => {
          other.geometry.dispose()
          other.geometry = otherDepth.geometry = new BufferGeometry()
          if (s) {
            other.geometry.setAttribute('position', new BufferAttribute(s.positions, 3)).setIndex(new BufferAttribute(s.indices, 1))
            other.geometry.computeVertexNormals()
          } else {
            for (const m of [other, otherDepth, bodyDepth]) m.visible = false
            body.visible = true
            material.transparent = false
            material.opacity = 1
            material.needsUpdate = true
            draw()
          }
        },
        mix: (amount) => {
          // The later one fades in over the earlier one, which only goes at the very end. With both see-through, the background would shine through.
          material.transparent = true
          material.opacity = amount
          otherMaterial.opacity = Math.min(1, (1 - amount) * 5)
          material.needsUpdate = true
          body.visible = bodyDepth.visible = amount > 0
          other.visible = otherDepth.visible = amount < 1
          draw()
        }
      }
      view.current.look(0)
      clean = () => {
        resize.disconnect()
        controls.dispose()
        geometry.dispose()
        material.dispose()
        grid.dispose()
        for (const f of Object.values(facing)) for (const tube of f.made.values()) tube?.dispose()
        other.geometry.dispose()
        for (const m of [depth, otherMaterial, normal]) m.dispose()
        bright.dispose()
        renderer.dispose()
        renderer.forceContextLoss()
        renderer.domElement.remove()
        view.current = null
      }
    }
    window.gain.readScan(id).then((bytes) => {
      if (gone) return
      if (!bytes) return setStatus("This scan's file is missing or damaged.")
      start(bytes)
      setStatus('ready')
    }).catch(() => gone || setStatus("The 3D view can't start on this laptop. Updating the graphics driver often helps."))
    return () => {
      gone = true
      clean()
    }
  }, [id, heightCm])
  useEffect(() => view.current?.turn(turned), [turned, status])
  useEffect(() => view.current?.paint(colours), [colours, status])
  const [loaded, setLoaded] = useState<string | null>(null)
  const from = fade && JSON.stringify([fade.id, fade.turned, fade.turn, fade.shift])
  useEffect(() => {
    const f = fade
    if (status !== 'ready' || !f) return
    let gone = false
    window.gain.readScan(f.id).then((bytes) => {
      if (gone) return
      if (!bytes) throw new Error()
      const shape = unpackMesh(bytes)
      view.current?.other(transform(f.turned ? transform(shape, HALF_TURN) : shape, f.turn, f.shift))
      setLoaded(from)
    }).catch(() => gone || setStatus("The other scan's file is missing or damaged."))
    return () => {
      gone = true
      setLoaded(null)
      view.current?.other(null)
    }
    // `from` stands for everything in `fade` except the amount.
  }, [from, status])
  const amount = fade?.amount
  useEffect(() => {
    if (loaded !== null && loaded === from && amount !== undefined) view.current?.mix(amount)
  }, [loaded, from, amount])
  const editing = edit && `${edit.active} ${AREAS.map((a) => edit.places[a])}`
  useEffect(() => view.current?.rings(), [turned, measured, editing, status])

  return (
    <div>
      <div
        className="viewer"
        ref={box}
        role="application"
        aria-label={`${label}. Left and right arrow keys turn it, plus and minus zoom.`}
        tabIndex={0}
        onKeyDown={(e) => {
          const move = { ArrowLeft: [-15, 1], ArrowRight: [15, 1], '+': [0, 0.85], '=': [0, 0.85], '-': [0, 1.18] }[e.key]
          if (!move || e.ctrlKey) return
          e.preventDefault()
          view.current?.move(move[0]!, move[1]!)
        }}
      >
        {status !== 'ready' && <p role="status">{status === 'loading' ? 'Loading…' : status}</p>}
      </div>
      <div className="buttons sides" role="group" aria-label="Look from">
        {SIDES.map(([name, degrees]) => <button key={name} type="button" disabled={status !== 'ready'} onClick={() => view.current?.look(degrees)}>{name}</button>)}
      </div>
      <p className="hint">{edit ? 'Drag a ring to move it. Drag anywhere else to turn, scroll to zoom.' : 'Drag to turn, scroll to zoom.'}</p>
    </div>
  )
}
