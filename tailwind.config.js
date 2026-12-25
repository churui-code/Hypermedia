/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ['class'],
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['-apple-system', 'BlinkMacSystemFont', '"PingFang SC"', '"Microsoft YaHei"', '"Segoe UI"', 'Roboto', 'sans-serif'],
        serif: ['"Songti SC"', '"STSong"', '"Noto Serif CJK SC"', 'Georgia', 'serif'],
      },
      colors: {
        // 方向 C（移动端）调色板：深炭蓝底 + 米白主按钮；红只给字标、进度条与片库页签下划线
        m: {
          bg: '#0e0f12', surface: '#17181c', 'surface-2': '#20222a',
          fg: '#f2f3f5', 'fg-2': '#aeb1ba', 'fg-3': '#8b8f99',
          line: 'rgba(255,255,255,.09)', glass: 'rgba(255,255,255,.08)', 'glass-2': 'rgba(255,255,255,.14)',
          'on-img': 'rgba(242,243,245,.74)', accent: '#e50914', btn: '#f2f3f5', 'btn-fg': '#0e0f12',
        },
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
        },
      },
      // 移动端整页背景（参考奈飞移动端）：顶部一层稍浅的黑，向下收到底色 m.bg
      backgroundImage: {
        'm-page': 'linear-gradient(180deg, #26272d 0%, #1a1b20 14%, #14151a 32%, #0e0f12 60%)',
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
      keyframes: {
        'accordion-down': {
          from: { height: '0' },
          to: { height: 'var(--radix-accordion-content-height)' },
        },
        'accordion-up': {
          from: { height: 'var(--radix-accordion-content-height)' },
          to: { height: '0' },
        },
      },
      animation: {
        'accordion-down': 'accordion-down 0.2s ease-out',
        'accordion-up': 'accordion-up 0.2s ease-out',
      },
    },
  },
  plugins: [require('tailwindcss-animate')],
}
