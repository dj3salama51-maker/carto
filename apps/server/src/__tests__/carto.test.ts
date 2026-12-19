import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { AddressInfo } from 'node:net';
import { io as ioClient } from 'socket.io-client';
import {
  haversineDistanceKm,
  scoreDriverCandidate,
  type AIApiKeyRecord,
  type AIChatResponse,
  type AvailableAIModelOption,
  type DeliveryPriceEstimate,
  type DeliveryPricingRules,
  type DriverAccountSummary,
  type DriverLedgerTransaction,
  type DriverProfile,
  type DriverSettlement,
  type DriverSettlementPreview,
  type GeocodeResult,
  type InstaPayWebhookResult,
  type Order,
  type OrderMessage,
  type PaymentReceivingConfig,
  type Product,
  type PromoCode,
  type SavedAddress,
  type Store,
  type SystemMetrics,
  type UserProfile,
  type DriverMatchCandidate,
  type WalletSummary,
  type WalletTopUpRequest,
} from '@carto/shared';
import { createApp } from '../app.js';
import { config } from '../core/config.js';
import { LocalSmartAIProvider } from '../modules/ai/local.provider.js';
import { decodeEncodedPolyline, RoutingService } from '../modules/geo/routing.service.js';

describe('Carto Core Geo & Scoring', () => {
  it('computes realistic haversine distance and scores closer driver higher', () => {
    const store = { lat: 30.0496, lng: 31.2398 };
    const customer = { lat: 30.0444, lng: 31.2357 };

    const dist = haversineDistanceKm(store, customer);
    assert.ok(dist > 0.4 && dist < 1.2, `Expected ~0.7km, got ${dist}`);

    const closeDriver = scoreDriverCandidate({
      driverLoc: { lat: 30.0486, lng: 31.239 },
      storeLoc: store,
      customerLoc: customer,
      rating: 4.9,
      vehicleType: 'motorcycle',
    });

    const farDriver = scoreDriverCandidate({
      driverLoc: { lat: 30.062, lng: 31.255 },
      storeLoc: store,
      customerLoc: customer,
      rating: 4.9,
      vehicleType: 'motorcycle',
    });

    assert.ok(
      closeDriver.score < farDriver.score,
      'Closer driver should have lower (better) score'
    );

    const bikeHeavy = scoreDriverCandidate({
      driverLoc: store,
      storeLoc: store,
      customerLoc: customer,
      rating: 4.8,
      vehicleType: 'bicycle',
      heavyOrder: true,
    });
    const carHeavy = scoreDriverCandidate({
      driverLoc: store,
      storeLoc: store,
      customerLoc: customer,
      rating: 4.8,
      vehicleType: 'car',
      heavyOrder: true,
    });
    assert.ok(carHeavy.score < bikeHeavy.score, 'Heavy order should favor car over bicycle');

    // Strictly nearest bicycle must beat a farther motorcycle even on >6km trips
    const farCustomer = { lat: 30.14, lng: 31.34 };
    const closeBike = scoreDriverCandidate({
      driverLoc: { lat: 30.0497, lng: 31.2399 },
      storeLoc: store,
      customerLoc: farCustomer,
      rating: 4.7,
      vehicleType: 'bicycle',
      heavyOrder: false,
    });
    const fartherMoto = scoreDriverCandidate({
      driverLoc: { lat: 30.068, lng: 31.258 },
      storeLoc: store,
      customerLoc: farCustomer,
      rating: 4.95,
      vehicleType: 'motorcycle',
      heavyOrder: false,
    });
    assert.ok(
      closeBike.score < fartherMoto.score,
      'Closer bicycle should beat farther motorcycle on normal orders'
    );
  });
});

describe('Carto Hybrid AI Local Provider', () => {
  it('handles Arabic healthy food query and English pharmacy query', async () => {
    const instance = createApp({ dbPath: ':memory:', seedDemo: true });
    try {
      const prefs = instance.services.preferencesService.getUserPreferences('user-customer-1');
      const stores = instance.db
        .prepare('SELECT * FROM stores')
        .all() as unknown as Array<Record<string, unknown>>;
      const products = instance.db
        .prepare('SELECT * FROM products')
        .all() as unknown as Array<Record<string, unknown>>;

      const mappedStores = stores.map((s) => ({
        id: String(s.id),
        nameAr: String(s.name_ar),
        nameEn: String(s.name_en),
        descriptionAr: String(s.description_ar),
        descriptionEn: String(s.description_en),
        category: s.category as 'restaurant' | 'supermarket' | 'pharmacy' | 'general',
        lat: Number(s.lat),
        lng: Number(s.lng),
        addressAr: String(s.address_ar),
        addressEn: String(s.address_en),
        rating: Number(s.rating),
        reviewCount: Number(s.review_count ?? 120),
        prepMinutes: Number(s.prep_minutes),
        deliveryFeeBase: Number(s.delivery_fee_base),
        imageEmoji: String(s.image_emoji),
        coverUrl: String(s.cover_url ?? ''),
        tags: JSON.parse(String(s.tags_json)) as string[],
        isOpen: true,
        distanceKm: 0.8,
        etaMinutes: 18,
      }));

      const mappedProducts = products.map((p) => ({
        id: String(p.id),
        storeId: String(p.store_id),
        nameAr: String(p.name_ar),
        nameEn: String(p.name_en),
        descriptionAr: String(p.description_ar),
        descriptionEn: String(p.description_en),
        price: Number(p.price),
        category: p.category as 'restaurant' | 'supermarket' | 'pharmacy' | 'general',
        tags: JSON.parse(String(p.tags_json)) as string[],
        imageEmoji: String(p.image_emoji),
        imageUrl: String(p.image_url ?? ''),
        rating: Number(p.rating),
        isAvailable: true,
        weightKg: Number(p.weight_kg),
      }));

      const provider = new LocalSmartAIProvider();
      const arRes = await provider.assistOrder({
        message: 'عاوز أكل صحي سريع',
        lang: 'ar',
        preferences: prefs,
        stores: mappedStores,
        products: mappedProducts,
      });

      assert.equal(arRes.provider, 'local');
      assert.ok(arRes.suggestedProducts.length > 0);
      assert.ok(arRes.detectedIntent.tags.includes('healthy'));
      assert.ok(arRes.quickCartBundle && arRes.quickCartBundle.items.length > 0);

      const enRes = await provider.assistOrder({
        message: 'pharmacy medicine for headache',
        lang: 'en',
        preferences: prefs,
        stores: mappedStores,
        products: mappedProducts,
      });

      assert.ok(enRes.detectedIntent.categories.includes('pharmacy'));
      assert.equal(enRes.suggestedProducts[0].product.category, 'pharmacy');
    } finally {
      await instance.close();
    }
  });
});

describe('Carto End-to-End Pro API Lifecycle', () => {
  let appCtx: ReturnType<typeof createApp>;
  let baseUrl: string;
  let customerToken = '';
  let driver1Token = '';
  let driver2Token = '';
  let driver3Token = '';
  let adminToken = '';

  before(async () => {
    appCtx = createApp({ dbPath: ':memory:', seedDemo: true });
    await new Promise<void>((resolve) => {
      appCtx.httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = appCtx.httpServer.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const login = async (email: string) => {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'carto123' }),
      });
      assert.equal(res.status, 200);
      const json = (await res.json()) as { token: string };
      return json.token;
    };

    customerToken = await login('customer@carto.app');
    driver1Token = await login('driver1@carto.app');
    driver2Token = await login('driver2@carto.app');
    driver3Token = await login('driver3@carto.app');
    adminToken = await login('admin@carto.app');
  });

  after(async () => {
    await appCtx.close();
  });

  it('supports geocoding, structured addresses, promos, favorites, nearest-driver cascade, live chat & reviews', async () => {
    // 1. Address search & reverse geocoding
    const searchRes = await fetch(
      `${baseUrl}/api/geo/search?q=${encodeURIComponent('الزمالك')}&lang=ar`
    );
    assert.equal(searchRes.status, 200);
    const searchJson = (await searchRes.json()) as { results: GeocodeResult[] };
    assert.ok(searchJson.results.length > 0);

    const revRes = await fetch(
      `${baseUrl}/api/geo/reverse?lat=30.0444&lng=31.2357&lang=ar`
    );
    assert.equal(revRes.status, 200);
    const revJson = (await revRes.json()) as { result: GeocodeResult };
    assert.ok(revJson.result.shortName.length > 0);

    // 2. Save structured address
    const addrRes = await fetch(`${baseUrl}/api/addresses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({
        label: 'النادي',
        addressText: 'الزمالك - شارع الجبلاية',
        lat: 30.06,
        lng: 31.22,
        building: '19',
        floor: '3',
        apartment: '7',
        landmark: 'أمام بوابة النادي',
      }),
    });
    assert.equal(addrRes.status, 201);
    const savedAddr = ((await addrRes.json()) as { address: SavedAddress }).address;
    assert.equal(savedAddr.building, '19');

    // 3. Toggle favorite
    const favRes = await fetch(`${baseUrl}/api/favorites/toggle`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({ targetType: 'store', targetId: 'store-nile-grill' }),
    });
    assert.equal(favRes.status, 200);
    assert.equal(((await favRes.json()) as { favorited: boolean }).favorited, true);

    // 4. Update preferences & query AI
    const prefRes = await fetch(`${baseUrl}/api/preferences`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({
        favoriteCategories: ['restaurant', 'pharmacy'],
        preferredTags: ['healthy', 'fast'],
        deliveryPriority: 'fastest',
      }),
    });
    assert.equal(prefRes.status, 200);

    const chatRes = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({
        message: 'عاوز وجبة صحية وسريعة',
        lat: 30.0444,
        lng: 31.2357,
        lang: 'ar',
      }),
    });
    assert.equal(chatRes.status, 200);
    const chatJson = (await chatRes.json()) as AIChatResponse;
    assert.ok(chatJson.suggestedProducts.length > 0);

    // 5. Validate promo code CARTO20
    const promosRes = await fetch(`${baseUrl}/api/promos`);
    assert.equal(promosRes.status, 200);
    const promosList = ((await promosRes.json()) as { promos: PromoCode[] }).promos;
    assert.ok(promosList.some((p) => p.code === 'CARTO20'));

    const valRes = await fetch(`${baseUrl}/api/promos/validate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({ code: 'CARTO20', subtotal: 370, deliveryFee: 18 }),
    });
    assert.equal(valRes.status, 200);
    const valJson = (await valRes.json()) as { valid: boolean; discountAmount: number };
    assert.equal(valJson.valid, true);
    assert.equal(valJson.discountAmount, 60); // 20% of 370 capped at maxDiscount 60

    // 6. Place order with promo + structured delivery details -> auto-assign Driver 1
    const orderRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({
        storeId: 'store-nile-grill',
        items: [{ productId: 'prod-1', quantity: 2 }],
        deliveryAddress: 'وسط البلد - طلعت حرب',
        deliveryLat: 30.0444,
        deliveryLng: 31.2357,
        deliveryDetails: { building: '14', floor: '4', apartment: '12', landmark: 'الميدان' },
        promoCode: 'CARTO20',
        paymentMethod: 'cash',
        aiAssisted: true,
      }),
    });
    assert.equal(orderRes.status, 201);
    const createdJson = (await orderRes.json()) as { order: Order };
    assert.equal(createdJson.order.status, 'assigned');
    assert.equal(createdJson.order.driverId, 'user-driver-1');
    assert.equal(createdJson.order.promoCode, 'CARTO20');
    assert.equal(createdJson.order.discountAmount, 60);
    assert.ok(createdJson.order.timeline.length >= 2);

    const orderId = createdJson.order.id;

    // 7. Driver 1 declines -> cascades to Driver 2
    const declineRes = await fetch(`${baseUrl}/api/orders/${orderId}/respond`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${driver1Token}`,
      },
      body: JSON.stringify({ accept: false }),
    });
    assert.equal(declineRes.status, 200);
    const cascadedJson = (await declineRes.json()) as { order: Order };
    assert.equal(cascadedJson.order.driverId, 'user-driver-2');

    // 8. Driver 2 accepts, exchanges live chat message, updates GPS, and delivers
    const acceptRes = await fetch(`${baseUrl}/api/orders/${orderId}/respond`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${driver2Token}`,
      },
      body: JSON.stringify({ accept: true }),
    });
    assert.equal(acceptRes.status, 200);

    const msgSendRes = await fetch(`${baseUrl}/api/orders/${orderId}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({ text: 'أنا عند البوابة' }),
    });
    assert.equal(msgSendRes.status, 201);

    const msgListRes = await fetch(`${baseUrl}/api/orders/${orderId}/messages`, {
      headers: { Authorization: `Bearer ${driver2Token}` },
    });
    assert.equal(msgListRes.status, 200);
    const msgs = ((await msgListRes.json()) as { messages: OrderMessage[] }).messages;
    assert.equal(msgs.length, 1);

    const gpsRes = await fetch(`${baseUrl}/api/drivers/me/location`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${driver2Token}`,
      },
      body: JSON.stringify({ lat: 30.046, lng: 31.237, speedKmh: 28 }),
    });
    assert.equal(gpsRes.status, 200);

    for (const nextStatus of ['picked_up', 'on_the_way', 'delivered'] as const) {
      const stRes = await fetch(`${baseUrl}/api/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${driver2Token}`,
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      assert.equal(stRes.status, 200);
    }

    // 9. Customer submits post-delivery review
    const reviewRes = await fetch(`${baseUrl}/api/orders/${orderId}/review`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({
        storeRating: 5,
        driverRating: 5,
        comment: 'توصيل سريع واحترافي',
      }),
    });
    assert.equal(reviewRes.status, 201);
    const reviewedOrder = ((await reviewRes.json()) as { order: Order }).order;
    assert.equal(reviewedOrder.ratingGiven?.storeRating, 5);

    // 10. Verify Admin candidates & metrics
    const candRes = await fetch(`${baseUrl}/api/orders/${orderId}/candidates`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(candRes.status, 200);

    const metricsRes = await fetch(`${baseUrl}/api/admin/metrics`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(metricsRes.status, 200);
    const metricsJson = (await metricsRes.json()) as { metrics: SystemMetrics };
    assert.equal(metricsJson.metrics.totalOrders, 1);
    assert.equal(metricsJson.metrics.deliveredOrders, 1);
  });

  it('rejects unauthenticated Socket.IO connections and accepts valid JWT tokens', async () => {
    await new Promise<void>((resolve, reject) => {
      const badSocket = ioClient(baseUrl, {
        transports: ['websocket'],
        reconnection: false,
      });
      badSocket.on('connect', () => {
        badSocket.close();
        reject(new Error('Unauthenticated socket should not connect'));
      });
      badSocket.on('connect_error', (err) => {
        assert.match(err.message, /Authentication required/i);
        badSocket.close();
        resolve();
      });
    });

    await new Promise<void>((resolve, reject) => {
      const goodSocket = ioClient(baseUrl, {
        auth: { token: customerToken },
        transports: ['websocket'],
        reconnection: false,
      });
      goodSocket.on('connect', () => {
        goodSocket.close();
        resolve();
      });
      goodSocket.on('connect_error', (err) => {
        goodSocket.close();
        reject(err);
      });
    });
  });

  it('dispatches Zone 2 & Zone 3 stores to their nearest driver and avoids double-assigning busy drivers', async () => {
    // Reset demo fleet & stores back to their 3 zone centers
    const resetRes = await fetch(`${baseUrl}/api/geo/relocate-demo-fleet`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat: 30.0444, lng: 31.2357 }),
    });
    assert.equal(resetRes.status, 200);

    // Zone 2 store (store-carto-mart) is closest to driver2
    const z2OrderRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({
        storeId: 'store-quick-tech',
        items: [{ productId: 'prod-27', quantity: 1 }],
        deliveryAddress: 'الزمالك',
        deliveryLat: 30.055,
        deliveryLng: 31.225,
      }),
    });
    assert.equal(z2OrderRes.status, 201);
    const z2Order = ((await z2OrderRes.json()) as { order: Order }).order;
    assert.equal(z2Order.driverId, 'user-driver-2');

    // Zone 3 store (store-green-bowl) is closest to driver3
    const z3OrderRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({
        storeId: 'store-green-bowl',
        items: [{ productId: 'prod-5', quantity: 1 }],
        deliveryAddress: 'جاردن سيتي',
        deliveryLat: 30.031,
        deliveryLng: 31.245,
      }),
    });
    assert.equal(z3OrderRes.status, 201);
    const z3Order = ((await z3OrderRes.json()) as { order: Order }).order;
    assert.equal(z3Order.driverId, 'user-driver-3');

    // Second concurrent order at Zone 2 while driver2 and driver3 are already assigned -> must pick free driver1
    const secondZ2Res = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({
        storeId: 'store-quick-tech',
        items: [{ productId: 'prod-27', quantity: 1 }],
        deliveryAddress: 'الزمالك',
        deliveryLat: 30.055,
        deliveryLng: 31.225,
      }),
    });
    assert.equal(secondZ2Res.status, 201);
    const secondZ2Order = ((await secondZ2Res.json()) as { order: Order }).order;
    assert.equal(secondZ2Order.driverId, 'user-driver-1');
  });

  it('supports Admin full CRUD (create, edit, FK-safe delete) for stores, products, and delivery drivers', async () => {
    // 1. Store CRUD
    const createStoreRes = await fetch(`${baseUrl}/api/admin/stores`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        nameAr: 'متجر تجريبي',
        nameEn: 'Test Store',
        category: 'general',
        lat: 30.05,
        lng: 31.24,
        addressAr: 'القاهرة',
        addressEn: 'Cairo',
      }),
    });
    assert.equal(createStoreRes.status, 201);
    const createdStore = ((await createStoreRes.json()) as { store: Store }).store;

    const editStoreRes = await fetch(`${baseUrl}/api/admin/stores/${createdStore.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ nameAr: 'متجر معدل', isOpen: false }),
    });
    assert.equal(editStoreRes.status, 200);
    const editedStore = ((await editStoreRes.json()) as { store: Store }).store;
    assert.equal(editedStore.nameAr, 'متجر معدل');
    assert.equal(editedStore.isOpen, false);

    // 2. Product CRUD inside created store
    const createProdRes = await fetch(`${baseUrl}/api/admin/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        storeId: createdStore.id,
        nameAr: 'صنف تجريبي',
        nameEn: 'Test Item',
        price: 120,
      }),
    });
    assert.equal(createProdRes.status, 201);
    const createdProd = ((await createProdRes.json()) as { product: Product }).product;

    const editProdRes = await fetch(`${baseUrl}/api/admin/products/${createdProd.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ price: 150, popular: true }),
    });
    assert.equal(editProdRes.status, 200);
    const editedProd = ((await editProdRes.json()) as { product: Product }).product;
    assert.equal(editedProd.price, 150);
    assert.equal(editedProd.popular, true);

    const listProdRes = await fetch(
      `${baseUrl}/api/admin/products?storeId=${createdStore.id}`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(listProdRes.status, 200);
    assert.equal(((await listProdRes.json()) as { products: Product[] }).products.length, 1);

    const delProdRes = await fetch(`${baseUrl}/api/admin/products/${createdProd.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(delProdRes.status, 200);

    // 3. Driver CRUD (including FK-safe deletion)
    const createDrvRes = await fetch(`${baseUrl}/api/admin/drivers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: 'سائق تجريبي',
        email: 'tempdriver@carto.app',
        password: 'password123',
        phone: '+201055555555',
        vehicleType: 'car',
        plateNumber: 'ت س ت 999',
        lat: 30.0501,
        lng: 31.2401,
      }),
    });
    assert.equal(createDrvRes.status, 201);
    const createdDrv = ((await createDrvRes.json()) as { driver: DriverProfile }).driver;

    const editDrvRes = await fetch(`${baseUrl}/api/admin/drivers/${createdDrv.userId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ name: 'سائق معدل', vehicleType: 'motorcycle' }),
    });
    assert.equal(editDrvRes.status, 200);
    const editedDrv = ((await editDrvRes.json()) as { driver: DriverProfile }).driver;
    assert.equal(editedDrv.name, 'سائق معدل');
    assert.equal(editedDrv.vehicleType, 'motorcycle');

    const delDrvRes = await fetch(`${baseUrl}/api/admin/drivers/${createdDrv.userId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(delDrvRes.status, 200);

    // Also verify FK-safe deletion of a store that had orders (store-carto-mart from previous test)
    const delStoreWithOrdersRes = await fetch(`${baseUrl}/api/admin/stores/store-carto-mart`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(delStoreWithOrdersRes.status, 200);

    const delCreatedStoreRes = await fetch(`${baseUrl}/api/admin/stores/${createdStore.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(delCreatedStoreRes.status, 200);
  });

  it('persists customer last location and prioritizes live direct driver GPS over stale stored coordinates', async () => {
    // 1. Save customer's last GPS location & verify /api/auth/me returns it
    const saveLocRes = await fetch(`${baseUrl}/api/auth/me/location`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({
        lat: 30.1122,
        lng: 31.3344,
        address: 'مصر الجديدة - الكوربة',
      }),
    });
    assert.equal(saveLocRes.status, 200);

    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${customerToken}` },
    });
    assert.equal(meRes.status, 200);
    const meUser = ((await meRes.json()) as { user: UserProfile }).user;
    assert.equal(meUser.lastLat, 30.1122);
    assert.equal(meUser.lastLng, 31.3344);
    assert.equal(meUser.lastAddress, 'مصر الجديدة - الكوربة');

    // 2. Reset demo fleet to stored coordinates around Cairo
    await fetch(`${baseUrl}/api/geo/relocate-demo-fleet`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat: 30.0444, lng: 31.2357 }),
    });

    // Mark active orders from prior tests delivered/cancelled so all drivers are free
    appCtx.db.exec("UPDATE orders SET status = 'delivered' WHERE status != 'delivered'");
    appCtx.db.exec('UPDATE drivers SET is_available = 1, is_online = 1');

    // 3. Driver 2 streams real LIVE GPS from a different neighborhood (even farther from Zone 1 store than stored Driver 1)
    const liveGpsRes = await fetch(`${baseUrl}/api/drivers/me/location`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${driver2Token}`,
      },
      body: JSON.stringify({
        lat: 30.08,
        lng: 31.29,
        speedKmh: 22,
        source: 'live',
      }),
    });
    assert.equal(liveGpsRes.status, 200);
    const liveDriver = ((await liveGpsRes.json()) as { driver: DriverProfile }).driver;
    assert.equal(liveDriver.gpsSource, 'live');

    // Relocating demo fleet must NOT overwrite Driver 2's live GPS
    await fetch(`${baseUrl}/api/geo/relocate-demo-fleet`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat: 30.0444, lng: 31.2357 }),
    });
    const drv2Check = await fetch(`${baseUrl}/api/drivers/me/profile`, {
      headers: { Authorization: `Bearer ${driver2Token}` },
    });
    const drv2After = ((await drv2Check.json()) as { driver: DriverProfile }).driver;
    assert.equal(drv2After.lat, 30.08);

    // 4. Nearest-driver lookup for Nile Grill must prioritize live-GPS Driver 2 over stale stored Driver 1
    const candRes = await fetch(
      `${baseUrl}/api/geo/nearest-drivers?storeLat=30.0496&storeLng=31.2398&customerLat=30.0444&customerLng=31.2357`
    );
    assert.equal(candRes.status, 200);
    const candidates = (
      (await candRes.json()) as { candidates: DriverMatchCandidate[] }
    ).candidates;
    assert.equal(candidates[0].driverId, 'user-driver-2');
    assert.equal(candidates[0].gpsSource, 'live');
  });

  it('delivers all driver status transitions to connected customer via Socket.IO in real time', async () => {
    // Reset active orders and make all drivers online & available in Zone 1
    appCtx.db.exec("UPDATE orders SET status = 'delivered' WHERE status != 'delivered'");
    appCtx.db.exec('UPDATE drivers SET is_available = 1, is_online = 1');

    const receivedStatuses: string[] = [];
    let targetOrderId = '';

    const customerSocket = ioClient(baseUrl, {
      auth: { token: customerToken },
      transports: ['polling', 'websocket'],
      reconnection: false,
    });

    await new Promise<void>((resolve, reject) => {
      customerSocket.on('connect', () => {
        customerSocket.emit('join:customer', 'user-customer-1');
        resolve();
      });
      customerSocket.on('connect_error', reject);
    });

    const allDeliveredPromise = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error(`Timed out waiting for statuses, got: ${receivedStatuses.join(',')}`)),
        5000
      );
      customerSocket.on('order:updated', (updated: Order) => {
        if (!targetOrderId || updated.id === targetOrderId) {
          receivedStatuses.push(updated.status);
          if (updated.status === 'delivered') {
            clearTimeout(timeout);
            resolve();
          }
        }
      });
    });

    try {
      // Customer creates order -> assigned to a free driver
      const orderRes = await fetch(`${baseUrl}/api/orders`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerToken}`,
        },
        body: JSON.stringify({
          storeId: 'store-nile-grill',
          items: [{ productId: 'prod-1', quantity: 1 }],
          deliveryAddress: 'وسط البلد، القاهرة',
          deliveryLat: 30.0444,
          deliveryLng: 31.2357,
        }),
      });
      assert.equal(orderRes.status, 201);
      const order = ((await orderRes.json()) as { order: Order }).order;
      targetOrderId = order.id;
      assert.ok(order.driverId);

      // Identify which demo driver token corresponds to order.driverId
      const tokenByDriverId: Record<string, string> = {
        'user-driver-1': driver1Token,
        'user-driver-2': driver2Token,
        'user-driver-3': driver3Token,
      };
      const assignedToken = tokenByDriverId[order.driverId!];
      assert.ok(assignedToken);

      // Driver accepts order
      const acceptRes = await fetch(`${baseUrl}/api/orders/${order.id}/respond`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${assignedToken}`,
        },
        body: JSON.stringify({ accept: true }),
      });
      assert.equal(acceptRes.status, 200);

      // Driver advances through all remaining stages
      for (const nextStatus of ['preparing', 'picked_up', 'on_the_way', 'delivered'] as const) {
        const patchRes = await fetch(`${baseUrl}/api/orders/${order.id}/status`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${assignedToken}`,
          },
          body: JSON.stringify({ status: nextStatus }),
        });
        assert.equal(patchRes.status, 200);
      }

      await allDeliveredPromise;
      for (const st of ['accepted', 'preparing', 'picked_up', 'on_the_way', 'delivered']) {
        assert.ok(
          receivedStatuses.includes(st),
          `Expected customer socket to receive status "${st}", received: ${receivedStatuses.join(', ')}`
        );
      }
    } finally {
      customerSocket.close();
    }
  });

  it('supports Phase 2-4 expansion: Zones/Surge, Wallet/Loyalty/Tipping/Refunds, Notifications, Driver Payouts, Merchant Portal & Analytics', async () => {
    appCtx.db.exec("UPDATE orders SET status = 'delivered' WHERE status != 'delivered'");
    appCtx.db.exec('UPDATE drivers SET is_available = 1, is_online = 1');

    // 1. Zones detect & Admin Surge update
    const detectRes = await fetch(`${baseUrl}/api/zones/detect?lat=30.056&lng=31.225`);
    assert.equal(detectRes.status, 200);
    const detected = (await detectRes.json()) as { zone: { id: string; surgeMultiplier: number } | null };
    assert.equal(detected.zone?.id, 'zone-zamalek');

    const newZoneRes = await fetch(`${baseUrl}/api/admin/zones`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        nameAr: 'مدينة نصر',
        nameEn: 'Nasr City',
        centerLat: 30.06,
        centerLng: 31.33,
        radiusKm: 4,
        surgeMultiplier: 1.2,
      }),
    });
    assert.equal(newZoneRes.status, 201);
    const createdZoneId = ((await newZoneRes.json()) as { zone: { id: string } }).zone.id;

    // 2. Wallet Top-Up + Wallet Order with Tip & Scheduled Time + Cancellation Refund
    const topupRes = await fetch(`${baseUrl}/api/wallet/topup`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({ amount: 500 }),
    });
    assert.equal(topupRes.status, 200);
    const walletBefore = ((await topupRes.json()) as { wallet: { balance: number; loyaltyPoints: number } }).wallet;
    assert.ok(walletBefore.balance >= 500);

    const cancelOrderRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({
        storeId: 'store-quick-tech',
        items: [{ productId: 'prod-27', quantity: 1 }],
        deliveryAddress: 'الزمالك',
        deliveryLat: 30.055,
        deliveryLng: 31.225,
        paymentMethod: 'wallet',
        tipAmount: 15,
        scheduledFor: '2026-12-20T14:30:00',
      }),
    });
    assert.equal(cancelOrderRes.status, 201);
    const walletOrder = ((await cancelOrderRes.json()) as { order: Order }).order;
    assert.equal(walletOrder.paymentMethod, 'wallet');
    assert.equal(walletOrder.tipAmount, 15);
    assert.equal(walletOrder.zoneId, 'zone-zamalek');

    const cancelRes = await fetch(`${baseUrl}/api/orders/${walletOrder.id}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({ status: 'cancelled' }),
    });
    assert.equal(cancelRes.status, 200);

    // Balance should be fully restored after refund
    const walletAfterRefund = (await (
      await fetch(`${baseUrl}/api/wallet`, {
        headers: { Authorization: `Bearer ${customerToken}` },
      })
    ).json()) as { wallet: { balance: number; loyaltyPoints: number } };
    assert.equal(walletAfterRefund.wallet.balance, walletBefore.balance);

    // Redeem 100 loyalty points (+25 EGP)
    const redeemRes = await fetch(`${baseUrl}/api/wallet/redeem`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({ points: 100 }),
    });
    assert.equal(redeemRes.status, 200);
    const redeemed = (await redeemRes.json()) as { creditedEgp: number };
    assert.equal(redeemed.creditedEgp, 25);

    // 3. Merchant Partner Login + Workspace + Preparing Transition
    const merchLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'merchant@carto.app', password: 'carto123' }),
    });
    assert.equal(merchLoginRes.status, 200);
    const merchToken = ((await merchLoginRes.json()) as { token: string }).token;

    const merchWsRes = await fetch(`${baseUrl}/api/merchant/workspace`, {
      headers: { Authorization: `Bearer ${merchToken}` },
    });
    assert.equal(merchWsRes.status, 200);
    const merchWs = (await merchWsRes.json()) as { store: { id: string; isOpen: boolean } };
    assert.equal(merchWs.store.id, 'store-nile-grill');

    // Create an order at Nile Grill and have Merchant mark it preparing
    const nileOrderRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({
        storeId: 'store-nile-grill',
        items: [{ productId: 'prod-1', quantity: 1 }],
        deliveryAddress: 'وسط البلد',
        deliveryLat: 30.0444,
        deliveryLng: 31.2357,
      }),
    });
    assert.equal(nileOrderRes.status, 201);
    const nileOrderId = ((await nileOrderRes.json()) as { order: Order }).order.id;

    const prepRes = await fetch(`${baseUrl}/api/orders/${nileOrderId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${merchToken}`,
      },
      body: JSON.stringify({ status: 'preparing' }),
    });
    assert.equal(prepRes.status, 200);
    assert.equal(((await prepRes.json()) as { order: Order }).order.status, 'preparing');

    // 4. Driver Payout Request + Admin Mark Paid
    const payoutReqRes = await fetch(`${baseUrl}/api/drivers/me/payout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${driver1Token}`,
      },
      body: JSON.stringify({ amount: 100, method: 'instapay', note: 'karim@instapay' }),
    });
    assert.equal(payoutReqRes.status, 201);
    const payoutId = ((await payoutReqRes.json()) as { payout: { id: string } }).payout.id;

    const settleRes = await fetch(`${baseUrl}/api/admin/payouts/${payoutId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ status: 'paid' }),
    });
    assert.equal(settleRes.status, 200);
    assert.equal(((await settleRes.json()) as { payout: { status: string } }).payout.status, 'paid');

    // 5. Notifications & Executive Analytics + Cleanup created zone
    const notifRes = await fetch(`${baseUrl}/api/notifications`, {
      headers: { Authorization: `Bearer ${customerToken}` },
    });
    assert.equal(notifRes.status, 200);
    const notifs = (await notifRes.json()) as { notifications: Array<{ id: string }>; unreadCount: number };
    assert.ok(notifs.notifications.length > 0);

    const analyticsRes = await fetch(`${baseUrl}/api/admin/analytics`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(analyticsRes.status, 200);
    const analyticsJson = (await analyticsRes.json()) as {
      analytics: { totalWalletCirculation: number; revenueByStore: unknown[] };
    };
    assert.ok(analyticsJson.analytics.totalWalletCirculation > 0);

    const delZoneRes = await fetch(`${baseUrl}/api/admin/zones/${createdZoneId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(delZoneRes.status, 200);
  });
});

describe('Carto Production Readiness & Multi-API AI Pool', () => {
  let appCtx: ReturnType<typeof createApp>;
  let baseUrl: string;
  let adminToken = '';

  before(async () => {
    appCtx = createApp({ dbPath: ':memory:', seedDemo: false });
    await new Promise<void>((resolve) => {
      appCtx.httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = appCtx.httpServer.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: config.adminEmail,
        password: config.adminPassword,
      }),
    });
    assert.equal(loginRes.status, 200);
    adminToken = ((await loginRes.json()) as { token: string }).token;
  });

  after(async () => {
    await appCtx.close();
  });

  it('boots cleanly without demo stores/customers/drivers and enforces real top-up verification', async () => {
    const storesRes = await fetch(`${baseUrl}/api/stores`);
    assert.equal(storesRes.status, 200);
    const storesJson = (await storesRes.json()) as { stores: Store[] };
    assert.equal(storesJson.stores.length, 0);

    // Demo login must fail cleanly
    const demoFail = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'customer@carto.app', password: 'carto123' }),
    });
    assert.equal(demoFail.status, 401);

    // Register real customer (starts with 0 balance)
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Real Buyer',
        email: 'buyer@example.com',
        password: 'Password123',
        phone: '+201099887766',
        role: 'customer',
        lang: 'ar',
      }),
    });
    assert.equal(regRes.status, 201);
    const customerToken = ((await regRes.json()) as { token: string }).token;

    // Self-minting POST /api/wallet/topup must be blocked (403) in production mode
    const fakeTopupRes = await fetch(`${baseUrl}/api/wallet/topup`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({ amount: 500 }),
    });
    assert.equal(fakeTopupRes.status, 403);

    // Admin sets payment receiving details
    const cfgSaveRes = await fetch(`${baseUrl}/api/admin/payment-config`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        instapayHandle: 'carto.pay@instapay',
        vodafoneCashNumber: '01012345678',
        bankAccountInfo: 'NBE EG00123456',
        minTopUpEgp: 25,
      }),
    });
    assert.equal(cfgSaveRes.status, 200);

    const cfgReadRes = await fetch(`${baseUrl}/api/wallet/payment-config`, {
      headers: { Authorization: `Bearer ${customerToken}` },
    });
    assert.equal(cfgReadRes.status, 200);
    const cfgJson = (await cfgReadRes.json()) as { config: PaymentReceivingConfig };
    assert.equal(cfgJson.config.instapayHandle, 'carto.pay@instapay');

    // Customer submits real transfer verification request
    const reqTopupRes = await fetch(`${baseUrl}/api/wallet/topup-request`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({
        amount: 350,
        method: 'instapay',
        referenceCode: 'REF-REAL-9911',
        senderInfo: 'buyer@instapay',
      }),
    });
    assert.equal(reqTopupRes.status, 201);
    const createdReq = ((await reqTopupRes.json()) as { request: WalletTopUpRequest }).request;
    assert.equal(createdReq.status, 'pending');

    // Duplicate reference code must be rejected
    const dupReqRes = await fetch(`${baseUrl}/api/wallet/topup-request`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({
        amount: 350,
        method: 'instapay',
        referenceCode: 'REF-REAL-9911',
        senderInfo: 'buyer@instapay',
      }),
    });
    assert.ok(dupReqRes.status === 400 || dupReqRes.status === 409);

    // Admin approves request -> credits wallet atomically
    const approveRes = await fetch(`${baseUrl}/api/admin/topups/${createdReq.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ status: 'approved' }),
    });
    assert.equal(approveRes.status, 200);

    const walletAfterRes = await fetch(`${baseUrl}/api/wallet`, {
      headers: { Authorization: `Bearer ${customerToken}` },
    });
    assert.equal(walletAfterRes.status, 200);
    const walletJson = (await walletAfterRes.json()) as { wallet: WalletSummary };
    assert.equal(walletJson.wallet.balance, 350);
  });

  it('enforces store open & item availability rules, cancellation locks, multi-API AI pool, and merchant provisioning', async () => {
    // 1. Register customer & driver
    const custReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Order Guard Customer',
        email: 'guard@example.com',
        password: 'Password123',
        phone: '+201055551111',
        role: 'customer',
      }),
    });
    const custToken = ((await custReg.json()) as { token: string }).token;

    const drvReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Real Driver',
        email: 'realdriver@example.com',
        password: 'Password123',
        phone: '+201055552222',
        role: 'driver',
        vehicleType: 'motorcycle',
        plateNumber: 'CAI-777',
      }),
    });
    assert.equal(drvReg.status, 201);
    const drvToken = ((await drvReg.json()) as { token: string }).token;
    await fetch(`${baseUrl}/api/drivers/me/gps`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${drvToken}`,
      },
      body: JSON.stringify({ lat: 30.045, lng: 31.236, isOnline: true, source: 'live' }),
    });

    // 2. Admin creates closed store + available & unavailable items
    const storeCreateRes = await fetch(`${baseUrl}/api/admin/stores`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        nameAr: 'مطعم الإنتاج',
        nameEn: 'Prod Kitchen',
        descriptionAr: 'مأكولات طازجة',
        descriptionEn: 'Fresh meals',
        category: 'restaurant',
        lat: 30.0448,
        lng: 31.2358,
        addressAr: 'القاهرة',
        addressEn: 'Cairo',
        isOpen: false,
      }),
    });
    assert.equal(storeCreateRes.status, 201);
    const createdStore = ((await storeCreateRes.json()) as { store: Store }).store;

    const availProdRes = await fetch(`${baseUrl}/api/admin/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        storeId: createdStore.id,
        nameAr: 'وجبة شاورما متاحة',
        nameEn: 'Available Shawarma Meal',
        descriptionAr: 'وجبة طازجة متاحة',
        descriptionEn: 'Fresh meal',
        price: 120,
        isAvailable: true,
      }),
    });
    const availProd = ((await availProdRes.json()) as { product: Product }).product;

    const unavailProdRes = await fetch(`${baseUrl}/api/admin/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        storeId: createdStore.id,
        nameAr: 'صنف غير متاح',
        nameEn: 'Out Of Stock Burger',
        descriptionAr: 'نفد',
        descriptionEn: 'Sold out',
        price: 90,
        isAvailable: false,
      }),
    });
    const unavailProd = ((await unavailProdRes.json()) as { product: Product }).product;

    // Ordering from closed store must fail (400)
    const closedOrderRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${custToken}`,
      },
      body: JSON.stringify({
        storeId: createdStore.id,
        items: [{ productId: availProd.id, quantity: 1 }],
        deliveryAddress: 'Cairo',
        deliveryLat: 30.0444,
        deliveryLng: 31.2357,
      }),
    });
    assert.equal(closedOrderRes.status, 400);

    // Re-open store -> ordering unavailable item must still fail (400)
    const reopenRes = await fetch(`${baseUrl}/api/admin/stores/${createdStore.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ isOpen: true }),
    });
    assert.equal(reopenRes.status, 200);

    const unavailOrderRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${custToken}`,
      },
      body: JSON.stringify({
        storeId: createdStore.id,
        items: [{ productId: unavailProd.id, quantity: 1 }],
        deliveryAddress: 'Cairo',
        deliveryLat: 30.0444,
        deliveryLng: 31.2357,
      }),
    });
    assert.equal(unavailOrderRes.status, 400);

    // Ordering available item succeeds & assigns real driver
    const okOrderRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${custToken}`,
      },
      body: JSON.stringify({
        storeId: createdStore.id,
        items: [{ productId: availProd.id, quantity: 1 }],
        deliveryAddress: 'Cairo',
        deliveryLat: 30.0444,
        deliveryLng: 31.2357,
      }),
    });
    assert.equal(okOrderRes.status, 201);
    const createdOrder = ((await okOrderRes.json()) as { order: Order }).order;

    // Driver moves order through picked_up -> customer cannot cancel once picked up
    for (const st of ['accepted', 'picked_up'] as const) {
      await fetch(`${baseUrl}/api/orders/${createdOrder.id}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${drvToken}`,
        },
        body: JSON.stringify({ status: st }),
      });
    }
    const cancelAfterPickupRes = await fetch(`${baseUrl}/api/orders/${createdOrder.id}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${custToken}`,
      },
      body: JSON.stringify({ status: 'cancelled' }),
    });
    assert.equal(cancelAfterPickupRes.status, 400);

    // 3. Multi-API AI Key Pool (Gemini + Groq) CRUD, masked keys & grounded AI suggestions
    const addGeminiRes = await fetch(`${baseUrl}/api/admin/ai-keys`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        label: 'Gemini Key #1',
        provider: 'gemini',
        apiKey: 'AIzaSyFakeKeyForPoolVerification1234',
        priority: 1,
      }),
    });
    assert.equal(addGeminiRes.status, 201);

    const addGroqRes = await fetch(`${baseUrl}/api/admin/ai-keys`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        label: 'Groq Key #1',
        provider: 'groq',
        apiKey: 'gsk_FakeGroqKeyForPoolVerification9876',
        priority: 2,
      }),
    });
    assert.equal(addGroqRes.status, 201);

    const listKeysRes = await fetch(`${baseUrl}/api/admin/ai-keys`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(listKeysRes.status, 200);
    const keysJson = (await listKeysRes.json()) as { keys: AIApiKeyRecord[] };
    assert.equal(keysJson.keys.length, 2);
    assert.ok(!keysJson.keys.some((k) => k.maskedKey.includes('FakeKeyForPoolVerification')));

    // Disable invalid test keys and verify AI robot assistant returns strictly available items
    for (const k of keysJson.keys) {
      await fetch(`${baseUrl}/api/admin/ai-keys/${k.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ isActive: false }),
      });
    }

    const aiChatRes = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${custToken}`,
      },
      body: JSON.stringify({
        message: 'عاوز وجبة شاورما متاحة',
        lat: 30.0444,
        lng: 31.2357,
        lang: 'ar',
      }),
    });
    assert.equal(aiChatRes.status, 200);
    const aiChatJson = (await aiChatRes.json()) as AIChatResponse;
    assert.ok(aiChatJson.suggestedProducts.every((r) => r.product.id !== unavailProd.id));
    assert.ok(aiChatJson.suggestedProducts.some((r) => r.product.id === availProd.id));

    // Clean up AI keys
    for (const k of keysJson.keys) {
      await fetch(`${baseUrl}/api/admin/ai-keys/${k.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
    }

    // 4. Provision real merchant & change admin password
    const merchCreateRes = await fetch(`${baseUrl}/api/admin/merchants`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: 'Prod Store Manager',
        email: 'manager@prodkitchen.com',
        password: 'StrongPass123',
        phone: '+201077778888',
        storeId: createdStore.id,
      }),
    });
    assert.equal(merchCreateRes.status, 201);

    const merchLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'manager@prodkitchen.com',
        password: 'StrongPass123',
      }),
    });
    assert.equal(merchLoginRes.status, 200);

    const pwRes = await fetch(`${baseUrl}/api/auth/me/password`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        currentPassword: config.adminPassword,
        newPassword: 'NewAdminPass!2026',
      }),
    });
    assert.equal(pwRes.status, 200);

    const adminNewLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: config.adminEmail,
        password: 'NewAdminPass!2026',
      }),
    });
    assert.equal(adminNewLoginRes.status, 200);
  });

  it('supports direct InstaPay checkout, ipn.eg config, auto-confirm webhook & wallet top-up receipt matching', async () => {
    // 1. Login admin (password updated in prior test) & configure InstaPay receiving details
    const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: config.adminEmail,
        password: 'NewAdminPass!2026',
      }),
    });
    assert.equal(adminLogin.status, 200);
    const freshAdminToken = ((await adminLogin.json()) as { token: string }).token;

    const saveCfgRes = await fetch(`${baseUrl}/api/admin/payment-config`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${freshAdminToken}`,
      },
      body: JSON.stringify({
        instapayHandle: 'carto.eg@instapay',
        instapayLink: 'https://ipn.eg/S/carto/instapay',
        instapayReceiverName: 'Carto Egypt Co',
      }),
    });
    assert.equal(saveCfgRes.status, 200);

    const ipnInfoRes = await fetch(`${baseUrl}/api/admin/instapay-webhook-info`, {
      headers: { Authorization: `Bearer ${freshAdminToken}` },
    });
    assert.equal(ipnInfoRes.status, 200);
    const ipnInfo = (await ipnInfoRes.json()) as { secret: string; webhookUrl: string };
    assert.ok(ipnInfo.secret.startsWith('ipn_'));

    // 2. Customer reads config and places an InstaPay order
    const custLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'guard@example.com', password: 'Password123' }),
    });
    const custToken = ((await custLogin.json()) as { token: string }).token;

    const cfgPublic = (await (
      await fetch(`${baseUrl}/api/wallet/payment-config`)
    ).json()) as { config: PaymentReceivingConfig };
    assert.equal(cfgPublic.config.instapayHandle, 'carto.eg@instapay');
    assert.equal(cfgPublic.config.instapayLink, 'https://ipn.eg/S/carto/instapay');
    assert.equal(cfgPublic.config.instapayReceiverName, 'Carto Egypt Co');
    assert.equal(cfgPublic.config.instapayWebhookConfigured, true);

    const storesList = (await (await fetch(`${baseUrl}/api/stores`)).json()) as {
      stores: Store[];
    };
    const storeId = storesList.stores[0].id;
    const storeDetail = (await (await fetch(`${baseUrl}/api/stores/${storeId}`)).json()) as {
      products: Product[];
    };
    const availProd = storeDetail.products.find((p) => p.isAvailable)!;

    const ipnOrderRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${custToken}`,
      },
      body: JSON.stringify({
        storeId,
        items: [{ productId: availProd.id, quantity: 1 }],
        deliveryAddress: 'Cairo',
        deliveryLat: 30.0444,
        deliveryLng: 31.2357,
        paymentMethod: 'instapay',
      }),
    });
    assert.equal(ipnOrderRes.status, 201);
    const ipnOrder = ((await ipnOrderRes.json()) as { order: Order }).order;
    assert.equal(ipnOrder.paymentMethod, 'instapay');
    assert.equal(ipnOrder.paymentStatus, 'unpaid');

    // Customer submits InstaPay transfer reference -> pending_verification
    const confirmRefRes = await fetch(`${baseUrl}/api/orders/${ipnOrder.id}/instapay-confirm`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${custToken}`,
      },
      body: JSON.stringify({
        referenceCode: 'IPN-ORD-5544',
        senderInfo: 'guard@instapay',
      }),
    });
    assert.equal(confirmRefRes.status, 200);
    const confirmedRefOrder = ((await confirmRefRes.json()) as { order: Order }).order;
    assert.equal(confirmedRefOrder.paymentStatus, 'pending_verification');

    // Webhook rejects bad secret
    const badHook = await fetch(`${baseUrl}/api/webhooks/instapay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-instapay-secret': 'wrong-secret',
      },
      body: JSON.stringify({ amount: ipnOrder.total, referenceCode: 'IPN-ORD-5544' }),
    });
    assert.equal(badHook.status, 401);

    // Webhook with valid secret auto-verifies pending InstaPay order to 'paid'
    const goodOrderHook = await fetch(`${baseUrl}/api/webhooks/instapay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-instapay-secret': ipnInfo.secret,
      },
      body: JSON.stringify({
        amount: ipnOrder.total,
        referenceCode: 'IPN-ORD-5544',
        senderInfo: 'guard@instapay',
      }),
    });
    assert.equal(goodOrderHook.status, 200);
    const orderHookJson = (await goodOrderHook.json()) as {
      ok: boolean;
      result: InstaPayWebhookResult;
    };
    assert.equal(orderHookJson.result.matched, true);
    assert.equal(orderHookJson.result.matchedType, 'order');
    assert.equal(orderHookJson.result.targetId, ipnOrder.id);

    const paidOrderCheck = (await (
      await fetch(`${baseUrl}/api/orders/${ipnOrder.id}`, {
        headers: { Authorization: `Bearer ${custToken}` },
      })
    ).json()) as { order: Order };
    assert.equal(paidOrderCheck.order.paymentStatus, 'paid');

    // 3. Receipt received BEFORE customer submits top-up -> auto-approves wallet immediately
    const preReceiptHook = await fetch(`${baseUrl}/api/webhooks/instapay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-instapay-secret': ipnInfo.secret,
      },
      body: JSON.stringify({
        rawText: 'InstaPay received 200 EGP Ref IPN-TOP-7788 from guard@instapay',
      }),
    });
    assert.equal(preReceiptHook.status, 200);
    const preReceiptJson = (await preReceiptHook.json()) as {
      result: InstaPayWebhookResult;
    };
    assert.equal(preReceiptJson.result.matched, false);
    assert.equal(preReceiptJson.result.referenceCode, 'IPN-TOP-7788');

    const autoTopupRes = await fetch(`${baseUrl}/api/wallet/topup-request`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${custToken}`,
      },
      body: JSON.stringify({
        amount: 200,
        method: 'instapay',
        referenceCode: 'IPN-TOP-7788',
        senderInfo: 'guard@instapay',
      }),
    });
    assert.equal(autoTopupRes.status, 201);
    const autoTopup = ((await autoTopupRes.json()) as { request: WalletTopUpRequest }).request;
    assert.equal(autoTopup.status, 'approved');

    // 4. Cancelling a paid InstaPay order refunds order.total into Carto Wallet
    const cancelPaidRes = await fetch(`${baseUrl}/api/orders/${ipnOrder.id}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${freshAdminToken}`,
      },
      body: JSON.stringify({ status: 'cancelled' }),
    });
    assert.equal(cancelPaidRes.status, 200);
    const cancelledPaid = ((await cancelPaidRes.json()) as { order: Order }).order;
    assert.equal(cancelledPaid.paymentStatus, 'refunded');

    const walletAfterRefund = (await (
      await fetch(`${baseUrl}/api/wallet`, {
        headers: { Authorization: `Bearer ${custToken}` },
      })
    ).json()) as { wallet: WalletSummary };
    assert.equal(walletAfterRefund.wallet.balance, 200 + ipnOrder.total);
  });

  it('lists available AI models for customers, updates models dynamically, and honors preferredKeyId=local', async () => {
    const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: config.adminEmail,
        password: 'NewAdminPass!2026',
      }),
    });
    const freshAdminToken = ((await adminLogin.json()) as { token: string }).token;

    const custLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'guard@example.com', password: 'Password123' }),
    });
    const custToken = ((await custLogin.json()) as { token: string }).token;

    // Add an active Groq key
    const addRes = await fetch(`${baseUrl}/api/admin/ai-keys`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${freshAdminToken}`,
      },
      body: JSON.stringify({
        label: 'Groq Fast',
        provider: 'groq',
        apiKey: 'gsk_FakeModelSelectorKey123456',
        model: 'llama-3.1-8b-instant',
      }),
    });
    assert.equal(addRes.status, 201);
    const createdKey = ((await addRes.json()) as { key: AIApiKeyRecord }).key;

    // Customer lists available models -> includes auto, active key, and local (without raw apiKey)
    const modelsRes = await fetch(`${baseUrl}/api/ai/models`);
    assert.equal(modelsRes.status, 200);
    const modelsJson = (await modelsRes.json()) as {
      models: AvailableAIModelOption[];
    };
    assert.ok(modelsJson.models.some((m) => m.id === 'auto'));
    assert.ok(modelsJson.models.some((m) => m.id === 'local'));
    const groqOpt = modelsJson.models.find((m) => m.id === createdKey.id);
    assert.ok(groqOpt);
    assert.equal(groqOpt.model, 'llama-3.1-8b-instant');

    // Admin switches model on the key -> reflected immediately in /api/ai/models
    const patchRes = await fetch(`${baseUrl}/api/admin/ai-keys/${createdKey.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${freshAdminToken}`,
      },
      body: JSON.stringify({ model: 'llama-3.3-70b-versatile' }),
    });
    assert.equal(patchRes.status, 200);

    const updatedModels = (await (await fetch(`${baseUrl}/api/ai/models`)).json()) as {
      models: AvailableAIModelOption[];
    };
    assert.equal(
      updatedModels.models.find((m) => m.id === createdKey.id)?.model,
      'llama-3.3-70b-versatile'
    );

    // Non-admin blocked from discover-models
    const nonAdminDisc = await fetch(`${baseUrl}/api/admin/ai-keys/discover-models`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${custToken}`,
      },
      body: JSON.stringify({ provider: 'groq', apiKey: 'gsk_test' }),
    });
    assert.equal(nonAdminDisc.status, 403);

    // Explicit local preference skips external pool
    const localChatRes = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${custToken}`,
      },
      body: JSON.stringify({
        message: 'عاوز وجبة شاورما',
        preferredKeyId: 'local',
        lang: 'ar',
      }),
    });
    assert.equal(localChatRes.status, 200);
    const localChat = (await localChatRes.json()) as AIChatResponse;
    assert.equal(localChat.provider, 'local');

    await fetch(`${baseUrl}/api/admin/ai-keys/${createdKey.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${freshAdminToken}` },
    });
  });

  it('exports and restores full database backups cleanly and reports persistence status', async () => {
    const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: config.adminEmail,
        password: 'NewAdminPass!2026',
      }),
    });
    const freshAdminToken = ((await adminLogin.json()) as { token: string }).token;

    const healthJson = (await (await fetch(`${baseUrl}/api/health`)).json()) as {
      persistence?: { mode: string };
    };
    assert.ok(healthJson.persistence?.mode);

    const backupRes = await fetch(`${baseUrl}/api/admin/backup`, {
      headers: { Authorization: `Bearer ${freshAdminToken}` },
    });
    assert.equal(backupRes.status, 200);
    const backup = (await backupRes.json()) as {
      version: number;
      tables: Record<string, Array<Record<string, unknown>>>;
    };
    assert.equal(backup.version, 1);
    assert.ok(Array.isArray(backup.tables.stores));
    const originalStoreCount = backup.tables.stores.length;
    assert.ok(originalStoreCount > 0);

    // Create an extra temporary store, then restore the prior snapshot -> extra store must disappear
    const extraStoreRes = await fetch(`${baseUrl}/api/admin/stores`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${freshAdminToken}`,
      },
      body: JSON.stringify({
        nameAr: 'متجر مؤقت قبل الاستعادة',
        nameEn: 'Temp Before Restore',
        category: 'general',
        lat: 30.05,
        lng: 31.24,
        addressAr: 'القاهرة',
        addressEn: 'Cairo',
      }),
    });
    assert.equal(extraStoreRes.status, 201);

    const restoreRes = await fetch(`${baseUrl}/api/admin/restore`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${freshAdminToken}`,
      },
      body: JSON.stringify(backup),
    });
    assert.equal(restoreRes.status, 200);
    const restoreJson = (await restoreRes.json()) as { ok: boolean; restoredRows: number };
    assert.equal(restoreJson.ok, true);
    assert.ok(restoreJson.restoredRows > 0);

    const storesAfterRestore = (await (await fetch(`${baseUrl}/api/stores`)).json()) as {
      stores: Store[];
    };
    assert.equal(storesAfterRestore.stores.length, originalStoreCount);
  });

  it('parses OSRM driving road routes with GeoJSON geometry and caches/falls back gracefully', async () => {
    let fetchCalls = 0;
    const mockFetch: typeof fetch = async () => {
      fetchCalls++;
      return new Response(
        JSON.stringify({
          code: 'Ok',
          routes: [
            {
              distance: 5400,
              duration: 780,
              geometry: {
                coordinates: [
                  [31.2357, 30.0444],
                  [31.245, 30.052],
                  [31.258, 30.061],
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const routing = new RoutingService({ enableExternal: true, fetchFn: mockFetch });
    const route = await routing.getDrivingRoute(
      { lat: 30.0444, lng: 31.2357 },
      { lat: 30.061, lng: 31.258 }
    );
    assert.equal(route.source, 'osrm');
    assert.equal(route.distanceKm, 5.4);
    assert.equal(route.durationMinutes, 13);
    assert.equal(route.geometry?.length, 3);
    assert.deepEqual(route.geometry?.[0], [30.0444, 31.2357]);

    // Second call hits cache (no extra network call)
    const cached = await routing.getDrivingRoute(
      { lat: 30.0444, lng: 31.2357 },
      { lat: 30.061, lng: 31.258 }
    );
    assert.equal(cached.distanceKm, 5.4);
    assert.equal(fetchCalls, 1);

    // Offline fallback uses road multiplier > straight-line haversine
    const offlineRouting = new RoutingService({
      enableExternal: true,
      fetchFn: async () => {
        throw new Error('offline');
      },
    });
    const fallbackRoute = await offlineRouting.getDrivingRoute(
      { lat: 30.0444, lng: 31.2357 },
      { lat: 30.061, lng: 31.258 },
      1.35
    );
    assert.equal(fallbackRoute.source, 'fallback_road');
    assert.ok(fallbackRoute.distanceKm > fallbackRoute.straightLineKm);

    // Google Routes API v2 traffic-aware fastest alternative selection & encoded polyline decoding
    const googleMockFetch: typeof fetch = async (url) => {
      assert.ok(String(url).includes('routes.googleapis.com/directions/v2:computeRoutes'));
      return new Response(
        JSON.stringify({
          routes: [
            {
              distanceMeters: 7000,
              duration: '1400s',
              description: 'Congested City Street',
              polyline: { encodedPolyline: '_p~iF~ps|U_ulLnnqC_mqNvxq`@' },
            },
            {
              distanceMeters: 7400,
              duration: '600s',
              description: 'Ring Road Express',
              polyline: { encodedPolyline: '_p~iF~ps|U_ulLnnqC_mqNvxq`@' },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const googleRouting = new RoutingService({
      enableExternal: true,
      fetchFn: googleMockFetch,
      getGoogleApiKey: () => 'AIzaTestFakeKey12345',
    });
    const gRoute = await googleRouting.getDrivingRoute(
      { lat: 30.0444, lng: 31.2357 },
      { lat: 30.095, lng: 31.295 }
    );
    assert.equal(gRoute.source, 'google_routes');
    assert.equal(gRoute.distanceKm, 7.4);
    assert.equal(gRoute.durationMinutes, 10);
    assert.equal(gRoute.alternativeCount, 2);
    assert.ok(gRoute.routeLabel?.includes('Ring Road Express'));
    assert.equal(gRoute.geometry?.length, 3);
    assert.equal(decodeEncodedPolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@').length, 3);
  });

  it('supports Admin pricing rules, road-distance fee estimation, driver ledger & weekly/monthly settlements', async () => {
    const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: config.adminEmail,
        password: 'NewAdminPass!2026',
      }),
    });
    const freshAdminToken = ((await adminLogin.json()) as { token: string }).token;

    // 1. Update Admin Pricing Rules
    const updateRulesRes = await fetch(`${baseUrl}/api/admin/pricing/rules`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${freshAdminToken}`,
      },
      body: JSON.stringify({
        baseFeeEgp: 20,
        includedBaseKm: 2,
        perKmFeeEgp: 5,
        minFeeEgp: 20,
        maxFeeEgp: 150,
        driverSharePct: 80,
        driverFixedBonusEgp: 0,
        roadFallbackFactor: 1.3,
        settlementCycleDefault: 'weekly',
      }),
    });
    assert.equal(updateRulesRes.status, 200);
    const rulesJson = (await updateRulesRes.json()) as { rules: DeliveryPricingRules };
    assert.equal(rulesJson.rules.baseFeeEgp, 20);
    assert.equal(rulesJson.rules.driverSharePct, 80);

    // 1b. Configure & clear Google Routes key + call live /api/geo/route
    const setGKeyRes = await fetch(`${baseUrl}/api/admin/pricing/google-key`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${freshAdminToken}`,
      },
      body: JSON.stringify({ apiKey: 'AIzaTestMockKey98765' }),
    });
    assert.equal(setGKeyRes.status, 200);
    const setGKeyJson = (await setGKeyRes.json()) as {
      googleRouting: { enabled: boolean; maskedKey: string };
    };
    assert.equal(setGKeyJson.googleRouting.enabled, true);
    assert.ok(setGKeyJson.googleRouting.maskedKey.startsWith('AIzaTe'));

    await fetch(`${baseUrl}/api/admin/pricing/google-key`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${freshAdminToken}`,
      },
      body: JSON.stringify({ apiKey: '' }),
    });

    const geoRouteRes = await fetch(
      `${baseUrl}/api/geo/route?fromLat=30.0444&fromLng=31.2357&toLat=30.061&toLng=31.258`
    );
    assert.equal(geoRouteRes.status, 200);
    const geoRouteJson = (await geoRouteRes.json()) as {
      route: { distanceKm: number; geometry?: Array<[number, number]> };
    };
    assert.ok(geoRouteJson.route.distanceKm > 0);
    assert.ok((geoRouteJson.route.geometry?.length ?? 0) >= 2);

    // 2. Estimate delivery price via road route engine
    const storesJson = (await (await fetch(`${baseUrl}/api/stores`)).json()) as {
      stores: Store[];
    };
    const store = storesJson.stores[0];
    assert.ok(store);

    const estRes = await fetch(`${baseUrl}/api/pricing/estimate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        storeId: store.id,
        toLat: store.lat + 0.04,
        toLng: store.lng + 0.04,
        includeGeometry: true,
      }),
    });
    assert.equal(estRes.status, 200);
    const { estimate } = (await estRes.json()) as { estimate: DeliveryPriceEstimate };
    assert.ok(estimate.route.distanceKm > estimate.route.straightLineKm);
    assert.ok(estimate.breakdown.deliveryFeeEgp >= 20);
    assert.equal(
      Math.round((estimate.breakdown.driverPayoutEgp + estimate.breakdown.platformFeeEgp) * 100) / 100,
      estimate.breakdown.deliveryFeeEgp
    );

    // 3. Place & deliver a Cash (COD) order, then verify driver ledger entries & weekly settlement
    const storeDetail = (await (await fetch(`${baseUrl}/api/stores/${store.id}`)).json()) as {
      products: Product[];
    };
    const prod = storeDetail.products.find((p) => p.isAvailable) ?? storeDetail.products[0];
    assert.ok(prod);

    const custLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'buyer@example.com',
        password: 'Password123',
      }),
    });
    assert.equal(custLogin.status, 200);
    const custToken = ((await custLogin.json()) as { token: string }).token;

    // Create a dedicated test driver via Admin API
    const createDrvRes = await fetch(`${baseUrl}/api/admin/drivers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${freshAdminToken}`,
      },
      body: JSON.stringify({
        name: 'Accounting Rider',
        email: 'accounting-rider@example.com',
        password: 'Password123',
        phone: '+201055443322',
        vehicleType: 'motorcycle',
        plateNumber: 'ACC-901',
        lat: store.lat + 0.002,
        lng: store.lng + 0.002,
        isOnline: true,
      }),
    });
    assert.equal(createDrvRes.status, 201);
    const createdDrv = ((await createDrvRes.json()) as { driver: DriverProfile }).driver;

    const drvLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'accounting-rider@example.com',
        password: 'Password123',
      }),
    });
    assert.equal(drvLogin.status, 200);
    const drvJson = (await drvLogin.json()) as { token: string; user: UserProfile };
    await fetch(`${baseUrl}/api/drivers/me/status`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${drvJson.token}`,
      },
      body: JSON.stringify({ isOnline: true, isAvailable: true }),
    });
    void createdDrv;

    const createOrdRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${custToken}`,
      },
      body: JSON.stringify({
        storeId: store.id,
        items: [{ productId: prod.id, quantity: 1 }],
        deliveryAddress: 'شارع النصر، القاهرة',
        deliveryLat: store.lat + 0.025,
        deliveryLng: store.lng + 0.02,
        paymentMethod: 'cash',
        tipAmount: 10,
      }),
    });
    assert.equal(createOrdRes.status, 201);
    const { order: codOrder } = (await createOrdRes.json()) as { order: Order };
    assert.ok(codOrder.routeDistanceKm && codOrder.routeDistanceKm > 0);
    assert.ok(codOrder.pricingBreakdown);
    const assignedDriverId = codOrder.driverId ?? drvJson.user.id;

    if (!codOrder.driverId) {
      await fetch(`${baseUrl}/api/orders/${codOrder.id}/reassign`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${freshAdminToken}`,
        },
        body: JSON.stringify({ driverId: assignedDriverId }),
      });
    }

    for (const status of ['accepted', 'preparing', 'picked_up', 'on_the_way', 'delivered']) {
      const stRes = await fetch(`${baseUrl}/api/orders/${codOrder.id}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${freshAdminToken}`,
        },
        body: JSON.stringify({ status }),
      });
      assert.equal(stRes.status, 200);
    }

    // 4. Add manual bonus adjustment
    const adjRes = await fetch(`${baseUrl}/api/admin/accounting/adjustment`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${freshAdminToken}`,
      },
      body: JSON.stringify({
        driverId: assignedDriverId,
        type: 'bonus',
        amountEgp: 25,
        descriptionAr: 'حافز التزام بالوقت',
      }),
    });
    assert.equal(adjRes.status, 201);

    // 5. Inspect Driver Account Summary & Transactions
    const ovRes = await fetch(`${baseUrl}/api/admin/accounting/overview`, {
      headers: { Authorization: `Bearer ${freshAdminToken}` },
    });
    assert.equal(ovRes.status, 200);
    const ovJson = (await ovRes.json()) as {
      driverSummaries: DriverAccountSummary[];
      recentTransactions: DriverLedgerTransaction[];
    };
    const drvSummary = ovJson.driverSummaries.find((d) => d.driverId === assignedDriverId);
    assert.ok(drvSummary);
    assert.ok(drvSummary.unsettledCashCollectedEgp >= codOrder.total);
    assert.ok(drvSummary.unsettledEarningsEgp > 0);

    // 6. Preview & Execute Weekly Settlement
    const todayStr = new Date().toISOString().slice(0, 10);
    const previewRes = await fetch(`${baseUrl}/api/admin/accounting/settlements/preview`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${freshAdminToken}`,
      },
      body: JSON.stringify({
        driverId: assignedDriverId,
        cycle: 'weekly',
        periodStart: '2020-01-01',
        periodEnd: todayStr,
        includeAllPrior: true,
      }),
    });
    assert.equal(previewRes.status, 200);
    const { preview } = (await previewRes.json()) as { preview: DriverSettlementPreview };
    assert.ok(preview.transactionIds.length >= 3);

    const settleRes = await fetch(`${baseUrl}/api/admin/accounting/settlements`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${freshAdminToken}`,
      },
      body: JSON.stringify({
        driverId: assignedDriverId,
        cycle: 'weekly',
        periodStart: '2020-01-01',
        periodEnd: todayStr,
        includeAllPrior: true,
        method: 'cash_handover',
        referenceCode: 'WK-SETTLE-001',
      }),
    });
    assert.equal(settleRes.status, 201);
    const settledJson = (await settleRes.json()) as {
      settlement: DriverSettlement;
      settledTransactionCount: number;
    };
    assert.equal(settledJson.settlement.cycle, 'weekly');
    assert.ok(settledJson.settledTransactionCount >= 3);

    // After settlement, unsettled net balance must reset to 0 while transactions & settlement persist
    const ovAfter = (await (
      await fetch(`${baseUrl}/api/admin/accounting/overview`, {
        headers: { Authorization: `Bearer ${freshAdminToken}` },
      })
    ).json()) as {
      driverSummaries: DriverAccountSummary[];
      settlements: DriverSettlement[];
    };
    const drvAfter = ovAfter.driverSummaries.find((d) => d.driverId === assignedDriverId)!;
    assert.equal(drvAfter.netBalanceEgp, 0);
    assert.ok(ovAfter.settlements.some((s) => s.id === settledJson.settlement.id));
  });
});
