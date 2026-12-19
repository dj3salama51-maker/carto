import crypto from 'node:crypto';
import {
  calculateDeliveryFee,
  calculateDeliveryPriceFromDistance,
  DEFAULT_PRICING_RULES,
  estimateEtaMinutes,
  haversineDistanceKm,
  type AddressDetails,
  type DispatchScoreInfo,
  type DriverMatchCandidate,
  type Order,
  type OrderItem,
  type OrderMessage,
  type OrderPaymentStatus,
  type OrderPricingBreakdown,
  type OrderReview,
  type OrderStatus,
  type OrderTimelineEvent,
  type RouteSource,
  type UserRole,
  type VehicleType,
} from '@carto/shared';
import type { CartoDb } from '../../core/db/database.js';
import type { EventBus } from '../../core/events.js';
import type { AccountingService } from '../accounting/accounting.service.js';
import type { ProductRow, StoreRow } from '../catalog/catalog.routes.js';
import type { GeoService } from '../geo/geo.service.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import type { PreferencesService } from '../preferences/preferences.service.js';
import type { PricingService } from '../pricing/pricing.service.js';
import type { PromosService } from '../promos/promos.service.js';
import type { WalletService } from '../wallet/wallet.service.js';
import type { ZonesService } from '../zones/zones.service.js';
import type { PaymentMethod } from '@carto/shared';

interface OrderJoinedRow {
  id: string;
  customer_id: string;
  customer_name?: string;
  customer_phone?: string;
  store_id: string;
  store_name_ar?: string;
  store_name_en?: string;
  store_lat?: number;
  store_lng?: number;
  store_address_ar?: string;
  store_address_en?: string;
  driver_id: string | null;
  driver_name?: string | null;
  driver_phone?: string | null;
  driver_vehicle?: VehicleType | null;
  driver_lat?: number | null;
  driver_lng?: number | null;
  driver_rating?: number | null;
  status: OrderStatus;
  items_json: string;
  subtotal: number;
  delivery_fee: number;
  promo_code?: string | null;
  discount_amount?: number;
  total: number;
  delivery_address: string;
  delivery_lat: number;
  delivery_lng: number;
  delivery_details_json?: string | null;
  payment_method: PaymentMethod;
  payment_status?: OrderPaymentStatus;
  payment_reference?: string | null;
  instapay_sender?: string | null;
  tip_amount?: number;
  surge_multiplier?: number;
  zone_id?: string | null;
  zone_name_ar?: string | null;
  zone_name_en?: string | null;
  scheduled_for?: string | null;
  loyalty_points_earned?: number;
  notes: string;
  rejected_driver_ids_json: string;
  dispatch_score_json: string | null;
  timeline_json?: string;
  rating_given_json?: string | null;
  ai_assisted: number;
  eta_minutes: number;
  route_distance_km?: number | null;
  route_duration_minutes?: number | null;
  route_source?: RouteSource | null;
  route_geometry_json?: string | null;
  pricing_breakdown_json?: string | null;
  created_at: string;
  updated_at: string;
}

interface OrderMessageRow {
  id: string;
  order_id: string;
  sender_id: string;
  sender_role: UserRole;
  sender_name: string;
  text: string;
  created_at: string;
}

const VALID_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ['assigned', 'cancelled'],
  assigned: ['accepted', 'preparing', 'pending', 'cancelled'],
  accepted: ['preparing', 'picked_up', 'cancelled'],
  preparing: ['picked_up', 'cancelled'],
  picked_up: ['on_the_way', 'delivered', 'cancelled'],
  on_the_way: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
};

const STATUS_TIMELINE_NOTES: Record<
  OrderStatus,
  { ar: string; en: string }
> = {
  pending: { ar: 'تم استلام الطلب وجاري البحث عن دليفري', en: 'Order received, finding driver' },
  assigned: { ar: 'تم ترشيح أقرب دليفري للطلب', en: 'Nearest driver matched' },
  accepted: { ar: 'قبل الدليفري الطلب ويتجه للمتجر', en: 'Driver accepted and heading to store' },
  preparing: { ar: 'المتجر يجهز طلبك الآن', en: 'Store is preparing your order' },
  picked_up: { ar: 'استلم الدليفري الطلب من المتجر', en: 'Driver picked up order from store' },
  on_the_way: { ar: 'الدليفري في الطريق إلى موقعك', en: 'Driver is on the way to you' },
  delivered: { ar: 'تم تسليم الطلب بنجاح', en: 'Order delivered successfully' },
  cancelled: { ar: 'تم إلغاء الطلب', en: 'Order was cancelled' },
};

function mapOrderRow(row: OrderJoinedRow): Order {
  let timeline: OrderTimelineEvent[] = [];
  if (row.timeline_json) {
    try {
      timeline = JSON.parse(row.timeline_json) as OrderTimelineEvent[];
    } catch {
      timeline = [];
    }
  }

  let deliveryDetails: AddressDetails | null = null;
  if (row.delivery_details_json) {
    try {
      deliveryDetails = JSON.parse(row.delivery_details_json) as AddressDetails;
    } catch {
      deliveryDetails = null;
    }
  }

  let ratingGiven: OrderReview | null = null;
  if (row.rating_given_json) {
    try {
      ratingGiven = JSON.parse(row.rating_given_json) as OrderReview;
    } catch {
      ratingGiven = null;
    }
  }

  let routeGeometry: Array<[number, number]> | undefined;
  if (row.route_geometry_json) {
    try {
      routeGeometry = JSON.parse(row.route_geometry_json) as Array<[number, number]>;
    } catch {
      routeGeometry = undefined;
    }
  }

  let pricingBreakdown: OrderPricingBreakdown | null = null;
  if (row.pricing_breakdown_json) {
    try {
      pricingBreakdown = JSON.parse(row.pricing_breakdown_json) as OrderPricingBreakdown;
    } catch {
      pricingBreakdown = null;
    }
  }

  return {
    id: row.id,
    customerId: row.customer_id,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    storeId: row.store_id,
    storeNameAr: row.store_name_ar,
    storeNameEn: row.store_name_en,
    storeLat: row.store_lat,
    storeLng: row.store_lng,
    storeAddressAr: row.store_address_ar,
    storeAddressEn: row.store_address_en,
    driverId: row.driver_id,
    driverName: row.driver_name ?? null,
    driverPhone: row.driver_phone ?? null,
    driverVehicle: row.driver_vehicle ?? null,
    driverLat: row.driver_lat ?? null,
    driverLng: row.driver_lng ?? null,
    driverRating: row.driver_rating ?? null,
    status: row.status,
    items: JSON.parse(row.items_json) as OrderItem[],
    subtotal: row.subtotal,
    deliveryFee: row.delivery_fee,
    promoCode: row.promo_code ?? null,
    discountAmount: row.discount_amount ?? 0,
    total: row.total,
    deliveryAddress: row.delivery_address,
    deliveryLat: row.delivery_lat,
    deliveryLng: row.delivery_lng,
    deliveryDetails,
    paymentMethod: row.payment_method,
    paymentStatus: row.payment_status ?? 'unpaid',
    paymentReference: row.payment_reference ?? null,
    instapaySender: row.instapay_sender ?? null,
    tipAmount: row.tip_amount ?? 0,
    surgeMultiplier: row.surge_multiplier ?? 1,
    zoneId: row.zone_id ?? null,
    zoneNameAr: row.zone_name_ar ?? null,
    zoneNameEn: row.zone_name_en ?? null,
    scheduledFor: row.scheduled_for ?? null,
    loyaltyPointsEarned: row.loyalty_points_earned ?? 0,
    notes: row.notes,
    rejectedDriverIds: JSON.parse(row.rejected_driver_ids_json) as string[],
    dispatchScore: row.dispatch_score_json
      ? (JSON.parse(row.dispatch_score_json) as DispatchScoreInfo)
      : null,
    timeline,
    ratingGiven,
    aiAssisted: row.ai_assisted === 1,
    etaMinutes: row.eta_minutes,
    routeDistanceKm: row.route_distance_km ?? pricingBreakdown?.routeDistanceKm ?? undefined,
    routeDurationMinutes:
      row.route_duration_minutes ?? pricingBreakdown?.routeDurationMinutes ?? undefined,
    routeSource: row.route_source ?? pricingBreakdown?.routeSource ?? undefined,
    routeGeometry,
    pricingBreakdown,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class OrdersService {
  constructor(
    private readonly db: CartoDb,
    private readonly geoService: GeoService,
    private readonly preferencesService: PreferencesService,
    private readonly promosService: PromosService,
    private readonly events: EventBus,
    private readonly zonesService?: ZonesService,
    private readonly walletService?: WalletService,
    private readonly notificationsService?: NotificationsService,
    private readonly pricingService?: PricingService,
    private readonly accountingService?: AccountingService
  ) {}

  private baseSelectSql(): string {
    return `
      SELECT o.*,
        cu.name AS customer_name, cu.phone AS customer_phone,
        s.name_ar AS store_name_ar, s.name_en AS store_name_en,
        s.lat AS store_lat, s.lng AS store_lng,
        s.address_ar AS store_address_ar, s.address_en AS store_address_en,
        z.name_ar AS zone_name_ar, z.name_en AS zone_name_en,
        du.name AS driver_name, du.phone AS driver_phone,
        dr.vehicle_type AS driver_vehicle, dr.lat AS driver_lat,
        dr.lng AS driver_lng, dr.rating AS driver_rating
      FROM orders o
      JOIN users cu ON o.customer_id = cu.id
      JOIN stores s ON o.store_id = s.id
      LEFT JOIN delivery_zones z ON o.zone_id = z.id
      LEFT JOIN users du ON o.driver_id = du.id
      LEFT JOIN drivers dr ON o.driver_id = dr.user_id
    `;
  }

  getOrderById(orderId: string): Order | null {
    const row = this.db
      .prepare(`${this.baseSelectSql()} WHERE o.id = ?`)
      .get(orderId) as OrderJoinedRow | undefined;
    return row ? mapOrderRow(row) : null;
  }

  listOrdersForStore(storeId: string, limit = 50, offset = 0): Order[] {
    const safeLimit = Math.min(200, Math.max(1, Math.round(limit)));
    const safeOffset = Math.max(0, Math.round(offset));
    const rows = this.db
      .prepare(
        `${this.baseSelectSql()} WHERE o.store_id = ? ORDER BY o.created_at DESC LIMIT ? OFFSET ?`
      )
      .all(storeId, safeLimit, safeOffset) as unknown as OrderJoinedRow[];
    return rows.map(mapOrderRow);
  }

  listOrdersForActor(actor: {
    userId: string;
    role: UserRole;
    storeId?: string | null;
    limit?: number;
    offset?: number;
  }): Order[] {
    const safeLimit = Math.min(200, Math.max(1, Math.round(actor.limit ?? 50)));
    const safeOffset = Math.max(0, Math.round(actor.offset ?? 0));

    if (actor.role === 'admin') {
      const rows = this.db
        .prepare(`${this.baseSelectSql()} ORDER BY o.created_at DESC LIMIT ? OFFSET ?`)
        .all(safeLimit, safeOffset) as unknown as OrderJoinedRow[];
      return rows.map(mapOrderRow);
    }

    if (actor.role === 'merchant') {
      const sid =
        actor.storeId ??
        (
          this.db
            .prepare('SELECT store_id FROM users WHERE id = ?')
            .get(actor.userId) as { store_id?: string | null } | undefined
        )?.store_id ??
        null;
      return sid ? this.listOrdersForStore(sid, safeLimit, safeOffset) : [];
    }

    if (actor.role === 'driver') {
      const rows = this.db
        .prepare(
          `${this.baseSelectSql()} WHERE o.driver_id = ? ORDER BY o.created_at DESC LIMIT ? OFFSET ?`
        )
        .all(actor.userId, safeLimit, safeOffset) as unknown as OrderJoinedRow[];
      return rows.map(mapOrderRow);
    }

    const rows = this.db
      .prepare(
        `${this.baseSelectSql()} WHERE o.customer_id = ? ORDER BY o.created_at DESC LIMIT ? OFFSET ?`
      )
      .all(actor.userId, safeLimit, safeOffset) as unknown as OrderJoinedRow[];
    return rows.map(mapOrderRow);
  }

  async createOrder(
    customerId: string,
    input: {
      storeId: string;
      items: Array<{ productId: string; quantity: number }>;
      deliveryAddress: string;
      deliveryLat: number;
      deliveryLng: number;
      deliveryDetails?: AddressDetails;
      promoCode?: string;
      paymentMethod?: PaymentMethod;
      paymentReference?: string;
      instapaySender?: string;
      tipAmount?: number;
      scheduledFor?: string;
      notes?: string;
      aiAssisted?: boolean;
    }
  ): Promise<Order> {
    const store = this.db
      .prepare('SELECT * FROM stores WHERE id = ?')
      .get(input.storeId) as StoreRow | undefined;
    if (!store) {
      throw new Error('Store not found');
    }
    if (store.is_open !== 1) {
      throw new Error('Store is currently closed and not accepting orders');
    }
    if (input.items.length === 0) {
      throw new Error('Order must contain at least one item');
    }

    const productIds = input.items.map((i) => i.productId);
    const placeholders = productIds.map(() => '?').join(',');
    const productRows = this.db
      .prepare(`SELECT * FROM products WHERE store_id = ? AND id IN (${placeholders})`)
      .all(input.storeId, ...productIds) as unknown as ProductRow[];

    const productMap = new Map(productRows.map((p) => [p.id, p]));
    const orderItems: OrderItem[] = [];
    let subtotal = 0;
    let totalWeight = 0;

    for (const reqItem of input.items) {
      const product = productMap.get(reqItem.productId);
      if (!product) {
        throw new Error(`Product ${reqItem.productId} not found in store`);
      }
      if (product.is_available !== 1) {
        throw new Error(`Product ${product.name_en} is currently unavailable`);
      }
      const tags = JSON.parse(product.tags_json) as string[];
      subtotal += product.price * reqItem.quantity;
      totalWeight += product.weight_kg * reqItem.quantity;
      orderItems.push({
        productId: product.id,
        nameAr: product.name_ar,
        nameEn: product.name_en,
        price: product.price,
        quantity: reqItem.quantity,
        weightKg: product.weight_kg,
        imageEmoji: product.image_emoji,
        tags,
      });
    }

    const storeLoc = { lat: store.lat, lng: store.lng };
    const customerLoc = { lat: input.deliveryLat, lng: input.deliveryLng };
    const detectedZone = this.zonesService?.detectZone(store.lat, store.lng) ?? null;

    let tripDistanceKm = haversineDistanceKm(storeLoc, customerLoc);
    let routeDurationMinutes = Math.max(2, Math.round((tripDistanceKm / 26) * 60));
    let routeSource: RouteSource = 'fallback_road';
    let routeGeometry: Array<[number, number]> | undefined;
    let surgeMultiplier = detectedZone?.surgeMultiplier ?? 1;
    let deliveryFee: number;
    let pricingBreakdown: OrderPricingBreakdown;

    if (this.pricingService) {
      const estimate = await this.pricingService.estimateDelivery({
        from: storeLoc,
        to: customerLoc,
        storeBaseFeeOverride: store.delivery_fee_base,
        includeGeometry: true,
      });
      tripDistanceKm = estimate.route.distanceKm;
      routeDurationMinutes = estimate.route.durationMinutes;
      routeSource = estimate.route.source;
      routeGeometry = estimate.route.geometry;
      surgeMultiplier = estimate.breakdown.surgeMultiplier;
      deliveryFee = estimate.breakdown.deliveryFeeEgp;
      pricingBreakdown = estimate.breakdown;
    } else {
      const baseFee = detectedZone?.baseFeeOverride ?? store.delivery_fee_base;
      const roadDist = Math.round(tripDistanceKm * DEFAULT_PRICING_RULES.roadFallbackFactor * 100) / 100;
      tripDistanceKm = roadDist;
      deliveryFee = Math.round(calculateDeliveryFee(roadDist, baseFee) * surgeMultiplier);
      pricingBreakdown = calculateDeliveryPriceFromDistance(
        {
          distanceKm: roadDist,
          durationMinutes: routeDurationMinutes,
          straightLineKm: haversineDistanceKm(storeLoc, customerLoc),
          source: 'fallback_road',
        },
        DEFAULT_PRICING_RULES,
        {
          storeBaseFeeOverride: baseFee,
          surgeMultiplier,
        }
      );
      pricingBreakdown.deliveryFeeEgp = deliveryFee;
    }
    const tipAmount = Math.max(0, Math.min(200, Math.round((input.tipAmount ?? 0) * 100) / 100));
    const paymentMethod: PaymentMethod = input.paymentMethod ?? 'cash';

    let appliedPromo: string | null = null;
    let discountAmount = 0;
    if (input.promoCode && input.promoCode.trim()) {
      const promoResult = this.promosService.validatePromo(
        input.promoCode,
        subtotal,
        deliveryFee
      );
      if (!promoResult.valid) {
        throw new Error(promoResult.reasonEn ?? 'Invalid promo code');
      }
      appliedPromo = promoResult.promo!.code;
      discountAmount = promoResult.discountAmount;
    }

    const total = Math.max(
      0,
      Math.round((subtotal + deliveryFee + tipAmount - discountAmount) * 100) / 100
    );
    const heavyOrder = totalWeight > 5;

    const id = `ORD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

    let paymentStatus: OrderPaymentStatus = 'unpaid';
    let cleanPaymentRef: string | null = null;
    const cleanSender = input.instapaySender?.trim() || null;

    if (paymentMethod === 'wallet' && this.walletService && total > 0) {
      this.walletService.debitForOrder(customerId, total, id);
      paymentStatus = 'paid';
    } else if (paymentMethod === 'instapay') {
      const refCandidate = input.paymentReference?.trim().toUpperCase();
      if (refCandidate && refCandidate.length >= 4) {
        const dupOrder = this.db
          .prepare("SELECT id FROM orders WHERE payment_reference = ? AND payment_status = 'paid'")
          .get(refCandidate);
        if (dupOrder) {
          throw new Error('This InstaPay reference code has already been used for another order');
        }
        cleanPaymentRef = refCandidate;
        const matchedReceipt = this.db
          .prepare(
            "SELECT id FROM instapay_receipts WHERE reference_code = ? AND status = 'unmatched' AND ABS(amount - ?) < 0.01"
          )
          .get(refCandidate, total) as { id: string } | undefined;
        if (matchedReceipt) {
          paymentStatus = 'paid';
          this.db
            .prepare("UPDATE instapay_receipts SET status = 'matched', matched_target = ? WHERE id = ?")
            .run(id, matchedReceipt.id);
        } else {
          paymentStatus = 'pending_verification';
        }
      } else {
        paymentStatus = 'unpaid';
      }
    }

    const candidates = await this.geoService.findNearestDriversByRoute(storeLoc, customerLoc, {
      heavyOrder,
      basePrepMinutes: store.prep_minutes,
      limit: 5,
      roadFallbackFactor: this.pricingService?.getRules().roadFallbackFactor,
    });

    const chosen = candidates[0] ?? null;
    const status: OrderStatus = chosen ? 'assigned' : 'pending';
    const etaMinutes = chosen
      ? chosen.etaMinutes
      : estimateEtaMinutes(tripDistanceKm, 'motorcycle', store.prep_minutes);

    const dispatchScore: DispatchScoreInfo | null = chosen
      ? {
          distanceToStoreKm: chosen.distanceToStoreKm,
          distanceToCustomerKm: chosen.distanceToCustomerKm,
          totalTripKm: chosen.totalTripKm,
          score: chosen.score,
          vehicleType: chosen.vehicleType,
          driverRating: chosen.rating,
          gpsSource: chosen.gpsSource,
          reasonAr:
            chosen.gpsSource === 'live'
              ? `الأقرب بالـ GPS المباشر (${chosen.distanceToStoreKm} كم للمتجر • ${chosen.distanceToCustomerKm} كم منك)`
              : `الأقرب للمتجر (${chosen.distanceToStoreKm} كم • ${chosen.distanceToCustomerKm} كم منك)`,
          reasonEn:
            chosen.gpsSource === 'live'
              ? `Nearest via Live GPS (${chosen.distanceToStoreKm} km to store • ${chosen.distanceToCustomerKm} km from you)`
              : `Nearest to store (${chosen.distanceToStoreKm} km • ${chosen.distanceToCustomerKm} km from you)`,
        }
      : null;

    const now = new Date().toISOString();

    const timeline: OrderTimelineEvent[] = [
      {
        status: 'pending',
        timestamp: now,
        noteAr: STATUS_TIMELINE_NOTES.pending.ar,
        noteEn: STATUS_TIMELINE_NOTES.pending.en,
      },
    ];
    if (chosen) {
      timeline.push({
        status: 'assigned',
        timestamp: now,
        noteAr: `تم ترشيح ${chosen.name} (${chosen.distanceToStoreKm} كم من المتجر)`,
        noteEn: `Matched ${chosen.name} (${chosen.distanceToStoreKm} km to store)`,
      });
    }

    this.db
      .prepare(`
        INSERT INTO orders (
          id, customer_id, store_id, driver_id, status, items_json,
          subtotal, delivery_fee, promo_code, discount_amount, total,
          delivery_address, delivery_lat, delivery_lng, delivery_details_json,
          payment_method, payment_status, payment_reference, instapay_sender, tip_amount, surge_multiplier, zone_id, scheduled_for,
          notes, rejected_driver_ids_json, dispatch_score_json,
          timeline_json, ai_assisted, eta_minutes,
          route_distance_km, route_duration_minutes, route_source, route_geometry_json, pricing_breakdown_json,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        id,
        customerId,
        input.storeId,
        chosen ? chosen.driverId : null,
        status,
        JSON.stringify(orderItems),
        subtotal,
        deliveryFee,
        appliedPromo,
        discountAmount,
        total,
        input.deliveryAddress,
        input.deliveryLat,
        input.deliveryLng,
        input.deliveryDetails ? JSON.stringify(input.deliveryDetails) : null,
        paymentMethod,
        paymentStatus,
        cleanPaymentRef,
        cleanSender,
        tipAmount,
        surgeMultiplier,
        detectedZone?.id ?? null,
        input.scheduledFor?.trim() || null,
        input.notes ?? '',
        dispatchScore ? JSON.stringify(dispatchScore) : null,
        JSON.stringify(timeline),
        input.aiAssisted ? 1 : 0,
        etaMinutes,
        tripDistanceKm,
        routeDurationMinutes,
        routeSource,
        routeGeometry ? JSON.stringify(routeGeometry) : null,
        JSON.stringify(pricingBreakdown),
        now,
        now
      );

    for (const item of orderItems) {
      this.preferencesService.recordSignal(customerId, {
        signalType: 'order',
        category: store.category,
        tags: item.tags,
        storeId: store.id,
        productId: item.productId,
        weight: Math.min(3, item.quantity),
      });
    }

    const created = this.getOrderById(id)!;
    this.events.emit('order:created', { order: created });
    if (chosen) {
      this.events.emit('order:assigned', {
        order: created,
        driverId: chosen.driverId,
        previousDriverId: null,
      });
      this.notificationsService?.notify(chosen.driverId, {
        titleAr: 'طلب توصيل جديد قريب منك 🛵',
        titleEn: 'New Delivery Offer 🛵',
        bodyAr: `طلب ${created.id} من ${created.storeNameAr} (${created.total} ج.م)`,
        bodyEn: `Order ${created.id} from ${created.storeNameEn} (${created.total} EGP)`,
        kind: 'order',
        orderId: created.id,
      });
    }
    this.notificationsService?.notify(customerId, {
      titleAr: 'تم استلام طلبك ✅',
      titleEn: 'Order Confirmed ✅',
      bodyAr: chosen
        ? `تم ترشيح ${chosen.name} لطلبك ${created.id}.`
        : `طلبك ${created.id} قيد البحث عن أقرب كابتن.`,
      bodyEn: chosen
        ? `Matched ${chosen.name} to your order ${created.id}.`
        : `Order ${created.id} is finding a nearby rider.`,
      kind: 'order',
      orderId: created.id,
    });
    return created;
  }

  async respondToAssignment(orderId: string, driverId: string, accept: boolean): Promise<Order> {
    const order = this.getOrderById(orderId);
    if (!order) {
      throw new Error('Order not found');
    }
    if (
      order.driverId !== driverId ||
      !['assigned', 'preparing'].includes(order.status)
    ) {
      throw new Error('Order is not currently assigned to this driver');
    }

    const now = new Date().toISOString();

    if (accept) {
      const nextStatus: OrderStatus =
        order.status === 'preparing' ? 'preparing' : 'accepted';
      const nextTimeline = [
        ...order.timeline,
        {
          status: nextStatus,
          timestamp: now,
          noteAr: `${order.driverName ?? 'الدليفري'} قبل الطلب ويتجه للمتجر`,
          noteEn: `${order.driverName ?? 'Driver'} accepted and is heading to store`,
        },
      ];
      this.db
        .prepare(
          'UPDATE orders SET status = ?, timeline_json = ?, updated_at = ? WHERE id = ?'
        )
        .run(nextStatus, JSON.stringify(nextTimeline), now, orderId);
      this.geoService.updateDriverDuty(driverId, { isAvailable: false });

      const acceptedDriver = this.geoService.getDriverProfile(driverId);
      if (acceptedDriver) {
        this.events.emit('driver:location', {
          driverId,
          lat: acceptedDriver.lat,
          lng: acceptedDriver.lng,
          heading: acceptedDriver.heading,
          speedKmh: acceptedDriver.speedKmh,
          updatedAt: now,
        });
      }

      const updated = this.getOrderById(orderId)!;
      this.events.emit('order:updated', { order: updated });
      return updated;
    }

    const nextRejected = [...new Set([...order.rejectedDriverIds, driverId])];
    const storeLoc = { lat: order.storeLat ?? 30.0444, lng: order.storeLng ?? 31.2357 };
    const customerLoc = { lat: order.deliveryLat, lng: order.deliveryLng };
    const totalWeight = order.items.reduce(
      (sum, i) => sum + i.weightKg * i.quantity,
      0
    );

    const candidates = await this.geoService.findNearestDriversByRoute(storeLoc, customerLoc, {
      excludeDriverIds: nextRejected,
      heavyOrder: totalWeight > 5,
      limit: 5,
      roadFallbackFactor: this.pricingService?.getRules().roadFallbackFactor,
    });

    const nextDriver = candidates[0] ?? null;

    if (nextDriver) {
      const dispatchScore: DispatchScoreInfo = {
        distanceToStoreKm: nextDriver.distanceToStoreKm,
        distanceToCustomerKm: nextDriver.distanceToCustomerKm,
        totalTripKm: nextDriver.totalTripKm,
        score: nextDriver.score,
        vehicleType: nextDriver.vehicleType,
        driverRating: nextDriver.rating,
        gpsSource: nextDriver.gpsSource,
        reasonAr:
          nextDriver.gpsSource === 'live'
            ? `تحويل تلقائي بالـ GPS المباشر (${nextDriver.distanceToStoreKm} كم • ${nextDriver.distanceToCustomerKm} كم منك)`
            : `تحويل تلقائي للأقرب (${nextDriver.distanceToStoreKm} كم • ${nextDriver.distanceToCustomerKm} كم منك)`,
        reasonEn:
          nextDriver.gpsSource === 'live'
            ? `Auto-cascaded via Live GPS (${nextDriver.distanceToStoreKm} km • ${nextDriver.distanceToCustomerKm} km from you)`
            : `Auto-cascaded to nearest (${nextDriver.distanceToStoreKm} km • ${nextDriver.distanceToCustomerKm} km from you)`,
      };

      const nextTimeline = [
        ...order.timeline,
        {
          status: 'assigned' as OrderStatus,
          timestamp: now,
          noteAr: `تم التحويل تلقائياً إلى ${nextDriver.name} (${nextDriver.distanceToStoreKm} كم)`,
          noteEn: `Auto-cascaded to ${nextDriver.name} (${nextDriver.distanceToStoreKm} km)`,
        },
      ];

      this.db
        .prepare(`
          UPDATE orders
          SET driver_id = ?, status = 'assigned', rejected_driver_ids_json = ?,
              dispatch_score_json = ?, timeline_json = ?, eta_minutes = ?, updated_at = ?
          WHERE id = ?
        `)
        .run(
          nextDriver.driverId,
          JSON.stringify(nextRejected),
          JSON.stringify(dispatchScore),
          JSON.stringify(nextTimeline),
          nextDriver.etaMinutes,
          now,
          orderId
        );

      const updated = this.getOrderById(orderId)!;
      this.events.emit('order:assigned', {
        order: updated,
        driverId: nextDriver.driverId,
        previousDriverId: driverId,
      });
      this.events.emit('order:updated', { order: updated });
      return updated;
    }

    const nextTimeline = [
      ...order.timeline,
      {
        status: 'pending' as OrderStatus,
        timestamp: now,
        noteAr: 'لا يوجد سائقون متاحون حالياً — في انتظار أقرب كابتن',
        noteEn: 'No drivers currently free — awaiting next available rider',
      },
    ];

    this.db
      .prepare(`
        UPDATE orders
        SET driver_id = NULL, status = 'pending', rejected_driver_ids_json = ?,
            dispatch_score_json = NULL, timeline_json = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(JSON.stringify(nextRejected), JSON.stringify(nextTimeline), now, orderId);

    const updated = this.getOrderById(orderId)!;
    this.events.emit('order:updated', { order: updated });
    return updated;
  }

  updateOrderStatus(
    orderId: string,
    actor: { userId: string; role: UserRole; storeId?: string | null },
    nextStatus: OrderStatus
  ): Order {
    const order = this.getOrderById(orderId);
    if (!order) {
      throw new Error('Order not found');
    }

    if (actor.role === 'customer') {
      if (order.customerId !== actor.userId || nextStatus !== 'cancelled') {
        throw new Error('Customers can only cancel their own active orders');
      }
      if (!['pending', 'assigned'].includes(order.status)) {
        throw new Error(
          'Order is already being prepared or on the way and cannot be cancelled by customer'
        );
      }
    } else if (actor.role === 'driver') {
      if (order.driverId !== actor.userId) {
        throw new Error('Order is not assigned to this driver');
      }
    } else if (actor.role === 'merchant') {
      const storeId =
        actor.storeId ??
        (
          this.db
            .prepare('SELECT store_id FROM users WHERE id = ?')
            .get(actor.userId) as { store_id?: string | null } | undefined
        )?.store_id;
      if (storeId !== order.storeId) {
        throw new Error('Order does not belong to this merchant store');
      }
      if (!['preparing', 'cancelled'].includes(nextStatus)) {
        throw new Error('Merchants can mark orders as preparing or cancelled');
      }
    }

    const allowed = VALID_TRANSITIONS[order.status] ?? [];
    if (!allowed.includes(nextStatus)) {
      throw new Error(`Cannot transition order from ${order.status} to ${nextStatus}`);
    }

    const now = new Date().toISOString();
    const note = STATUS_TIMELINE_NOTES[nextStatus];
    const nextTimeline = [
      ...order.timeline,
      {
        status: nextStatus,
        timestamp: now,
        noteAr: note.ar,
        noteEn: note.en,
      },
    ];

    this.db
      .prepare('UPDATE orders SET status = ?, timeline_json = ?, updated_at = ? WHERE id = ?')
      .run(nextStatus, JSON.stringify(nextTimeline), now, orderId);

    if (nextStatus === 'delivered') {
      const earnedPoints = Math.max(5, Math.floor(order.total / 10));
      this.db
        .prepare('UPDATE orders SET loyalty_points_earned = ? WHERE id = ?')
        .run(earnedPoints, orderId);
      this.walletService?.awardLoyaltyPoints(order.customerId, earnedPoints, orderId);

      if (order.driverId) {
        const ledgerResult = this.accountingService?.recordOrderDelivered(order);
        const driverCredit =
          ledgerResult?.driverTotalCredit ??
          order.deliveryFee + (order.tipAmount ?? 0);
        const remainingActive = (
          this.db
            .prepare(`
              SELECT COUNT(*) AS count FROM orders
              WHERE driver_id = ? AND id != ?
                AND status IN ('assigned', 'accepted', 'preparing', 'picked_up', 'on_the_way')
            `)
            .get(order.driverId, orderId) as { count: number }
        ).count;
        this.db
          .prepare(`
            UPDATE drivers
            SET is_available = ?,
                completed_trips = completed_trips + 1,
                total_earnings = total_earnings + ?,
                updated_at = ?
            WHERE user_id = ?
          `)
          .run(remainingActive === 0 ? 1 : 0, driverCredit, now, order.driverId);

        const driverProfile = this.geoService.getDriverProfile(order.driverId);
        if (driverProfile) {
          this.events.emit('driver:status', { driver: driverProfile });
        }
      }
    } else if (nextStatus === 'cancelled') {
      if (order.driverId) {
        const remainingActive = (
          this.db
            .prepare(`
              SELECT COUNT(*) AS count FROM orders
              WHERE driver_id = ? AND id != ?
                AND status IN ('assigned', 'accepted', 'preparing', 'picked_up', 'on_the_way')
            `)
            .get(order.driverId, orderId) as { count: number }
        ).count;
        if (remainingActive === 0) {
          this.geoService.updateDriverDuty(order.driverId, { isAvailable: true });
        }
      }
      if (
        (order.paymentMethod === 'wallet' ||
          (order.paymentMethod === 'instapay' && order.paymentStatus === 'paid')) &&
        this.walletService &&
        order.total > 0
      ) {
        this.walletService.refundForOrder(order.customerId, order.total, orderId);
        this.db
          .prepare("UPDATE orders SET payment_status = 'refunded', updated_at = ? WHERE id = ?")
          .run(now, orderId);
      }
    }

    this.notificationsService?.notify(order.customerId, {
      titleAr: `تحديث حالة الطلب ${order.id}`,
      titleEn: `Order ${order.id} Update`,
      bodyAr: note.ar,
      bodyEn: note.en,
      kind: 'order',
      orderId: order.id,
    });

    const updated = this.getOrderById(orderId)!;
    this.events.emit('order:updated', { order: updated });
    return updated;
  }

  reassignDriver(orderId: string, driverId: string): Order {
    const order = this.getOrderById(orderId);
    if (!order) {
      throw new Error('Order not found');
    }
    const driver = this.geoService.getDriverProfile(driverId);
    if (!driver) {
      throw new Error('Target driver not found');
    }

    const storeLoc = { lat: order.storeLat ?? 30.0444, lng: order.storeLng ?? 31.2357 };
    const dist = haversineDistanceKm({ lat: driver.lat, lng: driver.lng }, storeLoc);
    const totalTripKm =
      dist +
      haversineDistanceKm(storeLoc, {
        lat: order.deliveryLat,
        lng: order.deliveryLng,
      });

    const distToCustomer = haversineDistanceKm(
      { lat: driver.lat, lng: driver.lng },
      { lat: order.deliveryLat, lng: order.deliveryLng }
    );

    const dispatchScore: DispatchScoreInfo = {
      distanceToStoreKm: dist,
      distanceToCustomerKm: distToCustomer,
      totalTripKm: Math.round(totalTripKm * 100) / 100,
      score: dist,
      vehicleType: driver.vehicleType,
      driverRating: driver.rating,
      reasonAr: `تعيين إداري مباشر (${dist} كم من المتجر)`,
      reasonEn: `Admin manual dispatch (${dist} km from store)`,
    };

    const previousDriverId = order.driverId;
    if (previousDriverId && previousDriverId !== driverId) {
      this.geoService.updateDriverDuty(previousDriverId, { isAvailable: true });
    }

    const now = new Date().toISOString();
    const nextTimeline = [
      ...order.timeline,
      {
        status: 'assigned' as OrderStatus,
        timestamp: now,
        noteAr: `إعادة تعيين إدارية إلى ${driver.name} (${dist} كم)`,
        noteEn: `Admin reassigned to ${driver.name} (${dist} km)`,
      },
    ];

    this.db
      .prepare(`
        UPDATE orders
        SET driver_id = ?, status = 'assigned', dispatch_score_json = ?, timeline_json = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(
        driverId,
        JSON.stringify(dispatchScore),
        JSON.stringify(nextTimeline),
        now,
        orderId
      );

    const updated = this.getOrderById(orderId)!;
    this.events.emit('order:assigned', {
      order: updated,
      driverId,
      previousDriverId,
    });
    this.events.emit('order:updated', { order: updated });
    return updated;
  }

  getOrderCandidates(orderId: string): DriverMatchCandidate[] {
    const order = this.getOrderById(orderId);
    if (!order) {
      throw new Error('Order not found');
    }
    const totalWeight = order.items.reduce(
      (sum, i) => sum + i.weightKg * i.quantity,
      0
    );
    return this.geoService.findNearestDrivers(
      { lat: order.storeLat ?? 30.0444, lng: order.storeLng ?? 31.2357 },
      { lat: order.deliveryLat, lng: order.deliveryLng },
      {
        excludeDriverIds: order.rejectedDriverIds,
        heavyOrder: totalWeight > 5,
        limit: 10,
      }
    );
  }

  listMessages(orderId: string): OrderMessage[] {
    const rows = this.db
      .prepare('SELECT * FROM order_messages WHERE order_id = ? ORDER BY created_at ASC')
      .all(orderId) as unknown as OrderMessageRow[];

    return rows.map((r) => ({
      id: r.id,
      orderId: r.order_id,
      senderId: r.sender_id,
      senderRole: r.sender_role,
      senderName: r.sender_name,
      text: r.text,
      createdAt: r.created_at,
    }));
  }

  sendMessage(
    orderId: string,
    sender: { userId: string; role: UserRole; name: string },
    text: string
  ): OrderMessage {
    const order = this.getOrderById(orderId);
    if (!order) {
      throw new Error('Order not found');
    }

    if (
      sender.role !== 'admin' &&
      order.customerId !== sender.userId &&
      order.driverId !== sender.userId
    ) {
      throw new Error('Not authorized to message on this order');
    }

    const message: OrderMessage = {
      id: `msg-${crypto.randomUUID()}`,
      orderId,
      senderId: sender.userId,
      senderRole: sender.role,
      senderName: sender.name,
      text: text.trim(),
      createdAt: new Date().toISOString(),
    };

    this.db
      .prepare(`
        INSERT INTO order_messages (id, order_id, sender_id, sender_role, sender_name, text, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        message.id,
        message.orderId,
        message.senderId,
        message.senderRole,
        message.senderName,
        message.text,
        message.createdAt
      );

    this.events.emit('order:message', {
      orderId,
      customerId: order.customerId,
      driverId: order.driverId,
      message,
    });

    return message;
  }

  submitReview(
    orderId: string,
    customerId: string,
    input: { storeRating: number; driverRating: number; comment?: string }
  ): Order {
    const order = this.getOrderById(orderId);
    if (!order) {
      throw new Error('Order not found');
    }
    if (order.customerId !== customerId) {
      throw new Error('Only the order customer can review this order');
    }
    if (order.status !== 'delivered') {
      throw new Error('Order can only be reviewed after delivery');
    }
    if (order.ratingGiven) {
      throw new Error('Order has already been reviewed');
    }

    const now = new Date().toISOString();
    const review: OrderReview = {
      storeRating: input.storeRating,
      driverRating: input.driverRating,
      comment: (input.comment ?? '').trim(),
      createdAt: now,
    };

    this.db
      .prepare(`
        INSERT INTO order_reviews (id, order_id, customer_id, store_id, driver_id, store_rating, driver_rating, comment, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        `rev-${crypto.randomUUID()}`,
        orderId,
        customerId,
        order.storeId,
        order.driverId,
        review.storeRating,
        review.driverRating,
        review.comment,
        now
      );

    this.db
      .prepare('UPDATE orders SET rating_given_json = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(review), now, orderId);

    // Update store aggregate rating cleanly
    const storeRow = this.db
      .prepare('SELECT rating, review_count FROM stores WHERE id = ?')
      .get(order.storeId) as { rating: number; review_count: number } | undefined;
    if (storeRow) {
      const nextCount = (storeRow.review_count || 100) + 1;
      const nextRating =
        Math.round(
          ((storeRow.rating * (nextCount - 1) + review.storeRating) / nextCount) *
            100
        ) / 100;
      this.db
        .prepare('UPDATE stores SET rating = ?, review_count = ? WHERE id = ?')
        .run(nextRating, nextCount, order.storeId);
    }

    // Update driver aggregate rating
    if (order.driverId) {
      const drvRow = this.db
        .prepare('SELECT rating, completed_trips FROM drivers WHERE user_id = ?')
        .get(order.driverId) as { rating: number; completed_trips: number } | undefined;
      if (drvRow) {
        const weight = Math.max(10, drvRow.completed_trips);
        const nextDrvRating =
          Math.round(
            ((drvRow.rating * (weight - 1) + review.driverRating) / weight) * 100
          ) / 100;
        this.db
          .prepare('UPDATE drivers SET rating = ? WHERE user_id = ?')
          .run(nextDrvRating, order.driverId);
      }
    }

    const updated = this.getOrderById(orderId)!;
    this.events.emit('order:updated', { order: updated });
    return updated;
  }

  submitOrderInstaPayReference(
    orderId: string,
    customerId: string,
    referenceCode: string,
    senderInfo = ''
  ): Order {
    const order = this.getOrderById(orderId);
    if (!order) {
      throw new Error('Order not found');
    }
    if (order.customerId !== customerId) {
      throw new Error('Access denied to this order');
    }
    if (order.paymentMethod !== 'instapay') {
      throw new Error('Order payment method is not InstaPay');
    }
    if (order.paymentStatus === 'paid') {
      return order;
    }

    const cleanRef = referenceCode.trim().toUpperCase();
    if (cleanRef.length < 4) {
      throw new Error('Valid InstaPay transfer reference code is required');
    }

    const now = new Date().toISOString();
    let autoVerified = false;

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const usedElsewhere = this.db
        .prepare(
          "SELECT id FROM orders WHERE payment_reference = ? AND id != ? AND payment_status = 'paid'"
        )
        .get(cleanRef, orderId);
      if (usedElsewhere) {
        throw new Error('This InstaPay reference code has already been used for another order');
      }

      const receipt = this.db
        .prepare(
          "SELECT id FROM instapay_receipts WHERE reference_code = ? AND status = 'unmatched' AND ABS(amount - ?) < 0.01"
        )
        .get(cleanRef, order.total) as { id: string } | undefined;

      const nextPaymentStatus: OrderPaymentStatus = receipt
        ? 'paid'
        : 'pending_verification';
      if (receipt) {
        autoVerified = true;
        this.db
          .prepare("UPDATE instapay_receipts SET status = 'matched', matched_target = ? WHERE id = ?")
          .run(orderId, receipt.id);
      }

      const nextTimeline = [
        ...order.timeline,
        {
          status: order.status,
          timestamp: now,
          noteAr: autoVerified
            ? `تم التحقق وتأكيد الدفع عبر إنستا باي تلقائياً (مرجع ${cleanRef})`
            : `تم إرسال مرجع تحويل إنستا باي (${cleanRef}) بانتظار التأكيد`,
          noteEn: autoVerified
            ? `InstaPay payment auto-verified (Ref ${cleanRef})`
            : `InstaPay transfer reference (${cleanRef}) submitted for confirmation`,
        },
      ];

      this.db
        .prepare(`
          UPDATE orders
          SET payment_status = ?,
              payment_reference = ?,
              instapay_sender = ?,
              timeline_json = ?,
              updated_at = ?
          WHERE id = ?
        `)
        .run(
          nextPaymentStatus,
          cleanRef,
          senderInfo.trim() || order.instapaySender || null,
          JSON.stringify(nextTimeline),
          now,
          orderId
        );
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    this.notificationsService?.notify(customerId, {
      titleAr: autoVerified
        ? 'تم تأكيد دفع طلبك عبر إنستا باي ✅'
        : 'تم استلام مرجع تحويل إنستا باي ⏳',
      titleEn: autoVerified
        ? 'InstaPay Payment Confirmed ✅'
        : 'InstaPay Reference Received ⏳',
      bodyAr: autoVerified
        ? `تم تأكيد دفع الطلب ${orderId} بمبلغ ${order.total} ج.م.`
        : `جاري تأكيد تحويل ${order.total} ج.م للطلب ${orderId} (مرجع ${cleanRef}).`,
      bodyEn: autoVerified
        ? `Payment of ${order.total} EGP for order ${orderId} is confirmed.`
        : `Verifying InstaPay transfer (${cleanRef}) for order ${orderId}.`,
      kind: 'order',
      orderId,
    });

    const updated = this.getOrderById(orderId)!;
    this.events.emit('order:updated', { order: updated });
    return updated;
  }

  updateOrderPaymentStatus(
    orderId: string,
    paymentStatus: 'paid' | 'unpaid' | 'refunded',
    adminNote = ''
  ): Order {
    const order = this.getOrderById(orderId);
    if (!order) {
      throw new Error('Order not found');
    }

    const now = new Date().toISOString();
    const nextTimeline = [
      ...order.timeline,
      {
        status: order.status,
        timestamp: now,
        noteAr:
          paymentStatus === 'paid'
            ? `تم تأكيد استلام الدفع (${order.paymentMethod}${order.paymentReference ? ` • ${order.paymentReference}` : ''})`
            : paymentStatus === 'refunded'
            ? 'تم استرداد المبلغ المدفوع للعميل'
            : `تعذّر تأكيد التحويل (${adminNote || 'تحقق من المرجع'})`,
        noteEn:
          paymentStatus === 'paid'
            ? `Payment verified (${order.paymentMethod})`
            : paymentStatus === 'refunded'
            ? 'Order payment refunded'
            : `Payment unconfirmed (${adminNote || 'check reference'})`,
      },
    ];

    this.db
      .prepare(`
        UPDATE orders
        SET payment_status = ?, timeline_json = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(paymentStatus, JSON.stringify(nextTimeline), now, orderId);

    this.notificationsService?.notify(order.customerId, {
      titleAr:
        paymentStatus === 'paid'
          ? 'تم تأكيد الدفع عبر إنستا باي ✅'
          : paymentStatus === 'refunded'
          ? 'تم رد مبلغ الطلب 💸'
          : 'ملاحظة على دفع الطلب ⚠️',
      titleEn:
        paymentStatus === 'paid'
          ? 'InstaPay Payment Confirmed ✅'
          : paymentStatus === 'refunded'
          ? 'Order Refunded 💸'
          : 'Payment Verification Issue ⚠️',
      bodyAr:
        paymentStatus === 'paid'
          ? `تم اعتماد دفع الطلب ${orderId} بنجاح.`
          : adminNote || `تحديث حالة الدفع للطلب ${orderId}: ${paymentStatus}`,
      bodyEn:
        paymentStatus === 'paid'
          ? `Payment for order ${orderId} has been confirmed.`
          : adminNote || `Order ${orderId} payment status: ${paymentStatus}`,
      kind: 'order',
      orderId,
    });

    const updated = this.getOrderById(orderId)!;
    this.events.emit('order:updated', { order: updated });
    return updated;
  }

  notifyInstaPayAutoPaid(orderId: string, referenceCode: string): Order | null {
    const order = this.getOrderById(orderId);
    if (!order) return null;

    const now = new Date().toISOString();
    const nextTimeline = [
      ...order.timeline,
      {
        status: order.status,
        timestamp: now,
        noteAr: `تم تأكيد الدفع تلقائياً عبر Webhook إنستا باي (${referenceCode})`,
        noteEn: `Auto-confirmed via InstaPay webhook (${referenceCode})`,
      },
    ];
    this.db
      .prepare('UPDATE orders SET timeline_json = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(nextTimeline), now, orderId);

    this.notificationsService?.notify(order.customerId, {
      titleAr: 'تم تأكيد دفع إنستا باي تلقائياً ✅',
      titleEn: 'InstaPay Auto-Confirmed ✅',
      bodyAr: `تم تأكيد استلام ${order.total} ج.م لطلبك ${orderId} تلقائياً.`,
      bodyEn: `Received ${order.total} EGP via InstaPay for order ${orderId}.`,
      kind: 'order',
      orderId,
    });

    const updated = this.getOrderById(orderId)!;
    this.events.emit('order:updated', { order: updated });
    return updated;
  }
}
