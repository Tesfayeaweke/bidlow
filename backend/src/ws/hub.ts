import http from 'http';
import jwt from 'jsonwebtoken';
import { WebSocketServer, WebSocket } from 'ws';
import { AppEnv } from '../config/env';

interface AuthedSocket extends WebSocket {
  userId?: string;
  subscribedAuctions: Set<string>;
}

export class RealtimeHub {
  private readonly wss: WebSocketServer;
  private readonly socketsByUser = new Map<string, Set<AuthedSocket>>();
  private readonly socketsByAuction = new Map<string, Set<AuthedSocket>>();

  constructor(server: http.Server, private readonly env: AppEnv) {
    this.wss = new WebSocketServer({ server, path: '/ws' });

    this.wss.on('connection', (rawWs, req) => {
      const ws = rawWs as AuthedSocket;
      ws.subscribedAuctions = new Set();

      const token = this.extractToken(req);
      if (!token) {
        ws.close(4401, 'Authentication required');
        return;
      }

      try {
        const decoded = jwt.verify(token, this.env.JWT_SECRET) as { sub?: string };
        if (!decoded?.sub) {
          ws.close(4401, 'Invalid token');
          return;
        }
        ws.userId = decoded.sub;
      } catch {
        ws.close(4401, 'Invalid or expired token');
        return;
      }

      let userSockets = this.socketsByUser.get(ws.userId);
      if (!userSockets) {
        userSockets = new Set();
        this.socketsByUser.set(ws.userId, userSockets);
      }
      userSockets.add(ws);

      ws.on('message', (data) => {
        try {
          const msg = JSON.parse(data.toString('utf8')) as { action?: string; auctionId?: string };
          if (msg.action === 'subscribe' && typeof msg.auctionId === 'string') {
            ws.subscribedAuctions.add(msg.auctionId);
            let room = this.socketsByAuction.get(msg.auctionId);
            if (!room) {
              room = new Set();
              this.socketsByAuction.set(msg.auctionId, room);
            }
            room.add(ws);
          } else if (msg.action === 'unsubscribe' && typeof msg.auctionId === 'string') {
            ws.subscribedAuctions.delete(msg.auctionId);
            this.socketsByAuction.get(msg.auctionId)?.delete(ws);
          }
        } catch {
          // Ignore malformed client control frames
        }
      });

      ws.on('close', () => {
        if (ws.userId) {
          const set = this.socketsByUser.get(ws.userId);
          set?.delete(ws);
          if (set && set.size === 0) {
            this.socketsByUser.delete(ws.userId);
          }
        }
        for (const auctionId of ws.subscribedAuctions) {
          const room = this.socketsByAuction.get(auctionId);
          room?.delete(ws);
          if (room && room.size === 0) {
            this.socketsByAuction.delete(auctionId);
          }
        }
      });
    });
  }

  private extractToken(req: http.IncomingMessage): string | null {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      return authHeader.slice('Bearer '.length).trim();
    }
    try {
      const parsed = new URL(req.url || '/', 'http://localhost');
      return parsed.searchParams.get('token');
    } catch {
      return null;
    }
  }

  /**
   * Sends a private notification strictly to the affected user (never broadcast to others).
   */
  notifyUser(userId: string, payload: Record<string, unknown>): void {
    const sockets = this.socketsByUser.get(userId);
    if (!sockets) return;
    const body = JSON.stringify(payload);
    for (const ws of sockets) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(body);
      }
    }
  }

  /**
   * Broadcasts aggregate-only auction statistics (zero bid amounts or user IDs).
   */
  broadcastAuctionStats(auctionId: string, totalBids: number, totalParticipants: number): void {
    const room = this.socketsByAuction.get(auctionId);
    if (!room) return;
    const body = JSON.stringify({
      type: 'AUCTION_STATS',
      auctionId,
      totalBids,
      totalParticipants,
    });
    for (const ws of room) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(body);
      }
    }
  }

  broadcastAuctionClosed(auctionId: string, winningBid: string | null): void {
    const room = this.socketsByAuction.get(auctionId);
    if (!room) return;
    const body = JSON.stringify({
      type: 'AUCTION_CLOSED',
      auctionId,
      winningBid,
    });
    for (const ws of room) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(body);
      }
    }
  }

  close(): void {
    this.wss.close();
  }
}
