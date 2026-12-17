import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    lib: {
      entry: 'src/workers/nesting.worker.ts',
      name: 'NestingWorker',
      fileName: 'nesting.worker',
      formats: ['es'],
    },
    target: 'es2022',
    minify: 'esbuild',
    rollupOptions: {
      external: ['three'],
      output: { globals: { three: 'THREE' } },
    },
    outDir: 'dist/workers',
  },
})
