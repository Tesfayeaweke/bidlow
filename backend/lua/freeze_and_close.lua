-- Atomic auction freeze and bid-count snapshot script
--
-- KEYS[1] = auction:{auctionId}:frozen
-- KEYS[2] = auction:{auctionId}:bids
-- KEYS[3] = auction:{auctionId}:total_bids
-- KEYS[4] = auction:{auctionId}:participants
--
-- ARGV[1] = frozenMarker (e.g. UTC epoch ms string)

redis.call('SET', KEYS[1], ARGV[1])
local bidCounts = redis.call('HGETALL', KEYS[2])
local totalBids = tonumber(redis.call('GET', KEYS[3]) or '0')
local totalParticipants = tonumber(redis.call('GET', KEYS[4]) or '0')

return {1, totalBids, totalParticipants, bidCounts}
