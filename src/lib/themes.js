// 每套主题提供完整变量，切换时不遗留上一套背景。
import sky from '../assets/backgrounds/sky.svg'
import meadow from '../assets/backgrounds/meadow.svg'
import sunset from '../assets/backgrounds/sunset.svg'
import tide from '../assets/backgrounds/tide.svg'
import stars from '../assets/backgrounds/stars.svg'

const BASE_THEMES = {
    clean: {
      name: '清新白', mode: 'light', accent: '#007aff',
      colors: {
        'bg': '#f5f5f5', 'bg-canvas': '#eeeeef', 'surface': '#ffffff', 'surface-2': '#f2f2f3', 'surface-3': '#e8e8ea',
        'text': '#1c1e21', 'text-2': '#5e5e63', 'text-3': '#77777c',
        'border': '#dedee1', 'border-strong': '#c9cfd9',
        'accent': '#007aff', 'accent-hover': '#0068da', 'accent-soft': 'rgba(0,122,255,0.12)', 'accent-text': '#ffffff',
        'page-bg': '#ffffff', 'selection': 'rgba(0,122,255,0.2)', 'scrollbar-thumb': '#c4cad4',
      },
    },
    cream: {
      name: '暖米', mode: 'light', accent: '#c98a2d',
      colors: {
        'bg': '#f4eee2', 'bg-canvas': '#ede5d4', 'surface': '#fdf9f0', 'surface-2': '#f8f1e3', 'surface-3': '#f0e6d2',
        'text': '#2b2620', 'text-2': '#6d6253', 'text-3': '#9c907c',
        'border': '#e7dcc6', 'border-strong': '#d6c8ac',
        'accent': '#c98a2d', 'accent-hover': '#b5781f', 'accent-soft': 'rgba(201,138,45,0.14)', 'accent-text': '#ffffff',
        'page-bg': '#fdf8ee', 'selection': 'rgba(201,138,45,0.22)', 'scrollbar-thumb': '#d2c4a8',
      },
    },
    mint: {
      name: '薄荷', mode: 'light', accent: '#2f9e6e',
      colors: {
        'bg': '#edf4ef', 'bg-canvas': '#e2ece5', 'surface': '#f8fbf9', 'surface-2': '#f0f7f2', 'surface-3': '#e5f0e8',
        'text': '#1f2a24', 'text-2': '#4e6257', 'text-3': '#83938a',
        'border': '#dce7df', 'border-strong': '#c6d8cc',
        'accent': '#2f9e6e', 'accent-hover': '#26885d', 'accent-soft': 'rgba(47,158,110,0.13)', 'accent-text': '#ffffff',
        'page-bg': '#f6faf7', 'selection': 'rgba(47,158,110,0.2)', 'scrollbar-thumb': '#bdd0c3',
      },
    },
    lavender: {
      name: '淡紫', mode: 'light', accent: '#8b5cf6',
      colors: {
        'bg': '#f1eefb', 'bg-canvas': '#e7e2f6', 'surface': '#faf9fe', 'surface-2': '#f3f0fb', 'surface-3': '#eae5f6',
        'text': '#26223a', 'text-2': '#5d5578', 'text-3': '#948cb0',
        'border': '#e2ddf2', 'border-strong': '#cfc7e8',
        'accent': '#8b5cf6', 'accent-hover': '#7c4ee0', 'accent-soft': 'rgba(139,92,246,0.13)', 'accent-text': '#ffffff',
        'page-bg': '#f8f6fd', 'selection': 'rgba(139,92,246,0.2)', 'scrollbar-thumb': '#c9c0e4',
      },
    },
    night: {
      name: '暗夜', mode: 'dark', accent: '#0a84ff',
      colors: {
        'bg': '#1a1a1c', 'bg-canvas': '#202022', 'surface': '#262628', 'surface-2': '#2c2c2e', 'surface-3': '#363638',
        'text': '#f2f2f7', 'text-2': '#b7b7be', 'text-3': '#98989f',
        'border': '#3b3b3e', 'border-strong': '#4b4b4f',
        'accent': '#0a84ff', 'accent-hover': '#409cff', 'accent-soft': 'rgba(10,132,255,0.16)', 'accent-text': '#1a1a1c',
        'page-bg': '#262628', 'selection': 'rgba(10,132,255,0.3)', 'scrollbar-thumb': '#5a5a60',
      },
    },
    ocean: {
      name: '深海', mode: 'dark', accent: '#4f8ef7',
      colors: {
        'bg': '#0b1220', 'bg-canvas': '#070d18', 'surface': '#111a2c', 'surface-2': '#172238', 'surface-3': '#1e2b45',
        'text': '#dbe6f5', 'text-2': '#93a4bf', 'text-3': '#5c6b85',
        'border': '#1f2c42', 'border-strong': '#2b3c58',
        'accent': '#4f8ef7', 'accent-hover': '#6ba3ff', 'accent-soft': 'rgba(79,142,247,0.17)', 'accent-text': '#0b1220',
        'page-bg': '#101a2e', 'selection': 'rgba(79,142,247,0.3)', 'scrollbar-thumb': '#2c3b55',
      },
    },
    forest: {
      name: '墨绿', mode: 'dark', accent: '#3dbb84',
      colors: {
        'bg': '#0c1210', 'bg-canvas': '#080e0c', 'surface': '#121a16', 'surface-2': '#18221c', 'surface-3': '#202c24',
        'text': '#dce8e0', 'text-2': '#8fa397', 'text-3': '#5c6e64',
        'border': '#22302a', 'border-strong': '#2f423a',
        'accent': '#3dbb84', 'accent-hover': '#58cf9a', 'accent-soft': 'rgba(61,187,132,0.16)', 'accent-text': '#0c1210',
        'page-bg': '#101713', 'selection': 'rgba(61,187,132,0.28)', 'scrollbar-thumb': '#2c3b33',
      },
    },
    grape: {
      name: '暗紫', mode: 'dark', accent: '#a78bfa',
      colors: {
        'bg': '#120f1a', 'bg-canvas': '#0d0b14', 'surface': '#1a1626', 'surface-2': '#211c30', 'surface-3': '#2a243c',
        'text': '#e6e0f0', 'text-2': '#a196c0', 'text-3': '#6f6588',
        'border': '#2c2540', 'border-strong': '#3b3254',
        'accent': '#a78bfa', 'accent-hover': '#bda4fc', 'accent-soft': 'rgba(167,139,250,0.16)', 'accent-text': '#120f1a',
        'page-bg': '#181424', 'selection': 'rgba(167,139,250,0.3)', 'scrollbar-thumb': '#3b3254',
      },
    },
  }

function scene(name, base, image, colors) {
  const theme = BASE_THEMES[base]
  return { ...theme, name, scene: true, colors: { ...theme.colors, ...colors, 'workspace-image': `url("${image}")` }, accent: colors.accent || theme.accent }
}
export const THEMES = {
  ...BASE_THEMES,
  sky: scene('晴空', 'clean', sky, { bg: '#eef6fe', 'bg-canvas': '#e7f2fd', surface: '#fbfdff', 'surface-2': '#edf5fe', 'surface-3': '#dbeafa', 'sidebar-bg': '#dceefa', 'chrome-bg': '#f1f8fe', border: '#cfdeec', 'text-2': '#475d73', 'text-3': '#62758b', accent: '#2669a7', 'accent-hover': '#1c558a', 'accent-soft': 'rgba(38,105,167,.13)', 'page-bg': '#fcfdff' }),
  meadow: scene('青野', 'mint', meadow, { bg: '#edf6ef', 'bg-canvas': '#e2f0e7', surface: '#fcfefb', 'surface-2': '#edf5eb', 'surface-3': '#dfeedd', 'sidebar-bg': '#dfedde', 'chrome-bg': '#f1f7ec', border: '#ccdfd0', 'text-2': '#486551', 'text-3': '#607565', accent: '#297349', 'accent-hover': '#205d3b', 'accent-soft': 'rgba(41,115,73,.13)', 'page-bg': '#fcfefb' }),
  sunset: scene('霞光', 'cream', sunset, { bg: '#fbefee', 'bg-canvas': '#f7e8eb', surface: '#fffcfa', 'surface-2': '#fcf0ed', 'surface-3': '#f5dedf', 'sidebar-bg': '#f6e0e4', 'chrome-bg': '#fdf2ee', border: '#ead3d5', text: '#372833', 'text-2': '#715365', 'text-3': '#826775', accent: '#a34768', 'accent-hover': '#883452', 'accent-soft': 'rgba(163,71,104,.13)', selection: 'rgba(163,71,104,.22)', 'page-bg': '#fffdfa' }),
  tide: scene('潮汐', 'clean', tide, { bg: '#edf8f7', 'bg-canvas': '#deeff3', surface: '#fafffe', 'surface-2': '#e9f4f4', 'surface-3': '#d6e9eb', 'sidebar-bg': '#d9eeed', 'chrome-bg': '#f0f8f7', border: '#c8dee0', text: '#20343b', 'text-2': '#47656f', 'text-3': '#607c84', accent: '#216d81', 'accent-hover': '#195969', 'accent-soft': 'rgba(33,109,129,.13)', selection: 'rgba(33,109,129,.22)', 'page-bg': '#fcfffe' }),
  stars: scene('星夜', 'ocean', stars, { bg: '#151c35', 'bg-canvas': '#18203b', surface: '#202941', 'surface-2': '#29324e', 'surface-3': '#35405d', 'sidebar-bg': '#1e2945', 'chrome-bg': '#232b43', border: '#3b4660', text: '#eef0fa', 'text-2': '#bec8de', 'text-3': '#a0b1cc', accent: '#a7baff', 'accent-hover': '#c0cdff', 'accent-soft': 'rgba(167,186,255,.16)', 'accent-text': '#18203b', 'page-bg': '#212a40' }),
}
for (const item of Object.values(THEMES)) {
  item.colors = { 'workspace-image': 'none', 'sidebar-bg': item.colors['surface-2'], 'chrome-bg': item.colors.surface, ...item.colors }
}
export const THEME_GROUPS = [
  ['风景与渐变', ['sky', 'meadow', 'sunset', 'tide', 'stars']],
  ['简洁浅色', ['clean', 'cream', 'mint', 'lavender']],
  ['简洁深色', ['night', 'ocean', 'forest', 'grape']],
]
export const getThemeKey = (key, mode) => THEMES[key]?.mode === mode ? key : mode === 'dark' ? 'night' : 'clean'
