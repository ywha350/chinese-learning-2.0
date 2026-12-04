import { defineConfig, loadEnv } from 'vite'
import { qwenTts } from './server/tts.js'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig(({mode})=>({
  plugins: [qwenTts(()=>loadEnv(mode,process.cwd(),'DASHSCOPE_')), VitePWA({
    registerType: 'autoUpdate',
    manifest: {
      name: '중국어 회화', short_name: '중국어 회화', lang: 'ko',
      start_url: '/', display: 'standalone', background_color: '#ffffff',
      theme_color: '#ffffff',
      icons: [192, 512].map(size => ({
        src: '/icon-' + size + '.png', sizes: size + 'x' + size, type: 'image/png'
      }))
    },
    workbox: {
      globPatterns: ['**/*.{html,js,css,svg,png,woff2}'],
      maximumFileSizeToCacheInBytes: 4 * 1024 * 1024
    }
  })]
}))
