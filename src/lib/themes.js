// 每套主题提供完整变量，纸张底色、顶栏/工具栏、侧栏与按钮全部随主题色调同步，切换时不遗留旧主题背景。
import sky from '../assets/backgrounds/sky.svg'
import meadow from '../assets/backgrounds/meadow.svg'
import sunset from '../assets/backgrounds/sunset.svg'
import tide from '../assets/backgrounds/tide.svg'
import stars from '../assets/backgrounds/stars.svg'

const BASE_THEMES = {
  clean: {
    name: '清新白', mode: 'light', accent: '#007aff',
    colors: {
      'bg': '#f4f5f7', 'bg-canvas': '#ebedf0', 'surface': '#f8f9fb', 'surface-2': '#eff1f4', 'surface-3': '#e4e7ec',
      'sidebar-bg': '#f0f2f5', 'chrome-bg': '#f7f8fa',
      'control-bg': '#ffffff', 'control-hover': '#eef1f5', 'control-border': '#d6dbe3',
      'text': '#1c1e21', 'text-2': '#525866', 'text-3': '#7c8494',
      'border': '#dcdfe6', 'border-strong': '#c6ccd6',
      'accent': '#007aff', 'accent-hover': '#0066d6', 'accent-soft': 'rgba(0,122,255,0.12)', 'accent-text': '#ffffff',
      'page-bg': '#ffffff', 'selection': 'rgba(0,122,255,0.2)', 'scrollbar-thumb': '#c2c8d2',
    },
  },
  cream: {
    name: '暖米', mode: 'light', accent: '#b8761f',
    colors: {
      'bg': '#efe6d4', 'bg-canvas': '#e6dbc5', 'surface': '#f4ecdb', 'surface-2': '#ece2cd', 'surface-3': '#e3d6bc',
      'sidebar-bg': '#ebe0cb', 'chrome-bg': '#f2e9d6',
      'control-bg': '#f0e4cd', 'control-hover': '#e6d7ba', 'control-border': '#d4c3a3',
      'text': '#2c241b', 'text-2': '#665947', 'text-3': '#8f806b',
      'border': '#dfd1b6', 'border-strong': '#cbb996',
      'accent': '#b8761f', 'accent-hover': '#9e6215', 'accent-soft': 'rgba(184,118,31,0.14)', 'accent-text': '#ffffff',
      'page-bg': '#f8f1e2', 'selection': 'rgba(184,118,31,0.22)', 'scrollbar-thumb': '#cbbba0',
    },
  },
  mint: {
    name: '薄荷', mode: 'light', accent: '#258a5e',
    colors: {
      'bg': '#e2efe6', 'bg-canvas': '#d6e7dc', 'surface': '#e9f3ec', 'surface-2': '#dfede4', 'surface-3': '#d2e4d8',
      'sidebar-bg': '#dbeadf', 'chrome-bg': '#e6f2ea',
      'control-bg': '#e1efe6', 'control-hover': '#d4e7db', 'control-border': '#b8d1c0',
      'text': '#1a2921', 'text-2': '#455d50', 'text-3': '#728a7c',
      'border': '#cde0d3', 'border-strong': '#b4cebc',
      'accent': '#258a5e', 'accent-hover': '#1d724d', 'accent-soft': 'rgba(37,138,94,0.14)', 'accent-text': '#ffffff',
      'page-bg': '#edf6f0', 'selection': 'rgba(37,138,94,0.2)', 'scrollbar-thumb': '#b0c9b8',
    },
  },
  lavender: {
    name: '淡紫', mode: 'light', accent: '#7c4ee0',
    colors: {
      'bg': '#eae4f8', 'bg-canvas': '#dfd7f4', 'surface': '#efeafb', 'surface-2': '#e6dff7', 'surface-3': '#dad1f2',
      'sidebar-bg': '#e4dcf6', 'chrome-bg': '#ede7fa',
      'control-bg': '#e8e0f8', 'control-hover': '#ddd2f4', 'control-border': '#c6b9e6',
      'text': '#241e38', 'text-2': '#574e74', 'text-3': '#857ca3',
      'border': '#d8cff0', 'border-strong': '#c2b6e3',
      'accent': '#7c4ee0', 'accent-hover': '#673bc8', 'accent-soft': 'rgba(124,78,224,0.14)', 'accent-text': '#ffffff',
      'page-bg': '#f3effc', 'selection': 'rgba(124,78,224,0.2)', 'scrollbar-thumb': '#bfb4de',
    },
  },
  night: {
    name: '暗夜', mode: 'dark', accent: '#0a84ff',
    colors: {
      'bg': '#19191b', 'bg-canvas': '#1e1e21', 'surface': '#242428', 'surface-2': '#2b2b30', 'surface-3': '#35353b',
      'sidebar-bg': '#1f1f23', 'chrome-bg': '#222226',
      'control-bg': '#2c2c32', 'control-hover': '#36363e', 'control-border': '#414149',
      'text': '#f2f2f7', 'text-2': '#b7b7be', 'text-3': '#8e8e96',
      'border': '#36363c', 'border-strong': '#484850',
      'accent': '#0a84ff', 'accent-hover': '#409cff', 'accent-soft': 'rgba(10,132,255,0.18)', 'accent-text': '#ffffff',
      'page-bg': '#242428', 'selection': 'rgba(10,132,255,0.3)', 'scrollbar-thumb': '#52525a',
    },
  },
  ocean: {
    name: '深海', mode: 'dark', accent: '#4f8ef7',
    colors: {
      'bg': '#0b1220', 'bg-canvas': '#080e1a', 'surface': '#121c30', 'surface-2': '#18253e', 'surface-3': '#20304f',
      'sidebar-bg': '#0e1729', 'chrome-bg': '#111b2e',
      'control-bg': '#192742', 'control-hover': '#223354', 'control-border': '#2d4166',
      'text': '#dce7f7', 'text-2': '#95a7c4', 'text-3': '#657896',
      'border': '#21314d', 'border-strong': '#2f4469',
      'accent': '#4f8ef7', 'accent-hover': '#6ba3ff', 'accent-soft': 'rgba(79,142,247,0.18)', 'accent-text': '#09111f',
      'page-bg': '#111b2f', 'selection': 'rgba(79,142,247,0.3)', 'scrollbar-thumb': '#2e4161',
    },
  },
  forest: {
    name: '墨绿', mode: 'dark', accent: '#3dbb84',
    colors: {
      'bg': '#0c1310', 'bg-canvas': '#080f0c', 'surface': '#121c17', 'surface-2': '#192620', 'surface-3': '#21322a',
      'sidebar-bg': '#0f1713', 'chrome-bg': '#111b16',
      'control-bg': '#192720', 'control-hover': '#22342b', 'control-border': '#2f463b',
      'text': '#dde9e2', 'text-2': '#91a89b', 'text-3': '#647b6f',
      'border': '#22332b', 'border-strong': '#31473d',
      'accent': '#3dbb84', 'accent-hover': '#58cf9a', 'accent-soft': 'rgba(61,187,132,0.18)', 'accent-text': '#09120e',
      'page-bg': '#111b16', 'selection': 'rgba(61,187,132,0.28)', 'scrollbar-thumb': '#2f4339',
    },
  },
  grape: {
    name: '暗紫', mode: 'dark', accent: '#a78bfa',
    colors: {
      'bg': '#120f1b', 'bg-canvas': '#0d0b15', 'surface': '#1b1729', 'surface-2': '#231e36', 'surface-3': '#2d2644',
      'sidebar-bg': '#161322', 'chrome-bg': '#191526',
      'control-bg': '#241f38', 'control-hover': '#2f2847', 'control-border': '#413860',
      'text': '#eae4f5', 'text-2': '#a59ac4', 'text-3': '#766b94',
      'border': '#2e2745', 'border-strong': '#40365e',
      'accent': '#a78bfa', 'accent-hover': '#bda4fc', 'accent-soft': 'rgba(167,139,250,0.18)', 'accent-text': '#120f1a',
      'page-bg': '#1a1627', 'selection': 'rgba(167,139,250,0.3)', 'scrollbar-thumb': '#3f355c',
    },
  },
}

function scene(name, base, image, colors) {
  const theme = BASE_THEMES[base]
  return {
    ...theme,
    name,
    scene: true,
    colors: { ...theme.colors, ...colors, 'workspace-image': `url("${image}")` },
    accent: colors.accent || theme.accent,
  }
}

export const THEMES = {
  ...BASE_THEMES,
  sky: scene('晴空', 'clean', sky, {
    bg: '#e5f0fc', 'bg-canvas': '#dcebfa',
    surface: '#eaf3fd', 'surface-2': '#e1eefb', 'surface-3': '#d3e5f8',
    'sidebar-bg': '#d8e9fa', 'chrome-bg': '#e6f1fc',
    'control-bg': '#e1eefb', 'control-hover': '#d3e5f8', 'control-border': '#b6cfe8',
    border: '#c8dced', 'border-strong': '#b0cbe3',
    text: '#182738', 'text-2': '#455c73', 'text-3': '#637a91',
    accent: '#2368a8', 'accent-hover': '#1a548a', 'accent-soft': 'rgba(35,104,168,.14)', 'accent-text': '#ffffff',
    selection: 'rgba(35,104,168,.2)', 'page-bg': '#eff6fe', 'scrollbar-thumb': '#b4cbe0',
  }),
  meadow: scene('青野', 'mint', meadow, {
    bg: '#e3f0e5', 'bg-canvas': '#d8eadc',
    surface: '#eaf4ec', 'surface-2': '#e0eee2', 'surface-3': '#d2e6d5',
    'sidebar-bg': '#d8e9da', 'chrome-bg': '#e6f1e7',
    'control-bg': '#e0efe2', 'control-hover': '#d2e6d5', 'control-border': '#b5d1ba',
    border: '#c5dcc8', 'border-strong': '#adc9b2',
    text: '#192a1f', 'text-2': '#44604d', 'text-3': '#637d6b',
    accent: '#287248', 'accent-hover': '#1f5c39', 'accent-soft': 'rgba(40,114,72,.14)', 'accent-text': '#ffffff',
    selection: 'rgba(40,114,72,.2)', 'page-bg': '#eef6ef', 'scrollbar-thumb': '#b0cbb5',
  }),
  sunset: scene('霞光', 'cream', sunset, {
    bg: '#f5e4e6', 'bg-canvas': '#f0dbe0',
    surface: '#f8ebea', 'surface-2': '#f3e1e2', 'surface-3': '#ebd3d6',
    'sidebar-bg': '#f1dade', 'chrome-bg': '#f7e8e8',
    'control-bg': '#f4e0e3', 'control-hover': '#ebd1d5', 'control-border': '#d8b9bf',
    border: '#e5ccd0', 'border-strong': '#d4b5ba',
    text: '#32222c', 'text-2': '#6d4f60', 'text-3': '#8a6c7b',
    accent: '#a34466', 'accent-hover': '#883251', 'accent-soft': 'rgba(163,68,102,.14)', 'accent-text': '#ffffff',
    selection: 'rgba(163,68,102,.22)', 'page-bg': '#faf0ee', 'scrollbar-thumb': '#d4b8be',
  }),
  tide: scene('潮汐', 'clean', tide, {
    bg: '#e1f1f2', 'bg-canvas': '#d6eaee',
    surface: '#e8f4f4', 'surface-2': '#deefef', 'surface-3': '#cfe5e7',
    'sidebar-bg': '#d3e9ea', 'chrome-bg': '#e4f2f2',
    'control-bg': '#dcf0f1', 'control-hover': '#cde6e8', 'control-border': '#afd0d4',
    border: '#c2dbde', 'border-strong': '#a9c8cc',
    text: '#182d34', 'text-2': '#42606a', 'text-3': '#617e87',
    accent: '#1f6c80', 'accent-hover': '#175768', 'accent-soft': 'rgba(31,108,128,.14)', 'accent-text': '#ffffff',
    selection: 'rgba(31,108,128,.22)', 'page-bg': '#ecf6f6', 'scrollbar-thumb': '#acc8cb',
  }),
  stars: scene('星夜', 'ocean', stars, {
    bg: '#151d36', 'bg-canvas': '#18213d',
    surface: '#212b47', 'surface-2': '#283454', 'surface-3': '#324066',
    'sidebar-bg': '#1c2642', 'chrome-bg': '#202943',
    'control-bg': '#293556', 'control-hover': '#334168', 'control-border': '#40507a',
    border: '#374466', 'border-strong': '#495880',
    text: '#eef1fb', 'text-2': '#bfc9e0', 'text-3': '#96a7c7',
    accent: '#9db3ff', 'accent-hover': '#b8c8ff', 'accent-soft': 'rgba(157,179,255,.18)', 'accent-text': '#141c33',
    selection: 'rgba(157,179,255,.28)', 'page-bg': '#1f2842', 'scrollbar-thumb': '#435278',
  }),
}

for (const item of Object.values(THEMES)) {
  item.colors = {
    'workspace-image': 'none',
    'sidebar-bg': item.colors['surface-2'],
    'chrome-bg': item.colors.surface,
    'control-bg': item.colors.surface,
    'control-hover': item.colors['surface-2'],
    'control-border': item.colors.border,
    ...item.colors,
  }
}

export const THEME_GROUPS = [
  ['风景与渐变', ['sky', 'meadow', 'sunset', 'tide', 'stars']],
  ['简洁浅色', ['clean', 'cream', 'mint', 'lavender']],
  ['简洁深色', ['night', 'ocean', 'forest', 'grape']],
]

export const getThemeKey = (key, mode) => THEMES[key]?.mode === mode ? key : mode === 'dark' ? 'night' : 'clean'
