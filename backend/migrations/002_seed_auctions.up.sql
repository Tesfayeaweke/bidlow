BEGIN;

INSERT INTO auctions (
    id,
    title,
    description,
    category,
    prize_image_url,
    prize_value,
    bid_fee,
    min_bid,
    max_bid,
    status,
    starts_at,
    ends_at
) VALUES
(
    '11111111-1111-4111-8111-111111111101',
    'Samsung Galaxy S24 Ultra',
    '256GB · Titanium Black · Unlocked Flagship',
    'Phones',
    '/images/galaxy-s24.jpg',
    85000.00,
    5.00,
    0.01,
    50.00,
    'active',
    NOW(),
    NOW() + INTERVAL '30 minutes'
),
(
    '11111111-1111-4111-8111-111111111102',
    'Apple MacBook Air M3',
    '15-inch · 16GB RAM · 512GB SSD · Midnight',
    'Laptops',
    '/images/macbook-air.jpg',
    120000.00,
    10.00,
    0.01,
    100.00,
    'active',
    NOW(),
    NOW() + INTERVAL '60 minutes'
),
(
    '11111111-1111-4111-8111-111111111103',
    'Bajaj RE Auto-Rickshaw',
    'Brand new Compact 3-wheeler · Royal Blue',
    'Vehicles',
    '/images/bajaj-re.jpg',
    450000.00,
    15.00,
    0.01,
    200.00,
    'active',
    NOW(),
    NOW() + INTERVAL '120 minutes'
)
ON CONFLICT (id) DO NOTHING;

COMMIT;
