-- Atomic Lowest-Unique-Bid placement script for HOWLOW
--
-- KEYS[1] = auction:{auctionId}:frozen
-- KEYS[2] = auction:{auctionId}:bids
-- KEYS[3] = auction:{auctionId}:user:{userId}
-- KEYS[4] = auction:{auctionId}:participants
-- KEYS[5] = auction:{auctionId}:total_bids
-- KEYS[6] = auction:{auctionId}:first_owner (optional; tracks userId for count==1 displacement notice)
-- KEYS[7] = auction:{auctionId}:stream      (optional; durable Redis Stream for PG async writer)
--
-- ARGV[1] = canonicalAmount (strict 2-decimal string, e.g. "3.17")
-- ARGV[2] = userId (UUID)
-- ARGV[3] = nowEpochMs (server UTC milliseconds)
-- ARGV[4] = endsAtEpochMs (auction close UTC milliseconds)
-- ARGV[5] = bidId (UUID, used when KEYS[7] is provided)
-- ARGV[6] = auctionId (UUID, used when KEYS[7] is provided)
-- ARGV[7] = feePaidCanonical (strict 2-decimal string, used when KEYS[7] is provided)
-- ARGV[8] = placedAtIso (UTC ISO-8601 timestamp, used when KEYS[7] is provided)

if redis.call('EXISTS', KEYS[1]) == 1 then
  return {-1, 'AUCTION_CLOSED'}
end

local nowMs = tonumber(ARGV[3])
local endsAtMs = tonumber(ARGV[4])
if not nowMs or not endsAtMs or nowMs >= endsAtMs then
  return {-1, 'AUCTION_CLOSED'}
end

if redis.call('SISMEMBER', KEYS[3], ARGV[1]) == 1 then
  return {-2, 'DUPLICATE_BY_SELF'}
end

local count = redis.call('HINCRBY', KEYS[2], ARGV[1], 1)
redis.call('SADD', KEYS[3], ARGV[1])
local totalBids = redis.call('INCR', KEYS[5])

local userBidCount = redis.call('SCARD', KEYS[3])
local totalParticipants
if userBidCount == 1 then
  totalParticipants = redis.call('INCR', KEYS[4])
else
  totalParticipants = tonumber(redis.call('GET', KEYS[4]) or '0')
end

local displacedOwner = ''
if KEYS[6] and KEYS[6] ~= '' then
  if count == 1 then
    redis.call('HSET', KEYS[6], ARGV[1], ARGV[2])
  elseif count == 2 then
    local prev = redis.call('HGET', KEYS[6], ARGV[1])
    if prev then
      displacedOwner = prev
      redis.call('HDEL', KEYS[6], ARGV[1])
    end
  end
end

if KEYS[7] and KEYS[7] ~= '' and ARGV[5] and ARGV[5] ~= '' then
  redis.call(
    'XADD', KEYS[7], '*',
    'bidId', ARGV[5],
    'auctionId', ARGV[6],
    'userId', ARGV[2],
    'amount', ARGV[1],
    'feePaid', ARGV[7],
    'isUnique', count == 1 and '1' or '0',
    'placedAt', ARGV[8]
  )
end

return {count, 'OK', totalBids, totalParticipants, displacedOwner}
