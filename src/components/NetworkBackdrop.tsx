import { useEffect, useRef } from 'react'
import { startNetworkBackdrop, type NetworkBackdropVariant } from '../utils/networkBackdrop'
import '../styles/networkBackdrop.css'

export default function NetworkBackdrop({ variant }: { variant: NetworkBackdropVariant }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (!canvasRef.current) return
    return startNetworkBackdrop(canvasRef.current, variant)
  }, [variant])

  return <canvas ref={canvasRef} aria-hidden="true" className={`pms-network-backdrop is-${variant}`} />
}
