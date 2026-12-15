import { EventEmitter } from 'node:events';
import type {
  AppNotification,
  DeliveryZone,
  DriverPayout,
  DriverProfile,
  DriverSettlement,
  Order,
  OrderMessage,
  UserPreferences,
  WalletSummary,
  WalletTopUpRequest,
} from '@carto/shared';

export interface CartoEvents {
  'order:created': { order: Order };
  'order:assigned': { order: Order; driverId: string; previousDriverId?: string | null };
  'order:updated': { order: Order };
  'order:message': {
    orderId: string;
    customerId: string;
    driverId: string | null;
    message: OrderMessage;
  };
  'driver:location': {
    driverId: string;
    lat: number;
    lng: number;
    heading: number;
    speedKmh: number;
    updatedAt: string;
  };
  'driver:status': { driver: DriverProfile };
  'preferences:updated': { preferences: UserPreferences };
  'notification:new': { notification: AppNotification };
  'wallet:updated': { wallet: WalletSummary };
  'zone:updated': { zone: DeliveryZone | null; deletedZoneId?: string };
  'payout:updated': { payout: DriverPayout };
  'topup:updated': { topup: WalletTopUpRequest };
  'accounting:updated': { driverId: string; settlement?: DriverSettlement };
}

export type ExternalEventPublisher = <K extends keyof CartoEvents>(
  event: K,
  payload: CartoEvents[K]
) => void;

/**
 * Typed EventBus with optional external Pub/Sub bridge (Redis/Kafka adapter ready).
 */
export class EventBus {
  private emitter = new EventEmitter();
  private externalPublisher: ExternalEventPublisher | null = null;

  constructor() {
    this.emitter.setMaxListeners(100);
  }

  setExternalPublisher(publisher: ExternalEventPublisher | null): void {
    this.externalPublisher = publisher;
  }

  emit<K extends keyof CartoEvents>(event: K, payload: CartoEvents[K]): void {
    this.emitter.emit(event, payload);
    this.externalPublisher?.(event, payload);
  }

  on<K extends keyof CartoEvents>(
    event: K,
    listener: (payload: CartoEvents[K]) => void
  ): () => void {
    this.emitter.on(event, listener);
    return () => {
      this.emitter.off(event, listener);
    };
  }
}
