import type { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import { verifyToken, type AuthTokenPayload } from '../core/auth.js';
import { config } from '../core/config.js';
import type { EventBus } from '../core/events.js';

export function attachSocketServer(
  httpServer: HttpServer,
  events: EventBus
): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: config.corsOrigin,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    },
  });

  // Authenticate every WebSocket connection with JWT before allowing room access
  io.use((socket, next) => {
    const rawAuth =
      typeof socket.handshake.auth?.token === 'string'
        ? socket.handshake.auth.token
        : typeof socket.handshake.headers.authorization === 'string' &&
          socket.handshake.headers.authorization.startsWith('Bearer ')
        ? socket.handshake.headers.authorization.slice(7).trim()
        : '';

    if (!rawAuth) {
      next(new Error('Authentication required'));
      return;
    }

    try {
      const payload = verifyToken(rawAuth);
      socket.data.auth = payload;
      next();
    } catch {
      next(new Error('Invalid or expired token'));
    }
  });

  io.on('connection', (socket) => {
    const auth = socket.data.auth as AuthTokenPayload | undefined;
    if (!auth) {
      socket.disconnect(true);
      return;
    }

    socket.join(`user:${auth.userId}`);

    if (auth.role === 'customer') {
      socket.join(`customer:${auth.userId}`);
    } else if (auth.role === 'driver') {
      socket.join(`driver:${auth.userId}`);
    } else if (auth.role === 'merchant' && auth.storeId) {
      socket.join(`merchant:${auth.storeId}`);
    } else if (auth.role === 'admin') {
      socket.join('admin');
    }

    socket.on('join:customer', (customerId: string) => {
      if (auth.role === 'admin' || (auth.role === 'customer' && customerId === auth.userId)) {
        socket.join(`customer:${customerId}`);
      }
    });

    socket.on('join:driver', (driverId: string) => {
      if (auth.role === 'admin' || (auth.role === 'driver' && driverId === auth.userId)) {
        socket.join(`driver:${driverId}`);
      }
    });

    socket.on('join:merchant', (storeId: string) => {
      if (auth.role === 'admin' || (auth.role === 'merchant' && storeId === auth.storeId)) {
        socket.join(`merchant:${storeId}`);
      }
    });

    socket.on('join:order', (orderId: string) => {
      if (orderId) socket.join(`order:${orderId}`);
    });

    socket.on('join:admin', () => {
      if (auth.role === 'admin') {
        socket.join('admin');
      }
    });
  });

  events.on('order:created', ({ order }) => {
    io.to('admin').emit('order:created', order);
    io.to(`customer:${order.customerId}`).emit('order:created', order);
    io.to(`merchant:${order.storeId}`).emit('order:created', order);
  });

  events.on('order:assigned', ({ order, driverId, previousDriverId }) => {
    io.to(`driver:${driverId}`).emit('order:assigned', order);
    if (previousDriverId) {
      io.to(`driver:${previousDriverId}`).emit('order:unassigned', {
        orderId: order.id,
      });
    }
    io.to(`customer:${order.customerId}`).emit('order:updated', order);
    io.to(`merchant:${order.storeId}`).emit('order:updated', order);
    io.to(`order:${order.id}`).emit('order:updated', order);
    io.to('admin').emit('order:updated', order);
  });

  events.on('order:updated', ({ order }) => {
    io.to(`customer:${order.customerId}`).emit('order:updated', order);
    io.to(`merchant:${order.storeId}`).emit('order:updated', order);
    io.to(`order:${order.id}`).emit('order:updated', order);
    if (order.driverId) {
      io.to(`driver:${order.driverId}`).emit('order:updated', order);
    }
    io.to('admin').emit('order:updated', order);
  });

  events.on('order:message', ({ orderId, customerId, driverId, message }) => {
    io.to(`order:${orderId}`).emit('order:message', message);
    io.to(`customer:${customerId}`).emit('order:message', message);
    if (driverId) {
      io.to(`driver:${driverId}`).emit('order:message', message);
    }
    io.to('admin').emit('order:message', message);
  });

  events.on('driver:location', (payload) => {
    io.to('admin').emit('driver:location', payload);
    io.emit(`driver:location:${payload.driverId}`, payload);
  });

  events.on('driver:status', ({ driver }) => {
    io.to('admin').emit('driver:status', driver);
    io.to(`driver:${driver.userId}`).emit('driver:status', driver);
  });

  events.on('notification:new', ({ notification }) => {
    io.to(`user:${notification.userId}`).emit('notification:new', notification);
  });

  events.on('wallet:updated', ({ wallet }) => {
    io.to(`user:${wallet.userId}`).emit('wallet:updated', wallet);
  });

  events.on('zone:updated', (payload) => {
    io.emit('zone:updated', payload);
  });

  events.on('payout:updated', ({ payout }) => {
    io.to('admin').emit('payout:updated', payout);
    io.to(`driver:${payout.driverId}`).emit('payout:updated', payout);
  });

  events.on('topup:updated', ({ topup }) => {
    io.to('admin').emit('topup:updated', topup);
    io.to(`user:${topup.userId}`).emit('topup:updated', topup);
  });

  events.on('accounting:updated', (payload) => {
    io.to('admin').emit('accounting:updated', payload);
    io.to(`driver:${payload.driverId}`).emit('accounting:updated', payload);
  });

  return io;
}
