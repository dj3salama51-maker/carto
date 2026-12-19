import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import { config } from './core/config.js';
import { createDatabase } from './core/db/database.js';
import { createSnapshotSyncManager } from './core/db/pgSync.js';
import { seedDatabase } from './core/db/seed.js';
import { EventBus } from './core/events.js';
import { createRateLimiter } from './core/rateLimit.js';
import { createAccountingRouter } from './modules/accounting/accounting.routes.js';
import { AccountingService } from './modules/accounting/accounting.service.js';
import { createAdminRouter } from './modules/admin/admin.routes.js';
import { createAIRouter } from './modules/ai/ai.routes.js';
import { AIService } from './modules/ai/ai.service.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createCatalogRouter } from './modules/catalog/catalog.routes.js';
import { createGeoRouter } from './modules/geo/geo.routes.js';
import { GeoService } from './modules/geo/geo.service.js';
import { RoutingService } from './modules/geo/routing.service.js';
import { createMerchantRouter } from './modules/merchant/merchant.routes.js';
import { createNotificationsRouter } from './modules/notifications/notifications.routes.js';
import { NotificationsService } from './modules/notifications/notifications.service.js';
import { createOrdersRouter } from './modules/orders/orders.routes.js';
import { OrdersService } from './modules/orders/orders.service.js';
import { createPreferencesRouter } from './modules/preferences/preferences.routes.js';
import { PreferencesService } from './modules/preferences/preferences.service.js';
import { createPricingRouter } from './modules/pricing/pricing.routes.js';
import { PricingService } from './modules/pricing/pricing.service.js';
import { createPromosRouter } from './modules/promos/promos.routes.js';
import { PromosService } from './modules/promos/promos.service.js';
import { createWalletRouter } from './modules/wallet/wallet.routes.js';
import { WalletService } from './modules/wallet/wallet.service.js';
import { createZonesRouter } from './modules/zones/zones.routes.js';
import { ZonesService } from './modules/zones/zones.service.js';
import { attachSocketServer } from './realtime/socket.js';

export interface CreateAppOptions {
  dbPath?: string;
  seedDemo?: boolean;
  initialSyncedAt?: string | null;
  databaseUrl?: string;
}

const currentDir = path.dirname(fileURLToPath(import.meta.url));
// Works identically whether running from src/ via tsx or dist/ via node
const appsRootDir = path.resolve(currentDir, '../..');

function mountSpaApp(
  app: express.Express,
  mountPath: string,
  distDir: string
): boolean {
  const indexHtml = path.join(distDir, 'index.html');
  if (!fs.existsSync(indexHtml)) {
    return false;
  }

  const staticOptions: NonNullable<Parameters<typeof express.static>[1]> = {
    setHeaders: (res, filePath) => {
      const base = path.basename(filePath);
      if (base === 'sw.js') {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Service-Worker-Allowed', mountPath === '/' ? '/' : `${mountPath}/`);
      } else if (base === 'manifest.webmanifest') {
        res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
      } else if (base === 'index.html') {
        res.setHeader('Cache-Control', 'no-cache');
      }
    },
  };

  if (mountPath !== '/') {
    app.use(mountPath, express.static(distDir, staticOptions));
    app.get(`${mountPath}/*`, (_req, res) => {
      res.sendFile(indexHtml);
    });
  } else {
    app.use('/', express.static(distDir, staticOptions));
    app.get('*', (req, res, next) => {
      if (
        req.path.startsWith('/api') ||
        req.path.startsWith('/socket.io') ||
        req.path.startsWith('/delivery') ||
        req.path.startsWith('/merchant') ||
        req.path.startsWith('/admin')
      ) {
        next();
        return;
      }
      res.sendFile(indexHtml);
    });
  }

  return true;
}

export function createApp(options?: CreateAppOptions) {
  const seedDemo = options?.seedDemo ?? config.seedDemoData;
  const resolvedDbPath = options?.dbPath ?? config.dbPath;
  const db = createDatabase(resolvedDbPath);
  seedDatabase(db, { seedDemo });

  const snapshotManager = createSnapshotSyncManager(
    db,
    resolvedDbPath,
    options?.databaseUrl ?? config.databaseUrl,
    options?.initialSyncedAt ?? null
  );
  if (!options?.initialSyncedAt && (options?.databaseUrl ?? config.databaseUrl) && resolvedDbPath !== ':memory:') {
    snapshotManager.scheduleSync();
  }

  const events = new EventBus();
  const app = express();
  const httpServer = http.createServer(app);
  const io = attachSocketServer(httpServer, events);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    next();
  });
  app.use(cors({ origin: config.corsOrigin }));
  app.use('/api/admin/restore', express.json({ limit: '15mb' }));
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', (req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      res.on('finish', () => {
        if (res.statusCode < 400) {
          snapshotManager.scheduleSync();
        }
      });
    }
    next();
  });
  app.use('/api', createRateLimiter({ windowMs: 60_000, maxRequests: 600, keyPrefix: 'api' }));

  const routingService = new RoutingService();
  const geoService = new GeoService(db, events, routingService);
  const preferencesService = new PreferencesService(db, events);
  const promosService = new PromosService(db);
  const zonesService = new ZonesService(db, events);
  const notificationsService = new NotificationsService(db, events);
  const walletService = new WalletService(db, events);
  const pricingService = new PricingService(db, routingService, zonesService);
  const accountingService = new AccountingService(
    db,
    pricingService,
    events,
    notificationsService
  );
  const ordersService = new OrdersService(
    db,
    geoService,
    preferencesService,
    promosService,
    events,
    zonesService,
    walletService,
    notificationsService,
    pricingService,
    accountingService
  );
  const aiService = new AIService(db, preferencesService);

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'carto-server',
      phase: 4,
      features: [
        'zones',
        'wallet',
        'loyalty',
        'notifications',
        'merchant-portal',
        'analytics',
        'spatial-index',
      ],
      ai: aiService.getStatus(),
      persistence: snapshotManager.getStatus(),
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', createAuthRouter(db));
  app.use('/api', createCatalogRouter(db, pricingService));
  app.use('/api', createPricingRouter(db, pricingService));
  app.use('/api', createAccountingRouter(accountingService, pricingService));
  app.use('/api', createPreferencesRouter(db, preferencesService));
  app.use('/api', createPromosRouter(promosService));
  app.use('/api', createGeoRouter(geoService, routingService, pricingService));
  app.use('/api', createZonesRouter(zonesService));
  app.use('/api', createNotificationsRouter(notificationsService));
  app.use(
    '/api',
    createWalletRouter(walletService, notificationsService, seedDemo, ordersService)
  );
  app.use('/api', createOrdersRouter(ordersService));
  app.use('/api', createMerchantRouter(db, ordersService));
  app.use('/api', createAIRouter(aiService));
  app.use('/api', createAdminRouter(db, aiService, io, geoService, events, snapshotManager));

  // Direct Android APK downloads (built by GitHub Actions -> Release tag: android-latest)
  const APK_RELEASE_BASE =
    process.env.APK_RELEASE_BASE_URL ||
    'https://github.com/dj3salama51-maker/carto/releases/download/android-latest';
  const APK_FILE_MAP: Record<string, string> = {
    customer: 'carto-customer.apk',
    delivery: 'carto-delivery.apk',
    admin: 'carto-admin.apk',
  };

  app.get('/api/download/android/info', (_req, res) => {
    res.json({
      releaseBase: APK_RELEASE_BASE,
      apps: {
        customer: `${APK_RELEASE_BASE}/${APK_FILE_MAP.customer}`,
        delivery: `${APK_RELEASE_BASE}/${APK_FILE_MAP.delivery}`,
        admin: `${APK_RELEASE_BASE}/${APK_FILE_MAP.admin}`,
      },
    });
  });

  app.get('/api/download/android/:app', (req, res) => {
    const key = String(req.params.app || '').toLowerCase();
    const filename = APK_FILE_MAP[key];
    if (!filename) {
      res.status(404).json({ error: 'Unknown app target. Use customer, delivery, or admin.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-cache');
    res.redirect(302, `${APK_RELEASE_BASE}/${filename}`);
  });

  // Ensure unknown API endpoints always return JSON 404 rather than SPA HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  // Unified production hosting: serve built PWAs under /delivery, /merchant, /admin, and /
  mountSpaApp(app, '/delivery', path.join(appsRootDir, 'delivery', 'dist'));
  mountSpaApp(app, '/merchant', path.join(appsRootDir, 'merchant', 'dist'));
  mountSpaApp(app, '/admin', path.join(appsRootDir, 'admin', 'dist'));
  mountSpaApp(app, '/', path.join(appsRootDir, 'customer', 'dist'));

  app.use(
    (
      err: Error,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      console.error('[Carto Server Error]', err.message);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Internal server error' });
      }
    }
  );

  const close = async () => {
    await snapshotManager.flushNow().catch(() => {});
    snapshotManager.dispose();
    await new Promise<void>((resolve) => {
      io.close(() => {
        if (httpServer.listening) {
          httpServer.close(() => resolve());
          httpServer.closeAllConnections?.();
        } else {
          resolve();
        }
      });
    });
    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // ignore if memory or closed
    }
    db.close();
  };

  return {
    app,
    httpServer,
    io,
    db,
    events,
    services: {
      geoService,
      preferencesService,
      promosService,
      zonesService,
      notificationsService,
      walletService,
      ordersService,
      aiService,
    },
    close,
  };
}
