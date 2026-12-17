// Built-in themes. Users can duplicate any of these in the Theme Studio.
// Schema (all fields optional except id/name; missing values come from DEFAULT_THEME):
// {
//   id, name, author, description,
//   classic: bool                      -> leave YouTube Music's own styling untouched
//   colors: { background, surface, surfaceAlt, text, textSecondary, accent, accentText, border },
//   font: { family },                  -> CSS font-family stack ('' keeps the default font)
//   radius: px,                        -> corner radius for cards, menus, search box
//   chrome: { glass, opacity, blur },  -> translucent nav bar, sidebar and player bar
//   backdrop: { type: none|gradient|image|albumArt, gradient, animate, image, blur, dim },
//   dynamic: off|accent|full,          -> follow the colours of the current album art
//   customCss: ''                      -> appended last; may use the --au-* variables
// }

const DEFAULT_THEME = {
  id: 'custom',
  name: 'Custom theme',
  author: '',
  description: '',
  classic: false,
  colors: {
    background: '#0c0b14',
    surface: '#14121f',
    surfaceAlt: '#1d1a2c',
    text: '#eceaf6',
    textSecondary: '#a19cba',
    accent: '#8b5cf6',
    accentText: '#ffffff',
    border: '#2a2640'
  },
  font: { family: '' },
  radius: 12,
  chrome: { glass: false, opacity: 0.72, blur: 24 },
  backdrop: { type: 'none', gradient: '', animate: false, image: '', blur: 60, dim: 0.55 },
  dynamic: 'off',
  customCss: ''
};

const BUILTIN = [
  {
    id: 'aurora',
    name: 'Aurora',
    author: 'Aurora Music',
    description: 'Northern-lights gradient backdrop with frosted glass chrome.',
    colors: {
      background: '#0b0a14', surface: '#15121f', surfaceAlt: '#1f1b2e', text: '#eeecf8',
      textSecondary: '#a6a1c0', accent: '#8b5cf6', accentText: '#ffffff', border: '#2b2742'
    },
    font: { family: '"Segoe UI Variable Text", "Segoe UI", Inter, Roboto, sans-serif' },
    radius: 14,
    chrome: { glass: true, opacity: 0.6, blur: 28 },
    backdrop: {
      type: 'gradient',
      gradient: 'radial-gradient(60% 50% at 15% 10%, #2dd4bf55 0%, transparent 70%), radial-gradient(50% 60% at 85% 20%, #8b5cf666 0%, transparent 70%), radial-gradient(70% 60% at 60% 100%, #f472b644 0%, transparent 70%), linear-gradient(180deg, #0d0b1a 0%, #07060d 100%)',
      animate: true, blur: 0, dim: 0.15
    }
  },
  {
    id: 'chameleon',
    name: 'Chameleon',
    author: 'Aurora Music',
    description: 'The whole UI takes on the colours of whatever is playing, over a blurred album-art backdrop.',
    colors: {
      background: '#0b0b10', surface: '#131318', surfaceAlt: '#1c1c23', text: '#f1f1f4',
      textSecondary: '#a3a3ad', accent: '#f472b6', accentText: '#0b0b0f', border: '#2a2a33'
    },
    radius: 14,
    chrome: { glass: true, opacity: 0.55, blur: 30 },
    backdrop: { type: 'albumArt', blur: 90, dim: 0.62, animate: false },
    dynamic: 'full'
  },
  {
    id: 'midnight',
    name: 'Midnight',
    author: 'Aurora Music',
    description: 'Deep navy with a cool electric-blue accent.',
    colors: {
      background: '#0a0f1c', surface: '#0f1728', surfaceAlt: '#16213a', text: '#e6ecf7',
      textSecondary: '#93a1bd', accent: '#4f8cff', accentText: '#ffffff', border: '#22304d'
    },
    radius: 10
  },
  {
    id: 'oled',
    name: 'OLED Black',
    author: 'Aurora Music',
    description: 'True black for OLED screens. Accent follows the album art.',
    colors: {
      background: '#000000', surface: '#000000', surfaceAlt: '#111111', text: '#ffffff',
      textSecondary: '#9b9b9b', accent: '#ff3d6e', accentText: '#ffffff', border: '#1c1c1c'
    },
    radius: 8,
    dynamic: 'accent'
  },
  {
    id: 'frost',
    name: 'Frost',
    author: 'Aurora Music',
    description: 'Muted arctic blues and greys.',
    colors: {
      background: '#2e3440', surface: '#3b4252', surfaceAlt: '#434c5e', text: '#eceff4',
      textSecondary: '#b4bccc', accent: '#88c0d0', accentText: '#1f242d', border: '#4c566a'
    },
    radius: 10
  },
  {
    id: 'sunset',
    name: 'Sunset',
    author: 'Aurora Music',
    description: 'Warm dusk gradient with coral highlights.',
    colors: {
      background: '#170d12', surface: '#22131a', surfaceAlt: '#2e1a23', text: '#fbe9ee',
      textSecondary: '#cda3ae', accent: '#ff7a59', accentText: '#1a0b07', border: '#3d2430'
    },
    radius: 16,
    chrome: { glass: true, opacity: 0.66, blur: 22 },
    backdrop: {
      type: 'gradient',
      gradient: 'radial-gradient(80% 60% at 100% 0%, #ff7a5940 0%, transparent 65%), radial-gradient(70% 70% at 0% 100%, #c026d340 0%, transparent 65%), linear-gradient(160deg, #1d0f17 0%, #0e070b 100%)',
      animate: true, blur: 0, dim: 0.1
    }
  },
  {
    id: 'forest',
    name: 'Forest',
    author: 'Aurora Music',
    description: 'Calm evergreen with a mint accent.',
    colors: {
      background: '#0c1410', surface: '#121d17', surfaceAlt: '#19271f', text: '#e7f2ea',
      textSecondary: '#97b2a0', accent: '#34d399', accentText: '#052e1d', border: '#24362b'
    },
    radius: 12
  },
  {
    id: 'rose',
    name: 'Rosé',
    author: 'Aurora Music',
    description: 'Soft pinks and lavender on a dusky base.',
    colors: {
      background: '#191724', surface: '#1f1d2e', surfaceAlt: '#26233a', text: '#e0def4',
      textSecondary: '#908caa', accent: '#ebbcba', accentText: '#191724', border: '#393552'
    },
    radius: 14
  },
  {
    id: 'classic',
    name: 'Classic',
    author: 'YouTube Music',
    description: 'YouTube Music exactly as Google ships it. Only the window chrome is themed.',
    classic: true,
    colors: {
      background: '#030303', surface: '#0f0f0f', surfaceAlt: '#212121', text: '#ffffff',
      textSecondary: '#aaaaaa', accent: '#ff0033', accentText: '#ffffff', border: '#2a2a2a'
    },
    radius: 8
  }
];

module.exports = { DEFAULT_THEME, BUILTIN };
