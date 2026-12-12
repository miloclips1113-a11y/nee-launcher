import { useEffect, useRef, useState } from 'react'
import { SkinViewer as Viewer, IdleAnimation } from 'skinview3d'
import { useSkin } from './ui'
import { useStore } from '@/lib/store'

/** Flat front view, used when WebGL is unavailable (old GPUs, VMs, remote desktops). */
function Skin2D({ dataUrl, slim, height }: { dataUrl?: string; slim: boolean; height: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const ctx = c.getContext('2d')!
    ctx.clearRect(0, 0, 16, 32)
    if (!dataUrl) return
    const img = new Image()
    img.onload = () => {
      ctx.imageSmoothingEnabled = false
      const aw = slim ? 3 : 4
      const d = (sx: number, sy: number, w: number, h: number, dx: number, dy: number) => ctx.drawImage(img, sx, sy, w, h, dx, dy, w, h)
      d(8, 8, 8, 8, 4, 0); d(40, 8, 8, 8, 4, 0) // head + hat
      d(20, 20, 8, 12, 4, 8) // body
      d(44, 20, aw, 12, 4 - aw, 8) // right arm
      if (img.height === 64) d(36, 52, aw, 12, 12, 8); else d(44, 20, aw, 12, 12, 8)
      d(4, 20, 4, 12, 4, 20) // right leg
      if (img.height === 64) d(20, 52, 4, 12, 8, 20); else d(4, 20, 4, 12, 8, 20)
    }
    img.src = dataUrl
  }, [dataUrl, slim])
  return <canvas ref={ref} width={16} height={32} style={{ height: height * 0.8, imageRendering: 'pixelated', margin: '0 auto', display: 'block' }} />
}

/** Interactive 3D preview of the player's actual skin (drag to rotate). */
export function SkinViewer({ uuid, width = 260, height = 340 }: { uuid?: string; width?: number; height?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const viewer = useRef<Viewer | null>(null)
  const [noGl, setNoGl] = useState(false)
  const skin = useSkin(uuid)
  const animations = useStore((s) => s.settings?.animations ?? true)

  useEffect(() => {
    if (!canvas.current || noGl) return
    try {
      const v = new Viewer({ canvas: canvas.current, width, height, zoom: 0.85, fov: 50 })
      v.controls.enableZoom = false
      v.globalLight.intensity = 2.6
      v.cameraLight.intensity = 0.9
      viewer.current = v
      return () => { v.dispose(); viewer.current = null }
    } catch {
      setNoGl(true)
    }
  }, [width, height, noGl, !!uuid])

  useEffect(() => {
    const v = viewer.current
    if (!v) return
    v.animation = animations ? new IdleAnimation() : null
    v.autoRotate = animations
    v.autoRotateSpeed = 0.6
  }, [animations, noGl, !!uuid])

  useEffect(() => {
    const v = viewer.current
    if (!v) return
    if (skin) void v.loadSkin(skin.dataUrl, { model: skin.model === 'slim' ? 'slim' : 'default' })
    else v.resetSkin()
  }, [skin, noGl, !!uuid])

  if (!uuid) return <div style={{ height, display: 'grid', placeItems: 'center' }}><div className="empty-icon" style={{ width: 96, height: 96, borderRadius: 28 }}><svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M20 21v-1a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5v1M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" /></svg></div></div>
  if (noGl) return <div style={{ height, display: 'grid', placeItems: 'center' }}><Skin2D dataUrl={skin?.dataUrl} slim={skin?.model === 'slim'} height={height} /></div>
  return <canvas ref={canvas} className="skin-viewer" />
}
