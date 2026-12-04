import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { HowlowAppContext } from '../../backend/src/app';
import { auctionKeys } from '../../backend/src/redis/scripts';
import { computeAuditHash, maskPhone } from '../../backend/src/utils/privacy';
import { createCleanTestApp, registerVerifiedPlayer } from '../helpers/testHarness';

describe('Redis Lua Concurrency, Freeze & Secrecy Guarantees', () => {
  let ctx: HowlowAppContext;
  let baseUrl: string;
  let wsBaseUrl: string;

  before(async () => {
    ctx = await createCleanTestApp();
    await new Promise<void>((resolve) => {
      ctx.server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = ctx.server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
    wsBaseUrl = `ws://127.0.0.1:${addr.port}/ws`;
  });

  after(async () => {
    await new Promise<void>((resolve) => ctx.server.close(() => resolve()));
    await ctx.shutdown();
  });

  it('guarantees strictly 1 UNIQUE and 99 TAKEN out of 100 simultaneous bids on "3.17"', async () => {
    const auction = await ctx.auctionService.createAuction({
      title: 'Stress Test Galaxy S24',
      description: '100-concurrency test item',
      category: 'Phones',
      prizeImageUrl: '/images/galaxy-s24.jpg',
      prizeValue: '85000.00',
      bidFee: '5.00',
      minBid: '0.01',
      maxBid: '50.00',
      durationMinutes: 30,
    });

    const players: { id: string; phone: string; token: string }[] = [];
    for (let i = 0; i < 100; i++) {
      const phone = `0911${String(100000 + i).slice(-6)}`;
      const reg = await registerVerifiedPlayer(ctx, phone, `Player ${i}`);
      await ctx.walletService.creditWallet({
        userId: reg.user.id,
        amountCanonical: '100.00',
        type: 'topup',
        idempotencyKey: `seed-topup:${reg.user.id}`,
      });
      players.push({ id: reg.user.id, phone, token: reg.token });
    }

    const results = await Promise.all(
      players.map((p) =>
        ctx.biddingService.placeBid({
          userId: p.id,
          auctionId: auction.id,
          amount: '3.17',
          requestIdempotencyKey: `stress-${p.id}`,
        })
      )
    );

    const uniqueWinners = results.filter((r) => r.bid.status === 'UNIQUE');
    const takenCallers = results.filter((r) => r.bid.status === 'TAKEN');

    assert.equal(uniqueWinners.length, 1);
    assert.equal(takenCallers.length, 99);

    const keys = auctionKeys(auction.id);
    assert.equal(await ctx.redis.hget(keys.bids, '3.17'), '100');
    assert.equal(await ctx.redis.get(keys.totalBids), '100');
    assert.equal(await ctx.redis.get(keys.participants), '100');

    // Duplicate self-bid check: must reject and leave net balance untouched at 95.00
    await assert.rejects(
      () =>
        ctx.biddingService.placeBid({
          userId: players[0].id,
          auctionId: auction.id,
          amount: '3.17',
        }),
      { statusCode: 409, code: 'DUPLICATE_BY_SELF' }
    );

    const balAfterDup = await ctx.walletService.getBalance(players[0].id);
    assert.equal(balAfterDup, '95.00');

    // Add one genuinely unique lower bid "2.05" from player 1 and close atomically
    await ctx.biddingService.placeBid({
      userId: players[1].id,
      auctionId: auction.id,
      amount: '2.05',
    });

    const closeRes = await ctx.closeService.closeAuction(auction.id);
    assert.equal(closeRes.winningBid, '2.05');
    assert.equal(closeRes.winnerUserId, players[1].id);
    assert.equal(closeRes.totalBids, 101);
    assert.equal(closeRes.totalRevenue, '505.00');

    // Post-freeze bid must be rejected by Redis Lua and leave balance unchanged (0 net charge)
    await assert.rejects(
      () =>
        ctx.biddingService.placeBid({
          userId: players[2].id,
          auctionId: auction.id,
          amount: '1.01',
        }),
      { statusCode: 400, code: 'AUCTION_CLOSED' }
    );
    assert.equal(await ctx.walletService.getBalance(players[2].id), '95.00');

    // Verify public audit hash reproducibility and phone masking
    const audit = await ctx.closeService.getPublicAudit(auction.id);
    assert.equal(audit.winnerMaskedPhone, maskPhone(players[1].phone));
    const recomputedHash = computeAuditHash(auction.id, audit.entries);
    assert.equal(audit.auditHash, recomputedHash);
    for (const entry of audit.entries) {
      assert.match(entry.maskedPhone, /^\d{4}\*\*\*\*\d{2}$/);
    }
  });

  it('handles zero-bid and all-duplicate auctions with NULL winners', async () => {
    const emptyAuction = await ctx.auctionService.createAuction({
      title: 'Zero Bid Item',
      description: 'No bids placed',
      category: 'General',
      prizeImageUrl: '/images/galaxy-s24.jpg',
      prizeValue: '1000.00',
      bidFee: '5.00',
      minBid: '0.01',
      maxBid: '10.00',
      durationMinutes: 10,
    });
    const emptyResult = await ctx.closeService.closeAuction(emptyAuction.id);
    assert.equal(emptyResult.winnerUserId, null);
    assert.equal(emptyResult.winningBid, null);
    assert.equal(emptyResult.totalBids, 0);

    const dupAuction = await ctx.auctionService.createAuction({
      title: 'All Duplicate Item',
      description: 'Every bid duplicated',
      category: 'Laptops',
      prizeImageUrl: '/images/macbook-air.jpg',
      prizeValue: '120000.00',
      bidFee: '10.00',
      minBid: '0.01',
      maxBid: '10.00',
      durationMinutes: 10,
    });
    const p1 = await registerVerifiedPlayer(ctx, '0921000001', 'Selam');
    const p2 = await registerVerifiedPlayer(ctx, '0921000002', 'Dawit');
    for (const uid of [p1.user.id, p2.user.id]) {
      await ctx.walletService.creditWallet({
        userId: uid,
        amountCanonical: '50.00',
        type: 'topup',
        idempotencyKey: `dup-seed:${uid}`,
      });
    }
    await ctx.biddingService.placeBid({ userId: p1.user.id, auctionId: dupAuction.id, amount: '1.25' });
    await ctx.biddingService.placeBid({ userId: p2.user.id, auctionId: dupAuction.id, amount: '1.25' });

    const dupResult = await ctx.closeService.closeAuction(dupAuction.id);
    assert.equal(dupResult.winnerUserId, null);
    assert.equal(dupResult.winningBid, null);
    assert.equal(dupResult.uniqueBidsCount, 0);
    assert.equal(dupResult.totalRevenue, '20.00');
  });

  it('delivers private UNIQUE->TAKEN WebSocket notifications without cross-user bid leakage', async () => {
    const auction = await ctx.auctionService.createAuction({
      title: 'WS Secrecy Bajaj',
      description: 'WebSocket privacy test',
      category: 'Vehicles',
      prizeImageUrl: '/images/bajaj-re.jpg',
      prizeValue: '450000.00',
      bidFee: '15.00',
      minBid: '0.01',
      maxBid: '200.00',
      durationMinutes: 30,
    });

    const u1 = await registerVerifiedPlayer(ctx, '0931000001', 'User One');
    const u2 = await registerVerifiedPlayer(ctx, '0931000002', 'User Two');
    const watcher = await registerVerifiedPlayer(ctx, '0931000003', 'Watcher');

    for (const uid of [u1.user.id, u2.user.id]) {
      await ctx.walletService.creditWallet({
        userId: uid,
        amountCanonical: '50.00',
        type: 'topup',
        idempotencyKey: `ws-seed:${uid}`,
      });
    }

    const u1Messages: Record<string, unknown>[] = [];
    const watcherMessages: Record<string, unknown>[] = [];

    const ws1 = new WebSocket(`${wsBaseUrl}?token=${u1.token}`);
    const wsWatcher = new WebSocket(`${wsBaseUrl}?token=${watcher.token}`);

    await Promise.all([
      new Promise<void>((resolve) => ws1.on('open', () => resolve())),
      new Promise<void>((resolve) => wsWatcher.on('open', () => resolve())),
    ]);

    ws1.on('message', (d) => u1Messages.push(JSON.parse(d.toString())));
    wsWatcher.on('message', (d) => watcherMessages.push(JSON.parse(d.toString())));
    wsWatcher.send(JSON.stringify({ action: 'subscribe', auctionId: auction.id }));
    await new Promise((r) => setTimeout(r, 80));

    await ctx.biddingService.placeBid({ userId: u1.user.id, auctionId: auction.id, amount: '7.77' });
    await ctx.biddingService.placeBid({ userId: u2.user.id, auctionId: auction.id, amount: '7.77' });
    await new Promise((r) => setTimeout(r, 150));

    ws1.close();
    wsWatcher.close();

    const displaced = u1Messages.find((m) => m.type === 'BID_STATUS_CHANGED');
    assert.ok(displaced);
    assert.equal(displaced.auctionId, auction.id);
    assert.equal(displaced.amount, '7.77');
    assert.equal(displaced.status, 'TAKEN');

    assert.ok(watcherMessages.length >= 2);
    for (const msg of watcherMessages) {
      assert.equal(msg.type, 'AUCTION_STATS');
      assert.ok(!JSON.stringify(msg).includes('7.77'));
    }

    const auditRes = await fetch(`${baseUrl}/api/v1/auctions/${auction.id}/audit`);
    assert.equal(auditRes.status, 409);
  });
});
