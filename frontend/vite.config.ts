import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    assetsDir: 'chunks',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const p = id.replace(/\\/g, '/');
          if (!p.includes('/node_modules/')) return undefined;
          if (
            p.includes('/node_modules/react/') ||
            p.includes('/node_modules/react-dom/') ||
            p.includes('/node_modules/react-router') ||
            p.includes('/node_modules/scheduler/')
          ) {
            return 'vendor-react';
          }
          if (p.includes('/node_modules/@supabase/')) {
            return 'vendor-supabase';
          }
          if (
            p.includes('/node_modules/lucide-react/') ||
            p.includes('/node_modules/sonner/') ||
            p.includes('/node_modules/cmdk/') ||
            p.includes('/node_modules/@radix-ui/') ||
            p.includes('/node_modules/clsx/') ||
            p.includes('/node_modules/tailwind-merge/') ||
            p.includes('/node_modules/class-variance-authority/')
          ) {
            return 'vendor-ui';
          }
          if (p.includes('/node_modules/jszip/')) {
            return 'vendor-jszip';
          }
          if (p.includes('/node_modules/docx-preview/')) {
            return 'vendor-docx';
          }
          if (
            p.includes('/node_modules/jspdf/') ||
            p.includes('/node_modules/html2canvas/') ||
            p.includes('/node_modules/qrcode/')
          ) {
            return 'vendor-pdf';
          }
          if (p.includes('/node_modules/@tanstack/')) {
            return 'vendor-table';
          }
          return undefined;
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      '/health': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
})
