import fs from 'fs';
import path from 'path';
import Redis from 'ioredis';

const DEFAULT_LUA_DIR = path.resolve(__dirname, '../../lua');

export function auctionKeys(auctionId: string, userId?: string) {
  const tag = `{${auctionId}}`;
  return {
    frozen: `auction:${tag}:frozen`,
    bids: `auction:${tag}:bids`,
    participants: `auction:${tag}:participants`,
    totalBids: `auction:${tag}:total_bids`,
    firstOwner: `auction:${tag}:first_owner`,
    stream: `auction:${tag}:stream`,
    warmed: `auction:${tag}:warmed`,
    userBids: userId ? `auction:${tag}:user:${userId}` : '',
  };
}

export type PlaceBidLuaResult =
  | { ok: true; count: number; totalBids: number; totalParticipants: number; displacedOwner: string }
  | { ok: false; code: -1 | -2; reason: 'AUCTION_CLOSED' | 'DUPLICATE_BY_SELF' };

export interface FreezeAndCloseResult {
  totalBids: number;
  totalParticipants: number;
  bidCounts: Record<string, number>;
}

export class BiddingLuaScripts {
  private readonly placeBidSource: string;
  private readonly freezeCloseSource: string;
  private placeBidSha: string | null = null;
  private freezeCloseSha: string | null = null;

  constructor(private readonly redis: Redis, luaDir: string = DEFAULT_LUA_DIR) {
    this.placeBidSource = fs.readFileSync(path.join(luaDir, 'place_bid.lua'), 'utf8');
    this.freezeCloseSource = fs.readFileSync(path.join(luaDir, 'freeze_and_close.lua'), 'utf8');
  }

  async loadAll(): Promise<void> {
    this.placeBidSha = (await this.redis.script('LOAD', this.placeBidSource)) as string;
    this.freezeCloseSha = (await this.redis.script('LOAD', this.freezeCloseSource)) as string;
  }

  private async evalScript(
    shaField: 'placeBidSha' | 'freezeCloseSha',
    source: string,
    numKeys: number,
    args: (string | number)[]
  ): Promise<unknown> {
    if (!this[shaField]) {
      this[shaField] = (await this.redis.script('LOAD', source)) as string;
    }
    try {
      return await this.redis.evalsha(this[shaField]!, numKeys, ...args);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('NOSCRIPT')) {
        this[shaField] = (await this.redis.script('LOAD', source)) as string;
        return await this.redis.evalsha(this[shaField]!, numKeys, ...args);
      }
      throw err;
    }
  }

  async placeBid(params: {
    auctionId: string;
    userId: string;
    canonicalAmount: string;
    nowEpochMs: number;
    endsAtEpochMs: number;
    bidId: string;
    feePaidCanonical: string;
    placedAtIso: string;
  }): Promise<PlaceBidLuaResult> {
    const keys = auctionKeys(params.auctionId, params.userId);
    const raw = (await this.evalScript('placeBidSha', this.placeBidSource, 7, [
      keys.frozen,
      keys.bids,
      keys.userBids,
      keys.participants,
      keys.totalBids,
      keys.firstOwner,
      keys.stream,
      params.canonicalAmount,
      params.userId,
      String(params.nowEpochMs),
      String(params.endsAtEpochMs),
      params.bidId,
      params.auctionId,
      params.feePaidCanonical,
      params.placedAtIso,
    ])) as [number, string, number?, number?, string?];

    const code = Number(raw[0]);
    if (code === -1) {
      return { ok: false, code: -1, reason: 'AUCTION_CLOSED' };
    }
    if (code === -2) {
      return { ok: false, code: -2, reason: 'DUPLICATE_BY_SELF' };
    }
    return {
      ok: true,
      count: code,
      totalBids: Number(raw[2] ?? 0),
      totalParticipants: Number(raw[3] ?? 0),
      displacedOwner: String(raw[4] ?? ''),
    };
  }

  async freezeAndClose(auctionId: string, markerEpochMs: number): Promise<FreezeAndCloseResult> {
    const keys = auctionKeys(auctionId);
    const raw = (await this.evalScript('freezeCloseSha', this.freezeCloseSource, 4, [
      keys.frozen,
      keys.bids,
      keys.totalBids,
      keys.participants,
      String(markerEpochMs),
    ])) as [number, number, number, string[]];

    const flat = raw[3] ?? [];
    const bidCounts: Record<string, number> = {};
    for (let i = 0; i < flat.length; i += 2) {
      bidCounts[flat[i]] = Number(flat[i + 1]);
    }
    return {
      totalBids: Number(raw[1] ?? 0),
      totalParticipants: Number(raw[2] ?? 0),
      bidCounts,
    };
  }
}
