import { BufferAttribute, BufferGeometry, DirectionalLight, HemisphereLight, Mesh, MeshStandardMaterial, OrthographicCamera, Scene, WebGLRenderer } from 'three'
import type { Mesh as Shape } from '../scan/mesh'
import { SIDES } from './Viewer'

const [WIDTH, HEIGHT] = [440, 720]

/** The coloured body from every side in SIDES, as pictures for on paper. */
export function bodyPictures(shape: Shape, colours: Float32Array, heightCm: number): string[] {
  const geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(shape.positions, 3)).setAttribute('color', new BufferAttribute(colours, 3)).setIndex(new BufferAttribute(shape.indices, 1))
  geometry.computeVertexNormals()
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: 2 })
  const light = new DirectionalLight('#ffffff', 2.2)
  const scene = new Scene().add(new Mesh(geometry, material), new HemisphereLight('#ffffff', '#4a5040', 1.3), light)
  const renderer = new WebGLRenderer({ antialias: true, alpha: true })
  try {
    renderer.setSize(WIDTH, HEIGHT)
    const middle = heightCm / 2
    // Held-out arms can be wider than the usual frame, so it grows with them.
    let widest = 0
    for (let i = 0; i < shape.positions.length; i += 3) widest = Math.max(widest, Math.abs(shape.positions[i]!), Math.abs(shape.positions[i + 2]!))
    const half = Math.max(middle, (widest * HEIGHT) / WIDTH) * 1.03
    const camera = new OrthographicCamera((-half * WIDTH) / HEIGHT, (half * WIDTH) / HEIGHT, half, -half, 1, heightCm * 6)
    return SIDES.map(([, degrees]) => {
      const angle = (degrees * Math.PI) / 180
      camera.position.set(Math.sin(angle) * heightCm * 3, middle, Math.cos(angle) * heightCm * 3)
      camera.lookAt(0, middle, 0)
      light.position.copy(camera.position).add({ x: heightCm * 0.6, y: heightCm, z: 0 })
      renderer.render(scene, camera)
      return renderer.domElement.toDataURL('image/png')
    })
  } finally {
    geometry.dispose()
    material.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
  }
}
