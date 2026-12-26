import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Anchored to this checkout: a bare `**/.claude/worktrees/**` would also match
// every file when the dev server itself runs inside a worktree.
const nestedWorktrees = fileURLToPath(new URL('./.claude/worktrees/**', import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { watch: { ignored: [nestedWorktrees] } },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/tone/')) return 'tone';
        },
      },
    },
  },
  test: { environment: 'node', include: ['src/**/*.test.ts'], passWithNoTests: true },
});
