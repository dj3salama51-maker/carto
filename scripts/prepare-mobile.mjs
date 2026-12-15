import fs from 'node:fs';
import path from 'node:path';

const target = (process.argv[2] ?? 'customer').toLowerCase();
const configs = {
  customer: {
    appId: 'app.carto.customer',
    appName: 'Carto',
    webDir: '../apps/customer/dist',
    path: '/',
  },
  delivery: {
    appId: 'app.carto.driver',
    appName: 'Carto Captain',
    webDir: '../apps/delivery/dist',
    path: '/delivery/',
  },
  merchant: {
    appId: 'app.carto.merchant',
    appName: 'Carto Partner',
    webDir: '../apps/merchant/dist',
    path: '/merchant/',
  },
  admin: {
    appId: 'app.carto.admin',
    appName: 'Carto Operations',
    webDir: '../apps/admin/dist',
    path: '/admin/',
  },
};

const selected = configs[target];
if (!selected) {
  console.error('Usage: node scripts/prepare-mobile.mjs [customer|delivery|merchant|admin]');
  process.exit(1);
}

const liveBase = process.env.CARTO_PUBLIC_URL || 'https://carto-production-61c6bd43.up.railway.app';
const out = {
  appId: selected.appId,
  appName: selected.appName,
  webDir: selected.webDir,
  server: {
    url: `${liveBase.replace(/\/$/, '')}${selected.path}`,
    cleartext: false,
  },
};

const outPath = path.resolve(process.cwd(), 'mobile/capacitor.config.json');
fs.writeFileSync(outPath, JSON.stringify(out, null, 2));
console.log(`Updated ${outPath} for "${target}" -> ${out.server.url}`);
