# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

PhillySports.com is a Philadelphia sports fan community platform with gamification, real-time features, and commerce. The site covers Eagles, Phillies, Sixers, Flyers, and local college teams.

## Development Commands

```bash
# Local development server (serves static files on port 8000)
node server.js

# Mobile app development (from mobile-app/ directory)
cd mobile-app
npm start              # Start Expo dev server
npm run ios            # iOS simulator
npm run android        # Android emulator

# Install dependencies
npm install            # Root (web backend)
cd mobile-app && npm install  # Mobile app
```

## Deployment

Hosted on Vercel. Push to `main` branch auto-deploys to phillysports.com.

```bash
# Deploy preview
vercel

# Deploy production
vercel --prod
```

## Architecture

### Web Frontend
- **Static HTML pages** (69 pages) with vanilla JavaScript
- **Shared components**: `js/header.js` (unified header), `js/live-ticker.js` (live scores)
- **Team sections**: `/eagles/`, `/phillies/`, `/sixers/`, `/flyers/`, plus college teams

### API Layer (`/api/`)
- **Vercel Serverless Functions** (239 endpoints)
- **Key domains**:
  - `auth/` - JWT authentication (HttpOnly cookies)
  - `coins/` - Diehard Dollars virtual currency
  - `fantasy/` - Fantasy sports contests
  - `poker/` - Real-time poker tables
  - `trivia/` - Trivia challenges
  - `forums/`, `clubs/`, `chat/` - Community features
  - `shop/`, `marketplace/`, `raffles/` - Commerce

### Shared Libraries (`/api/lib/`)
- `auth.js` - JWT verification and user extraction
- `mongodb.js` - Database connection
- `pusher.js` - Real-time events
- `coins.js` - Diehard Dollars transactions
- `espn.js`, `espn-stats.js` - Sports data (free ESPN API)
- `draftkings.js` - Player projections for fantasy

### Mobile App (`/mobile-app/`)
- **React Native + Expo** (TypeScript)
- **Expo Router** for navigation (`app/` directory)
- Shares API backend with web

### External Services
- **MongoDB Atlas** - Database
- **Pusher** - Real-time (game threads, chat, poker)
- **Stripe/PayPal** - Payments
- **ESPN API** - Live scores and stats (replaced SportsDataIO)
- **TheOddsAPI** - Betting odds

## Cron Jobs (vercel.json)

| Schedule | Endpoint | Purpose |
|----------|----------|---------|
| */5 min | `/api/game-threads/check` | Auto-create game threads |
| */5 min | `/api/pools/check` | Score prediction pools |
| */5 min | `/api/fantasy/score` | Update fantasy scores |
| */15 min | `/api/bets/score` | Score betting picks |
| */15 min | `/api/cron/fetch-content` | Fetch RSS content |
| 6am daily | `/api/fantasy/cron/create-daily` | Create daily contests |

## Key Patterns

### Authentication
All protected API routes use the pattern:
```javascript
import { verifyAuth } from '../lib/auth.js';
const user = await verifyAuth(req);
if (!user) return new Response('Unauthorized', { status: 401 });
```

### Database Access
```javascript
import { getDb } from '../lib/mongodb.js';
const db = await getDb();
const result = await db.collection('users').findOne({ _id: userId });
```

### Real-time Updates
```javascript
import { triggerEvent } from '../lib/pusher.js';
await triggerEvent('channel-name', 'event-name', data);
```

### Coin Transactions
```javascript
import { awardCoins, deductCoins } from '../lib/coins.js';
await awardCoins(userId, amount, reason, metadata);
```

## Important Notes

- All times should use **Eastern Time** (see `api/lib/timezone.js`)
- Sports data comes from free ESPN API after SportsDataIO was removed
- Domain `phillesports.com` redirects to `/esports/` section
- Admin pages require `isAdmin: true` on user document
