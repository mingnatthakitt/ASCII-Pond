import { expect, test } from 'claude-code/testing'

import { problems } from './register.js'

test('the desktop app will paint the colors', () => {
  expect(problems.filter(line => line.startsWith("Desktop won't paint"))).toEqual([])
})

test('a session start sets the look, and the backdrop is drawn', async ($, on) => {
  const seen: unknown[] = []
  on('theme.set', (_, e) => {
    seen.push(e)

    return { value: { isDrawn: true, requestId: 'pond' } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(seen.length).toBe(1)

  for (const surface of ['desktop', 'mobile'] as const) {
    const ui = await $.ui.mount({
      plugin: 'ascii-pond',
      component: 'Backdrop',
      requestId: 'pond',
      surface,
      props: { scene: 'pond', plugin: 'ascii-pond', glass: false },
    })
    expect(await ui.find({ type: 'Svg' })).toBeDefined()
    await ui.unmount()
  }
})
