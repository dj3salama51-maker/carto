import { EventEmitter } from 'node:events';
import type {
  DriverProfile,
  Order,
  OrderMessage,
  UserPreferences,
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
}

/**
 * In-process typed EventBus for Phase 1 Modular Monolith.
 * Phase 2 scaling: swap implementation with Redis Pub/Sub or Kafka adapter
 * without changing module services.
 */
export class EventBus {
  private emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(50);
  }

  emit<K extends keyof CartoEvents>(event: K, payload: CartoEvents[K]): void {
    this.emitter.emit(event, payload);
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
