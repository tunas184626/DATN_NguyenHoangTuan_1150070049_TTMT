import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: `http://localhost:${process.env.WEBGIS_DEV_API_PORT ?? '3001'}`,
        changeOrigin: true,
      },
    },
  },
})
