// ============================================================
//  🎯  HOWLOW — Lowest Unique Bid Auction Platform
//      Simple Version (all-in-one server)
// ============================================================
//
//  HOW THE GAME WORKS:
//  1. Users browse AUCTIONS — each one has a high-value prize
//  2. Users place SECRET BIDS (tiny amounts, e.g. 3.17 ETB)
//  3. Each bid costs a small FEE deducted from their balance
//  4. When the auction timer ends, bids are analyzed:
//     • DUPLICATE amounts (bid by 2+ people) → ELIMINATED
//     • The LOWEST remaining UNIQUE bid → WINS the prize!
//  5. Revenue comes from all the collected bid fees
//
//  This file is the COMPLETE backend: auth, auctions, bids,
//  and the winner-determination algorithm — all explained
//  step by step with detailed comments.
//
// ============================================================

const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const path = require('path');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));


// ════════════════════════════════════════════════════════════
//  STEP 1: CONFIGURATION
// ════════════════════════════════════════════════════════════
//  These are settings that control how the server behaves.
//  In production, JWT_SECRET should be a long random string
//  stored in an environment variable (never hard-coded).

const JWT_SECRET = 'howlow-demo-secret-change-me-in-production';
const PORT = 3000;
const STARTING_BALANCE = 500; // Free credits for new users (demo)


// ════════════════════════════════════════════════════════════
//  STEP 2: IN-MEMORY DATABASE
// ════════════════════════════════════════════════════════════
//  For this simple version, we store everything in JavaScript
//  arrays. This means data is lost when the server restarts.
//  
//  In the FULL version, this becomes:
//    • PostgreSQL  → users, auctions, bids, results
//    • Redis       → real-time bid counts (fast!)
//    • Kafka       → event streaming for audit logs
//
//  But the LOGIC stays the same — only the storage changes.

const db = {
  users: [],
  //  Each user: {
  //    id:        "uuid"           — unique identifier
  //    phone:     "0911234567"     — phone number (unique)
  //    name:      "Abebe"          — display name
  //    pinHash:   "$2a$10$..."     — bcrypt-hashed PIN (NEVER store plain text!)
  //    balance:   500              — credit balance in ETB
  //    createdAt: "2024-01-01..."  — when they registered
  //  }

  auctions: [],
  //  Each auction: {
  //    id:         "uuid"
  //    title:      "📱 Samsung S24"  — display title
  //    prize:      "Brand new..."    — prize description
  //    prizeValue: 85000             — prize worth in ETB
  //    bidFee:     5                 — cost per bid in ETB
  //    minBid:     0.01              — minimum allowed bid
  //    maxBid:     50                — maximum allowed bid
  //    status:     "active"          — "active" or "closed"
  //    endsAt:     "2024-01-01..."   — when bidding stops
  //    createdAt:  "2024-01-01..."   — when auction was created
  //  }

  bids: [],
  //  Each bid: {
  //    id:        "uuid"
  //    auctionId: "uuid"      — which auction this bid is for
  //    userId:    "uuid"      — who placed it
  //    amount:    3.17        — the bid amount in ETB
  //    feePaid:   5           — how much fee was deducted
  //    placedAt:  "2024-..."  — timestamp
  //  }

  results: [],
  //  Each result: {
  //    id:              "uuid"
  //    auctionId:       "uuid"
  //    winnerId:        "uuid" or null
  //    winnerName:      "Abebe" or null
  //    winningBid:      3.17 or null
  //    totalRevenue:    5000
  //    totalBids:       1000
  //    bidDistribution: { "3.17": 1, "2.00": 3, ... }
  //  }
};


// ════════════════════════════════════════════════════════════
//  STEP 3: HELPER FUNCTIONS
// ════════════════════════════════════════════════════════════
//  Small utilities used throughout the server.

// Generate a unique ID (UUID v4)
function generateId() {
  return crypto.randomUUID();
}

// Find a user by phone number
function findUserByPhone(phone) {
  return db.users.find(u => u.phone === phone);
}

// Find a user by their ID
function findUserById(id) {
  return db.users.find(u => u.id === id);
}

// Find an auction by its ID
function findAuction(id) {
  return db.auctions.find(a => a.id === id);
}

// Get all bids for a specific auction
function getAuctionBids(auctionId) {
  return db.bids.filter(b => b.auctionId === auctionId);
}

// Round a number to 2 decimal places (for money)
function toFixed2(num) {
  return Math.round(num * 100) / 100;
}


// ════════════════════════════════════════════════════════════
//  STEP 4: AUTHENTICATION MIDDLEWARE
// ════════════════════════════════════════════════════════════
//  This function runs BEFORE protected routes. It checks
//  if the user sent a valid JWT token in the request header.
//
//  How JWT works:
//  1. User logs in → server creates a signed token
//  2. User sends token with every request (in header)
//  3. Server verifies the token's signature
//  4. If valid → extract userId and continue
//  5. If invalid → reject the request (401)

function requireAuth(req, res, next) {
  // Look for the token in the "Authorization" header
  // Format: "Bearer eyJhbGciOiJIUzI1NiJ9..."
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      error: 'You must be logged in. Send your token in the Authorization header.'
    });
  }

  try {
    // Extract the token (remove "Bearer " prefix)
    const token = authHeader.split(' ')[1];

    // Verify the token using our secret key
    const decoded = jwt.verify(token, JWT_SECRET);

    // Attach the userId to the request so routes can use it
    req.userId = decoded.userId;

    // Continue to the next handler
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token. Please log in again.' });
  }
}


// ════════════════════════════════════════════════════════════
//  STEP 5: AUTH ROUTES — Register & Login
// ════════════════════════════════════════════════════════════
//  These routes handle user creation and authentication.
//  In the full version, this would include:
//  • OTP via SMS (instead of instant registration)
//  • KYC document upload
//  • Multiple verification tiers

// ── REGISTER ──────────────────────────────────────────────
//  POST /api/auth/register
//  Body: { phone, name, pin }
//  Returns: { token, user }

app.post('/api/auth/register', async (req, res) => {
  try {
    const { phone, name, pin } = req.body;

    // Validate: all fields required
    if (!phone || !name || !pin) {
      return res.status(400).json({ error: 'Phone, name, and PIN are all required.' });
    }
    if (pin.length < 4) {
      return res.status(400).json({ error: 'PIN must be at least 4 digits.' });
    }

    // Check: is this phone already registered?
    if (findUserByPhone(phone)) {
      return res.status(409).json({ error: 'This phone number is already registered.' });
    }

    // SECURITY: Hash the PIN before storing
    // bcrypt adds a random "salt" so even identical PINs produce different hashes
    const pinHash = await bcrypt.hash(pin, 10);

    // Create the user object
    const user = {
      id: generateId(),
      phone,
      name,
      pinHash,                        // Store hash, NEVER plain PIN
      balance: STARTING_BALANCE,      // Give free credits to start
      createdAt: new Date().toISOString(),
    };

    // Save to our "database"
    db.users.push(user);

    // Create a JWT token (expires in 24 hours)
    const token = jwt.sign({ userId: user.id }, JWT_SECRET, { expiresIn: '24h' });

    // Send response (never expose pinHash to the client!)
    res.status(201).json({
      message: `Welcome to HOWLOW, ${name}! You received ${STARTING_BALANCE} ETB free credits!`,
      token,
      user: { id: user.id, phone: user.phone, name: user.name, balance: user.balance },
    });
  } catch (err) {
    res.status(500).json({ error: 'Registration failed: ' + err.message });
  }
});


// ── LOGIN ─────────────────────────────────────────────────
//  POST /api/auth/login
//  Body: { phone, pin }
//  Returns: { token, user }

app.post('/api/auth/login', async (req, res) => {
  try {
    const { phone, pin } = req.body;

    // Find user by phone
    const user = findUserByPhone(phone);
    if (!user) {
      return res.status(401).json({ error: 'Phone number not found. Please register first.' });
    }

    // Compare the entered PIN with the stored hash
    const pinCorrect = await bcrypt.compare(pin, user.pinHash);
    if (!pinCorrect) {
      return res.status(401).json({ error: 'Incorrect PIN.' });
    }

    // Create new token
    const token = jwt.sign({ userId: user.id }, JWT_SECRET, { expiresIn: '24h' });

    res.json({
      message: `Welcome back, ${user.name}!`,
      token,
      user: { id: user.id, phone: user.phone, name: user.name, balance: user.balance },
    });
  } catch (err) {
    res.status(500).json({ error: 'Login failed: ' + err.message });
  }
});


// ── GET PROFILE ───────────────────────────────────────────
//  GET /api/auth/me
//  Requires: JWT token
//  Returns: current user's profile + balance

app.get('/api/auth/me', requireAuth, (req, res) => {
  const user = findUserById(req.userId);
  if (!user) return res.status(404).json({ error: 'User not found.' });

  res.json({
    id: user.id,
    phone: user.phone,
    name: user.name,
    balance: toFixed2(user.balance),
  });
});


// ════════════════════════════════════════════════════════════
//  STEP 6: AUCTION ROUTES — Create, List, Close
// ════════════════════════════════════════════════════════════
//  Auctions are the "games" that users participate in.
//  Each auction has a prize, a bid fee, and a countdown timer.

// ── LIST AUCTIONS ─────────────────────────────────────────
//  GET /api/auctions
//  Returns: array of all auctions (with bid counts)

app.get('/api/auctions', (req, res) => {
  const now = new Date();

  const auctions = db.auctions.map(a => {
    const bids = getAuctionBids(a.id);
    const uniqueUsers = new Set(bids.map(b => b.userId));
    const result = db.results.find(r => r.auctionId === a.id);

    // Auto-check if time expired (but don't close yet — that needs manual trigger)
    const timeExpired = new Date(a.endsAt) <= now;

    return {
      id: a.id,
      title: a.title,
      prize: a.prize,
      imageUrl: a.imageUrl || null,
      prizeValue: a.prizeValue,
      bidFee: a.bidFee,
      minBid: a.minBid,
      maxBid: a.maxBid,
      status: a.status,
      endsAt: a.endsAt,
      timeExpired,
      totalBids: bids.length,
      totalParticipants: uniqueUsers.size,
      result: result || null,
    };
  });

  res.json(auctions);
});


// ── GET SINGLE AUCTION ────────────────────────────────────
//  GET /api/auctions/:id

app.get('/api/auctions/:id', (req, res) => {
  const auction = findAuction(req.params.id);
  if (!auction) return res.status(404).json({ error: 'Auction not found.' });

  const bids = getAuctionBids(auction.id);
  const result = db.results.find(r => r.auctionId === auction.id);

  res.json({
    ...auction,
    totalBids: bids.length,
    totalParticipants: new Set(bids.map(b => b.userId)).size,
    result: result || null,
  });
});


// ── CREATE AUCTION ────────────────────────────────────────
//  POST /api/auctions
//  Body: { title, prize, prizeValue, bidFee, minBid, maxBid, durationMinutes }
//  Note: In full version, only admins can create auctions.

app.post('/api/auctions', (req, res) => {
  const { title, prize, imageUrl, prizeValue, bidFee, minBid, maxBid, durationMinutes } = req.body;

  const auction = {
    id: generateId(),
    title: title || 'Mystery Prize',
    prize: prize || 'An amazing surprise prize!',
    imageUrl: imageUrl || null,
    prizeValue: prizeValue || 10000,
    bidFee: bidFee || 5,
    minBid: minBid || 0.01,
    maxBid: maxBid || 100,
    status: 'active',
    endsAt: new Date(Date.now() + (durationMinutes || 10) * 60000).toISOString(),
    createdAt: new Date().toISOString(),
  };

  db.auctions.push(auction);
  console.log(`📦 New auction created: "${auction.title}" (${auction.id})`);
  res.status(201).json(auction);
});


// ── CLOSE AUCTION & DETERMINE WINNER ──────────────────────
//  POST /api/auctions/:id/close
//
//  ⭐ THIS IS THE HEART OF HOWLOW! ⭐
//
//  The winner determination algorithm:
//  1. Get ALL bids for this auction
//  2. COUNT how many times each bid amount appears
//  3. FILTER out duplicates (amounts bid by 2+ people)
//  4. SORT the remaining unique bids from lowest to highest
//  5. The LOWEST unique bid WINS!

app.post('/api/auctions/:id/close', (req, res) => {
  const auction = findAuction(req.params.id);
  if (!auction) return res.status(404).json({ error: 'Auction not found.' });
  if (auction.status !== 'active') {
    return res.status(400).json({ error: 'This auction is already closed.' });
  }

  // Mark auction as closed immediately (no more bids accepted)
  auction.status = 'closed';

  // Get all bids for this auction
  const auctionBids = getAuctionBids(auction.id);

  // Edge case: no bids at all
  if (auctionBids.length === 0) {
    const result = {
      id: generateId(),
      auctionId: auction.id,
      winnerId: null,
      winnerName: null,
      winnerPhone: null,
      winningBid: null,
      totalRevenue: 0,
      totalBids: 0,
      uniqueBidsCount: 0,
      bidDistribution: {},
      message: 'No bids were placed. No winner.',
    };
    db.results.push(result);
    return res.json(result);
  }

  // ─────────────────────────────────────────────────
  //  THE WINNER ALGORITHM — explained step by step
  // ─────────────────────────────────────────────────

  // STEP 1: Count how many times each bid amount was placed
  //
  //  Example: If bids are [2.00, 3.17, 2.00, 4.50, 3.17, 3.17, 5.00]
  //  Then bidCounts = { "2.00": 2, "3.17": 3, "4.50": 1, "5.00": 1 }
  //
  const bidCounts = {};
  auctionBids.forEach(bid => {
    const key = bid.amount.toFixed(2);  // Use string key for exact matching
    bidCounts[key] = (bidCounts[key] || 0) + 1;
  });

  console.log('\n🧮 Auction closing:', auction.title);
  console.log('   Bid distribution:', bidCounts);

  // STEP 2: Filter to only UNIQUE bids (count === 1)
  //
  //  From example: { "4.50": 1, "5.00": 1 }
  //  Eliminated: 2.00 (bid by 2 people), 3.17 (bid by 3 people)
  //
  const uniqueBids = Object.entries(bidCounts)
    .filter(([_amount, count]) => count === 1)
    .map(([amount]) => parseFloat(amount));

  console.log('   Unique bids:', uniqueBids);

  // STEP 3: Sort unique bids from lowest to highest
  uniqueBids.sort((a, b) => a - b);

  // STEP 4: Pick the winner (lowest unique bid)
  const totalRevenue = toFixed2(auctionBids.reduce((sum, b) => sum + b.feePaid, 0));

  let result;

  if (uniqueBids.length === 0) {
    // ❌ NO unique bids exist — everyone's bids were duplicated!
    console.log('   ❌ No unique bids. No winner!');

    result = {
      id: generateId(),
      auctionId: auction.id,
      winnerId: null,
      winnerName: null,
      winnerPhone: null,
      winningBid: null,
      totalRevenue,
      totalBids: auctionBids.length,
      uniqueBidsCount: 0,
      bidDistribution: bidCounts,
      message: '❌ No unique bids! All amounts were duplicated. No winner this round.',
    };
  } else {
    // 🏆 WE HAVE A WINNER!
    const winningAmount = uniqueBids[0]; // Lowest unique bid
    const winningBidRecord = auctionBids.find(
      b => b.amount.toFixed(2) === winningAmount.toFixed(2)
    );
    const winner = findUserById(winningBidRecord.userId);

    // Mask phone for privacy (show first 4 and last 2 chars only)
    const maskedPhone = winner.phone.length > 6
      ? winner.phone.slice(0, 4) + '****' + winner.phone.slice(-2)
      : '****';

    console.log(`   🏆 WINNER: ${winner.name} with bid ${winningAmount.toFixed(2)} ETB!`);

    result = {
      id: generateId(),
      auctionId: auction.id,
      winnerId: winner.id,
      winnerName: winner.name,
      winnerPhone: maskedPhone,
      winningBid: winningAmount,
      prizeValue: auction.prizeValue,
      totalRevenue,
      totalBids: auctionBids.length,
      uniqueBidsCount: uniqueBids.length,
      bidDistribution: bidCounts,
      message: `🏆 ${winner.name} wins "${auction.title}" with a bid of just ${winningAmount.toFixed(2)} ETB!`,
    };
  }

  db.results.push(result);
  res.json(result);
});


// ════════════════════════════════════════════════════════════
//  STEP 7: BID ROUTES — Place Bids & Check Status
// ════════════════════════════════════════════════════════════
//  This is where users interact with auctions.
//  The key operation: place a bid and find out if it's UNIQUE.

// ── PLACE A BID ───────────────────────────────────────────
//  POST /api/bids
//  Body: { auctionId, amount }
//  Requires: JWT token
//
//  This does several things:
//  1. Validates the bid (auction active, amount in range)
//  2. Checks user has enough balance for the fee
//  3. Checks user hasn't already bid this exact amount
//  4. Deducts the bid fee from user's balance
//  5. Records the bid
//  6. Checks if this bid amount is UNIQUE or TAKEN
//  7. Returns the result to the user

app.post('/api/bids', requireAuth, (req, res) => {
  const { auctionId, amount } = req.body;

  // Find the user and auction
  const user = findUserById(req.userId);
  const auction = findAuction(auctionId);

  // ── Validation checks ──

  if (!auction) {
    return res.status(404).json({ error: 'Auction not found.' });
  }

  if (auction.status !== 'active') {
    return res.status(400).json({ error: 'This auction is closed. No more bids accepted.' });
  }

  if (new Date(auction.endsAt) <= new Date()) {
    return res.status(400).json({ error: 'Time is up! This auction has expired.' });
  }

  // Parse and validate bid amount
  const bidAmount = toFixed2(parseFloat(amount));
  if (isNaN(bidAmount)) {
    return res.status(400).json({ error: 'Invalid bid amount.' });
  }
  if (bidAmount < auction.minBid || bidAmount > auction.maxBid) {
    return res.status(400).json({
      error: `Bid must be between ${auction.minBid} and ${auction.maxBid} ETB. You entered ${bidAmount}.`
    });
  }

  // Check user has enough balance for the fee
  if (user.balance < auction.bidFee) {
    return res.status(400).json({
      error: `Not enough credits! Bid fee is ${auction.bidFee} ETB but you only have ${toFixed2(user.balance)} ETB.`
    });
  }

  // Check if user already placed this EXACT amount in this auction
  // (Each user can bid multiple different amounts, but not the same amount twice)
  const alreadyBid = db.bids.find(
    b => b.auctionId === auctionId
      && b.userId === user.id
      && b.amount.toFixed(2) === bidAmount.toFixed(2)
  );
  if (alreadyBid) {
    return res.status(400).json({
      error: `You already bid ${bidAmount.toFixed(2)} ETB on this auction. Try a different amount!`
    });
  }

  // ── All checks passed! Process the bid ──

  // Deduct the bid fee from user's balance
  user.balance = toFixed2(user.balance - auction.bidFee);

  // Create and store the bid
  const bid = {
    id: generateId(),
    auctionId,
    userId: user.id,
    amount: bidAmount,
    feePaid: auction.bidFee,
    placedAt: new Date().toISOString(),
  };
  db.bids.push(bid);

  // ── Check uniqueness ──
  // Count how many total bids have this same amount in this auction
  const sameAmountCount = db.bids.filter(
    b => b.auctionId === auctionId && b.amount.toFixed(2) === bidAmount.toFixed(2)
  ).length;

  // If count is 1, this is the ONLY bid with this amount → UNIQUE!
  // If count > 1, someone else also bid this amount → TAKEN!
  const isUnique = sameAmountCount === 1;

  console.log(
    `   🎯 ${user.name} bid ${bidAmount.toFixed(2)} ETB on "${auction.title}" → ${isUnique ? '✅ UNIQUE' : '❌ TAKEN'}`
  );

  res.status(201).json({
    message: isUnique
      ? '✅ Your bid is currently UNIQUE! Keep it secret!'
      : '❌ TAKEN — someone else bid the same amount. Try another!',
    bid: {
      id: bid.id,
      amount: bidAmount,
      feePaid: auction.bidFee,
      status: isUnique ? 'UNIQUE' : 'TAKEN',
    },
    newBalance: toFixed2(user.balance),
  });
});


// ── GET MY BIDS ───────────────────────────────────────────
//  GET /api/bids/mine/:auctionId
//  Returns: all bids placed by the current user for an auction

app.get('/api/bids/mine/:auctionId', requireAuth, (req, res) => {
  const myBids = db.bids
    .filter(b => b.auctionId === req.params.auctionId && b.userId === req.userId)
    .map(bid => {
      // Re-check uniqueness (it may have changed since they bid!)
      const count = db.bids.filter(
        b => b.auctionId === bid.auctionId
          && b.amount.toFixed(2) === bid.amount.toFixed(2)
      ).length;

      return {
        id: bid.id,
        amount: bid.amount,
        feePaid: bid.feePaid,
        status: count === 1 ? 'UNIQUE' : 'TAKEN',
        placedAt: bid.placedAt,
      };
    })
    .sort((a, b) => new Date(b.placedAt) - new Date(a.placedAt)); // newest first

  res.json(myBids);
});


// ════════════════════════════════════════════════════════════
//  STEP 8: SEED SAMPLE DATA & START SERVER
// ════════════════════════════════════════════════════════════
//  We create a few sample auctions so users can start
//  bidding immediately when the server starts.

function seedSampleAuctions() {
  const samples = [
    {
      title: 'Samsung Galaxy S24 Ultra',
      prize: '256GB, Titanium Black · Unlocked Flagship',
      imageUrl: '/images/galaxy-s24.jpg',
      prizeValue: 85000,
      bidFee: 5,
      minBid: 0.01,
      maxBid: 50,
      durationMinutes: 30,
    },
    {
      title: 'Apple MacBook Air M3',
      prize: '15-inch, 16GB RAM, 512GB SSD · Midnight',
      imageUrl: '/images/macbook-air.jpg',
      prizeValue: 120000,
      bidFee: 10,
      minBid: 0.01,
      maxBid: 100,
      durationMinutes: 60,
    },
    {
      title: 'Bajaj RE Auto-Rickshaw',
      prize: 'Brand new Compact 3-wheeler · Royal Blue',
      imageUrl: '/images/bajaj-re.jpg',
      prizeValue: 450000,
      bidFee: 15,
      minBid: 0.01,
      maxBid: 200,
      durationMinutes: 120,
    },
  ];

  samples.forEach(s => {
    db.auctions.push({
      id: generateId(),
      title: s.title,
      prize: s.prize,
      imageUrl: s.imageUrl,
      prizeValue: s.prizeValue,
      bidFee: s.bidFee,
      minBid: s.minBid,
      maxBid: s.maxBid,
      status: 'active',
      endsAt: new Date(Date.now() + s.durationMinutes * 60000).toISOString(),
      createdAt: new Date().toISOString(),
    });
  });

  console.log(`📦 Seeded ${samples.length} sample auctions`);
}

// ── Also seed some demo users so we can test the game ──
async function seedDemoUsers() {
  const demoUsers = [
    { phone: '0911111111', name: 'Abebe', pin: '1234' },
    { phone: '0922222222', name: 'Kebede', pin: '1234' },
    { phone: '0933333333', name: 'Almaz', pin: '1234' },
  ];

  for (const u of demoUsers) {
    if (!findUserByPhone(u.phone)) {
      db.users.push({
        id: generateId(),
        phone: u.phone,
        name: u.name,
        pinHash: await bcrypt.hash(u.pin, 10),
        balance: STARTING_BALANCE,
        createdAt: new Date().toISOString(),
      });
    }
  }

  console.log(`👥 Seeded ${demoUsers.length} demo users (PIN: 1234 for all)`);
}

// ── START THE SERVER ──────────────────────────────────────
async function start() {
  seedSampleAuctions();
  await seedDemoUsers();

  app.listen(PORT, () => {
    console.log('');
    console.log('🎯 ╔══════════════════════════════════════════╗');
    console.log('   ║   HOWLOW — Lowest Unique Bid Auction     ║');
    console.log('   ╠══════════════════════════════════════════╣');
    console.log(`   ║   🌐 Open: http://localhost:${PORT}          ║`);
    console.log(`   ║   📦 Auctions: ${db.auctions.length} active                ║`);
    console.log(`   ║   👥 Demo users: ${db.users.length} (PIN: 1234)           ║`);
    console.log('   ╚══════════════════════════════════════════╝');
    console.log('');
    console.log('   Demo accounts:');
    console.log('     📞 0911111111 (Abebe)  — PIN: 1234');
    console.log('     📞 0922222222 (Kebede) — PIN: 1234');
    console.log('     📞 0933333333 (Almaz)  — PIN: 1234');
    console.log('');
  });
}

start();
