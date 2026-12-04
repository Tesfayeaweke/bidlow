import crypto from 'crypto';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { HowlowAppContext } from '../../backend/src/app';
import { createCleanTestApp, registerVerifiedPlayer } from '../helpers/testHarness';

function signWebhook(secret: string, bodyObj: Record<string, unknown>): {
  raw: string;
  sig: string;
} {
  const raw = JSON.stringify(bodyObj);
  const sig = crypto.createHmac('sha256', secret).update(raw, 'utf8').digest('hex');
  return { raw, sig };
}

describe('PostgreSQL Financial Ledger ACID & Ethiopian Payment Webhooks', () => {
  let ctx: HowlowAppContext;
  let baseUrl: string;

  before(async () => {
    ctx = await createCleanTestApp();
    await new Promise<void>((resolve) => {
      ctx.server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = ctx.server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => ctx.server.close(() => resolve()));
    await ctx.shutdown();
  });

  it('prevents negative balances under 10 parallel bid debits when balance covers only 1 bid', async () => {
    const player = await registerVerifiedPlayer(ctx, '0941000001', 'Race Player');
    await ctx.walletService.creditWallet({
      userId: player.user.id,
      amountCanonical: '5.00',
      type: 'topup',
      idempotencyKey: `race-seed:${player.user.id}`,
    });

    const auction = await ctx.auctionService.createAuction({
      title: 'Race Guard Item',
      description: 'Balance race protection',
      category: 'Phones',
      prizeImageUrl: '/images/galaxy-s24.jpg',
      prizeValue: '85000.00',
      bidFee: '5.00',
      minBid: '0.01',
      maxBid: '50.00',
      durationMinutes: 30,
    });

    const responses = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        fetch(`${baseUrl}/api/v1/bids`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${player.token}`,
          },
          body: JSON.stringify({ auctionId: auction.id, amount: `1.${String(idx + 10)}` }),
        })
      )
    );

    const statuses = responses.map((r) => r.status);
    assert.equal(statuses.filter((s) => s === 201).length, 1);
    assert.equal(statuses.filter((s) => s === 400).length, 9);

    const finalBal = await ctx.walletService.getBalance(player.user.id);
    assert.equal(finalBal, '0.00');

    const sumRes = await ctx.pool.query<{ ledger_sum: string }>(
      'SELECT COALESCE(SUM(amount), 0)::numeric(12,2)::text AS ledger_sum FROM credit_transactions WHERE user_id = $1',
      [player.user.id]
    );
    assert.equal(sumRes.rows[0].ledger_sum, '0.00');
  });

  it('enforces append-only immutability on credit_transactions at DB trigger level', async () => {
    const player = await registerVerifiedPlayer(ctx, '0941000002', 'Immutable Check');
    await ctx.walletService.creditWallet({
      userId: player.user.id,
      amountCanonical: '25.00',
      type: 'topup',
      idempotencyKey: `immut-seed:${player.user.id}`,
    });

    await assert.rejects(
      () =>
        ctx.pool.query('UPDATE credit_transactions SET amount = 999.00 WHERE user_id = $1', [
          player.user.id,
        ]),
      /immutable append-only ledger/
    );

    await assert.rejects(
      () => ctx.pool.query('DELETE FROM credit_transactions WHERE user_id = $1', [player.user.id]),
      /immutable append-only ledger/
    );
  });

  it('verifies Ethiopian webhook HMAC + server verification and rejects 5x replay double-credits', async () => {
    const player = await registerVerifiedPlayer(ctx, '0941000003', 'Chapa User');

    const initRes = await fetch(`${baseUrl}/api/v1/wallet/topup/initiate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${player.token}`,
      },
      body: JSON.stringify({ amount: '100.00', paymentMethod: 'cbebirr' }),
    });

    assert.equal(initRes.status, 201);
    const { txRef, provider } = (await initRes.json()) as { txRef: string; provider: string };
    assert.equal(provider, 'chapa');

    const payload = {
      tx_ref: txRef,
      gateway_tx_id: `gw_${txRef}`,
      amount: '100.00',
      currency: 'ETB',
      status: 'success',
    };

    const badSigRes = await fetch(`${baseUrl}/api/v1/webhooks/chapa`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Chapa-Signature': '0'.repeat(64),
      },
      body: JSON.stringify(payload),
    });
    assert.equal(badSigRes.status, 401);
    assert.equal(await ctx.walletService.getBalance(player.user.id), '0.00');

    ctx.paymentService.markSandboxSuccess(txRef, '50.00', 'ETB');
    const { raw, sig } = signWebhook('test-chapa-webhook-hmac-secret', payload);
    const mismatchRes = await fetch(`${baseUrl}/api/v1/webhooks/chapa`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Chapa-Signature': sig,
      },
      body: raw,
    });
    assert.equal(mismatchRes.status, 400);
    assert.equal(await ctx.walletService.getBalance(player.user.id), '0.00');

    ctx.paymentService.markSandboxSuccess(txRef, '100.00', 'ETB');
    const firstOk = await fetch(`${baseUrl}/api/v1/webhooks/chapa`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Chapa-Signature': sig,
      },
      body: raw,
    });
    assert.equal(firstOk.status, 200);
    const firstJson = (await firstOk.json()) as { credited: boolean };
    assert.equal(firstJson.credited, true);
    assert.equal(await ctx.walletService.getBalance(player.user.id), '100.00');

    for (let retry = 0; retry < 5; retry++) {
      const replay = await fetch(`${baseUrl}/api/v1/webhooks/chapa`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Chapa-Signature': sig,
        },
        body: raw,
      });
      assert.equal(replay.status, 200);
      const replayJson = (await replay.json()) as { credited: boolean; alreadyProcessed: boolean };
      assert.equal(replayJson.credited, false);
      assert.equal(replayJson.alreadyProcessed, true);
    }

    assert.equal(await ctx.walletService.getBalance(player.user.id), '100.00');
  });

  it('refunds cancelled auctions idempotently using deterministic per-bid keys', async () => {
    const p1 = await registerVerifiedPlayer(ctx, '0941000004', 'Refund User');
    await ctx.walletService.creditWallet({
      userId: p1.user.id,
      amountCanonical: '20.00',
      type: 'topup',
      idempotencyKey: `refund-seed:${p1.user.id}`,
    });

    const auction = await ctx.auctionService.createAuction({
      title: 'Cancelled Prize',
      description: 'Refund check',
      category: 'General',
      prizeImageUrl: '/images/galaxy-s24.jpg',
      prizeValue: '5000.00',
      bidFee: '5.00',
      minBid: '0.01',
      maxBid: '10.00',
      durationMinutes: 15,
    });

    await ctx.biddingService.placeBid({ userId: p1.user.id, auctionId: auction.id, amount: '2.50' });
    await ctx.biddingService.placeBid({ userId: p1.user.id, auctionId: auction.id, amount: '3.50' });
    assert.equal(await ctx.walletService.getBalance(p1.user.id), '10.00');

    const cancel1 = await ctx.closeService.cancelAndRefundAuction(auction.id);
    assert.equal(cancel1.refundedCount, 2);
    assert.equal(await ctx.walletService.getBalance(p1.user.id), '20.00');

    const cancel2 = await ctx.closeService.cancelAndRefundAuction(auction.id);
    assert.equal(cancel2.refundedCount, 0);
    assert.equal(await ctx.walletService.getBalance(p1.user.id), '20.00');
  });
});
