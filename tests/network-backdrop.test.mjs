import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('sidebar and startup backdrop are decorative and desktop-only', async () => {
  const layout = readFileSync(new URL('../src/components/Layout.tsx', import.meta.url), 'utf8')
  assert.match(layout, /\{isDesktopViewport && <NetworkBackdrop variant="sidebar" \/>\}/)
  const css = readFileSync(new URL('../src/styles/networkBackdrop.css', import.meta.url), 'utf8')
  assert.match(css, /\.pms-network-backdrop \{ display: none; \}/)
  assert.match(css, /@media \(min-width: 1024px\)/)
  assert.match(css, /pointer-events: none;/)
  const server = await createServer({
    configFile: false, appType: 'custom',
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false, watch: null },
  })
  try {
    const { default: Splash } = await server.ssrLoadModule('/src/components/StartupSplash.tsx')
    globalThis.window = { matchMedia: () => ({ matches: true }) }
    const desktop = renderToStaticMarkup(React.createElement(Splash, {message:'Loading PMS10…'}))
    assert.match(desktop, /<canvas aria-hidden="true" class="pms-network-backdrop is-splash"/)
    assert.ok(desktop.includes('Loading PMS10…'))
    assert.ok(desktop.includes('pms-startup-brand'))
    globalThis.window.matchMedia = () => ({ matches: false })
    const mobile = renderToStaticMarkup(React.createElement(Splash))
    assert.ok(!mobile.includes('pms-network-backdrop'))
    assert.ok(mobile.includes('pms-startup-brand'))
  } finally {
    delete globalThis.window
    await server.close()
  }
})

test('particles drift, connect, resize, respect reduced motion and clean up', async () => {
  const server = await createServer({
    configFile: false, appType: 'custom',
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false, watch: null },
  })
  const savedRandom = Math.random
  try {
    const { startNetworkBackdrop } = await server.ssrLoadModule('/src/utils/networkBackdrop.ts')
    let seed = 23421
    Math.random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 2 ** 32
    }
    let bounds = { width: 264, height: 900 }
    let points = []
    let edges = 0
    const ctx = {
      clearRect: () => { points = []; edges = 0 },
      setTransform: () => {}, beginPath: () => {}, moveTo: () => {}, lineTo: () => {},
      stroke: () => { edges++ },
      arc: (x, y) => points.push([x, y]),
      fill: () => {},
    }
    const canvas = { getBoundingClientRect: () => bounds, getContext: () => ctx, width: 0, height: 0 }
    const windowEvents = new Map()
    const documentEvents = new Map()
    const frames = new Map()
    let nextFrame = 0
    let motionCallback
    let resizeCallback
    let observerDisconnected = false
    let splashActive = false
    const motion = {
      matches: false,
      addEventListener: (type, fn) => { motionCallback = fn },
      removeEventListener: () => { motionCallback = undefined },
    }
    globalThis.ResizeObserver = class {
      constructor(fn) { resizeCallback = fn }
      observe() {}
      disconnect() { observerDisconnected = true }
    }
    globalThis.window = {
      devicePixelRatio: 3,
      matchMedia: () => motion,
      requestAnimationFrame: fn => { const id = ++nextFrame; frames.set(id, fn); return id },
      cancelAnimationFrame: id => frames.delete(id),
      addEventListener: (type, fn) => windowEvents.set(type, fn),
      removeEventListener: type => windowEvents.delete(type),
    }
    globalThis.document = {
      hidden: false,
      body: { classList: { contains: () => splashActive } },
      addEventListener: (type, fn) => documentEvents.set(type, fn),
      removeEventListener: type => documentEvents.delete(type),
    }
    function tick(time) {
      const ready = [...frames.values()]
      frames.clear()
      ready.forEach(fn => fn(time))
    }
    const cleanup = startNetworkBackdrop(canvas, 'sidebar')
    assert.equal(canvas.width, 396)
    assert.equal(canvas.height, 1350)
    assert.ok(points.length >= 10 && points.length <= 38)
    assert.ok(edges > 0)
    assert.equal(frames.size, 1)
    tick(0)
    const initial = points.map(p => [...p])
    tick(16)
    assert.deepEqual(points, initial, 'the draw loop is frame-rate limited')
    tick(34)
    assert.notDeepEqual(points, initial, 'points actually drift')
    splashActive = true
    const behindSplash = points.map(p => [...p])
    tick(70)
    assert.deepEqual(points, behindSplash, 'sidebar avoids drawing while the splash covers it')
    splashActive = false
    document.hidden = true
    documentEvents.get('visibilitychange')()
    assert.equal(frames.size, 0)
    document.hidden = false
    documentEvents.get('visibilitychange')()
    assert.equal(frames.size, 1)
    motion.matches = true
    motionCallback()
    assert.equal(frames.size, 0, 'reduced motion keeps a static network')
    bounds = { width: 78, height: 900 }
    resizeCallback()
    assert.equal(canvas.width, 117)
    assert.ok(points.every(([x,y]) => x >= 0 && x <= 78 && y >= 0 && y <= 900))
    assert.equal(frames.size, 0)
    motion.matches = false
    motionCallback()
    assert.equal(frames.size, 1)
    cleanup()
    assert.equal(frames.size, 0)
    assert.equal(documentEvents.size, 0)
    assert.equal(windowEvents.size, 0)
    assert.equal(motionCallback, undefined)
    assert.equal(observerDisconnected, true)
    bounds = { width: 1800, height: 800 }
    const cleanExecutive = startNetworkBackdrop(canvas, 'executive')
    assert.equal(canvas.width, 2250)
    assert.ok(points.length >= 32 && points.length <= 96)
    assert.ok(edges > 0)
    assert.equal(ctx.strokeStyle, '#376caa', 'navy lines contrast against the pale dashboard')
    tick(0)
    const executiveStart = points.map(p => [...p])
    tick(34)
    assert.notDeepEqual(points, executiveStart)
    document.hidden = true
    documentEvents.get('visibilitychange')()
    assert.equal(frames.size, 0)
    cleanExecutive()
    assert.equal(documentEvents.size, 0)
  } finally {
    Math.random = savedRandom
    delete globalThis.window
    delete globalThis.document
    delete globalThis.ResizeObserver
    await server.close()
  }
})
