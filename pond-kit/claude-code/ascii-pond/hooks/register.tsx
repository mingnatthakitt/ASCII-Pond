import type { Register, ThemeSetArgs } from 'claude-code'

import { makeColors } from './make-colors.js'
import { STILL } from './still.js'

// The app in the colors of a deep pond, so its panels read as part of the water.
export const { theme, problems } = makeColors({
  label: 'ASCII Pond',
  only: 'dark',
  roles: { accent: '#e8784f', danger: '#e0584a', success: '#5fae7a', warning: '#d9a441', pro: '#b79ad6' },
  dark: {
    gray: {
      anchors: {
        'surface-0': '#0e2a32',
        'surface-1': '#12313a',
        'surface-2': '#173843',
        'surface-3': '#1b3e49',
        'text-primary': '#f0ebe1',
        'text-secondary': '#cfd4cf',
        'text-muted': '#a9b8b8',
      },
    },
  },
})

const LOOK: ThemeSetArgs = {
  colors: theme,
  // the panels are frosted enough to read over whatever swims behind them
  backdrop: { scene: 'pond', glass: { blur: 18, tint: '#0e2a32', opacity: 0.78 } },
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.theme.set(LOOK)

    return next(e)
  })

  on('ui.render', { component: 'Backdrop' }, ($, e, next) => {
    if ((e.surface !== 'desktop' && e.surface !== 'mobile') || e.props.plugin !== 'ascii-pond') {
      return next(e)
    }
    const { Shader, Svg } = $.ui.resolve(e)

    return (
      <Shader module="./pond.ts">
        <Svg source={STILL} alt="Koi swimming among lily pads, drawn in text characters" />
      </Shader>
    )
  })
}
