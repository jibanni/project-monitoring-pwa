export type NetworkBackdropVariant = 'sidebar' | 'splash' | 'executive'

type Particle = {
  x: number
  y: number
  vx: number
  vy: number
  radius: number
  accent: boolean
}

const FPS = 30
const FRAME_INTERVAL = 1000 / FPS

function particleCount(width: number, height: number, variant: NetworkBackdropVariant) {
  const density = variant === 'sidebar' ? 9_500 : variant === 'executive' ? 16_500 : 22_000
  const min = variant === 'sidebar' ? 10 : 32
  const max = variant === 'sidebar' ? 38 : variant === 'executive' ? 96 : 88
  return Math.max(min, Math.min(max, Math.round(width * height / density)))
}

function createParticle(width: number, height: number, index: number, variant: NetworkBackdropVariant): Particle {
  const angle = Math.random() * Math.PI * 2
  const speed = variant === 'executive' ? 4 + Math.random() * 6 : 7 + Math.random() * 9
  return {
    x: Math.random() * width,
    y: Math.random() * height,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    radius: 1.0 + Math.random() * 1.05,
    accent: index % 13 === 0,
  }
}

/** A decorative, bounded canvas animation. Owns no app state or network data. */
export function startNetworkBackdrop(canvas: HTMLCanvasElement, variant: NetworkBackdropVariant) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return undefined

  const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)')
  const isSidebar = variant === 'sidebar'
  const isExecutive = variant === 'executive'
  let width = 0
  let height = 0
  let ratio = 1
  let particles: Particle[] = []
  let frameId: number | null = null
  let lastDraw: number | null = null
  let disposed = false
  let motionTime = 0

  function draw(deltaSeconds = 0) {
    if (!ctx || width <= 0 || height <= 0) return

    ctx.clearRect(0, 0, width, height)
    const radius = isSidebar ? Math.min(138, Math.max(94, width * .53)) : isExecutive ? 216 : 166
    motionTime += deltaSeconds

    // Drift at a consistent physical speed. Bounce instead of wrapping
    // across the canvas so connected lines never jump across the screen.
    for (const dot of particles) {
      dot.x += dot.vx * deltaSeconds
      dot.y += dot.vy * deltaSeconds
      if (dot.x < 0 || dot.x > width) {
        dot.x = Math.max(0, Math.min(width, dot.x))
        dot.vx *= -1
      }
      if (dot.y < 0 || dot.y > height) {
        dot.y = Math.max(0, Math.min(height, dot.y))
        dot.vy *= -1
      }
    }

    ctx.lineWidth = .8
    ctx.strokeStyle = isExecutive ? '#376caa' : '#96c4f2'
    const radiusSquared = radius * radius
    for (let i = 0; i < particles.length; i++) {
      const first = particles[i]
      for (let j = i + 1; j < particles.length; j++) {
        const second = particles[j]
        const dx = first.x - second.x
        const dy = first.y - second.y
        const distanceSquared = dx * dx + dy * dy
        if (distanceSquared >= radiusSquared) continue
        const closeness = 1 - Math.sqrt(distanceSquared) / radius
        ctx.globalAlpha = (isSidebar ? .27 : isExecutive ? .26 : .3) * closeness
        ctx.beginPath()
        ctx.moveTo(first.x, first.y)
        ctx.lineTo(second.x, second.y)
        ctx.stroke()
      }
    }

    for (const dot of particles) {
      ctx.globalAlpha = isExecutive
        ? dot.accent ? .34 + .09 * Math.sin(motionTime * .65 + dot.x * .015) : .28
        : dot.accent ? .53 : .46
      ctx.fillStyle = isExecutive
        ? dot.accent ? '#c78a13' : '#477bb5'
        : dot.accent ? '#efbf69' : '#a9d3fb'
      ctx.beginPath()
      ctx.arc(dot.x, dot.y, dot.radius, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1
  }

  function canAnimate() {
    return !disposed && !document.hidden && !motionPreference.matches && width > 0 && height > 0
  }

  function stop() {
    if (frameId !== null) window.cancelAnimationFrame(frameId)
    frameId = null
    lastDraw = null
  }

  function animate(timestamp: number) {
    frameId = null
    if (!canAnimate()) return
    // A full-screen startup splash obscures the sidebar. Avoid drawing twice.
    if (isSidebar && document.body.classList.contains('pms-startup-splash-active')) {
      lastDraw = null
    } else if (lastDraw === null || timestamp - lastDraw >= FRAME_INTERVAL - 1) {
      const elapsed = lastDraw === null ? 0 : Math.min(.09, (timestamp - lastDraw) / 1000)
      draw(elapsed)
      lastDraw = timestamp
    }
    frameId = window.requestAnimationFrame(animate)
  }

  function syncAnimation() {
    stop()
    if (canAnimate()) frameId = window.requestAnimationFrame(animate)
    else if (!disposed && !document.hidden) draw()
  }

  function resize() {
    if (disposed || !ctx) return
    const bounds = canvas.getBoundingClientRect()
    const nextWidth = Math.round(bounds.width)
    const nextHeight = Math.round(bounds.height)
    // Cap backing-store size for a low-cost purely decorative effect.
    const nextRatio = Math.min(window.devicePixelRatio || 1, isSidebar ? 1.5 : 1.25)
    if (nextWidth === width && nextHeight === height && nextRatio === ratio) return
    if (nextWidth <= 0 || nextHeight <= 0) {
      width = 0
      height = 0
      stop()
      return
    }
    if (width > 0 && height > 0) {
      for (const dot of particles) {
        dot.x *= nextWidth / width
        dot.y *= nextHeight / height
      }
    } else {
      particles = []
    }
    width = nextWidth
    height = nextHeight
    ratio = nextRatio
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0)

    const count = particleCount(width, height, variant)
    if (particles.length > count) particles.length = count
    while (particles.length < count) particles.push(createParticle(width, height, particles.length, variant))
    draw()
    syncAnimation()
  }

  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize)
  observer?.observe(canvas)
  window.addEventListener('resize', resize)
  document.addEventListener('visibilitychange', syncAnimation)
  motionPreference.addEventListener('change', syncAnimation)
  resize()

  return () => {
    disposed = true
    stop()
    observer?.disconnect()
    window.removeEventListener('resize', resize)
    document.removeEventListener('visibilitychange', syncAnimation)
    motionPreference.removeEventListener('change', syncAnimation)
  }
}
