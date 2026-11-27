import { defineManifest } from '@crxjs/vite-plugin'
import pkg from './package.json'

export default defineManifest({
  manifest_version: 3,
  name: 'PinkyUp',
  description: pkg.description,
  version: pkg.version,

  icons: {
    48: 'logo.png',
  },

  permissions: [
    'sidePanel',
    'storage',
  ],

  host_permissions: [
    'https://www.amazon.com/*',
  ],

  background: {
    service_worker: 'src/background/service-worker.ts',
    type: 'module',
  },

  action: {},

  side_panel: {
    default_path: 'src/sidepanel/index.html',
  },

  content_scripts: [{
    js: ['src/content/main.tsx'],
    matches: ['https://www.amazon.com/*'],
    run_at: 'document_idle',
  }],
})
