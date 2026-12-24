# PhillySports.com: project guide

Read this before any work in this codebase. It is based on the December 19, 2026 plan and replaces all earlier guides.

If older code, comments or docs mention Benny, Benjamins, a betting board, Congress Hall or live auctions, those ideas are retired. Follow this file.

## What we're building

PhillySports.com is a good neighborhood sports bar, online: Philly fans put their takes on the record, rep their neighborhood and earn a rank. It is for fans who care a lot but don't live on X or Discord. They are busy, often older, and mostly on a phone.

PhillEsports.com is the sister brand, the arcade next door. It shares the same codebase, accounts, Discord server and neighborhood teams, with its own look and homepage.

**Design test:** cover the logo. If the page could pass for Yahoo, ESPN or a sportsbook, it isn't done.

## Current state (Audit completed Dec 24, 2026)

### Infrastructure
- **Front end:** 46 HTML pages, vanilla JS (no framework), 5 JS modules (147KB), CSS variables for theming (light/dark/vintage), mobile-responsive
- **Back end:** 308 Vercel serverless API endpoints, Node.js
- **Database:** MongoDB Atlas, proper connection pooling (10 max), 5s timeout
- **Sign-in:** JWT auth (7-day expiry), bcrypt (12 rounds), HttpOnly cookies, rate-limited (10 attempts/15 min)
- **Hosting:** Vercel (CDN + Edge Functions), auto-deploy from GitHub main branch
- **Scores and stats feed:** ESPN free API (replaced paid SportsDataIO), TheOddsAPI for betting odds, DraftKings for fantasy projections
- **Commands:** `node server.js` (local dev on port 8000), `npm install` for dependencies

### Feature Status

| Feature | Status | Health | V1 Action |
|---------|--------|--------|-----------|
| **Accounts** | Working | Solid | Keep, add neighborhood/teams |
| **Trivia** | Working (1,167 questions) | Excellent | Keep, add weekly live |
| **Diehard Dollars** | Working | Excellent | Keep (not Benjamins) |
| **Leaderboard** | Working | Excellent | Rebuild around call records |
| **Live Scores** | Working | Excellent | Keep (feeds calls) |
| **Pick'em/Betting** | Partial | Needs work | Transform → Tonight's Card |
| **Poker** | Working | Good | Move to PhillEsports |
| **Fantasy** | Working | Good | Not in v1 scope |
| **News Homepage** | Working | Good | Replace with Crowd Homepage |
| **Newsletter** | Basic (file-based) | Poor | Needs proper service |
| **eBay Affiliate** | Working | OK | Remove per plan |
| **Stripe/PayPal** | Working | Solid | Keep for subscriptions |

### What's Solid
- Authentication and session management
- Coin system with multipliers and audit trail
- Real-time via Pusher (poker, trivia, game threads)
- Responsive design, theme support
- ESPN integration for live data

### What's Fragile/Missing
- No CSRF protection
- Newsletter is file-based (needs Beehiiv)
- DraftKings API is unofficial (could break)
- No automated tests
- Admin auth is client-side only
- No Discord integration yet

## First task

If "Current state" still says TBD, do a read-only audit before writing any code:

1. Explain how each part above works, and what is solid, fragile or missing.
2. Compare it with the v1 scope below: what to keep, change, remove and build.
3. Propose the safest order of work.

Change nothing during the audit except filling in "Current state," once Kevin approves the findings.

## Build order

| When | What |
| --- | --- |
| By Jan 8, 2027 | Coming-soon page: newsletter signup, optional neighborhood, countdown to soft launch, founding-member badge for early signups, link to the Discord. Check current traffic first: replace the site if it's low, add a banner if it's real. |
| Mid-Jan to Feb 2027 | Build v1. Final homepage mockups are due Feb 12, so start with accounts, calls, grading and the leaderboard. |
| March 2027 | Soft launch, newsletter list first |
| Late Mar to early Apr 2027 | Public launch, around Phillies Opening Day |

## v1 scope

- **Sign-up and profile:** name, neighborhood, favorite teams, record, rank
- **Tonight's Card:** 5–10 quick calls before every Eagles, Phillies, Sixers and Flyers game. One call per screen, about 30 seconds in total. Show what percent of fans agreed after each answer. Calls turn green or red live. End with a shareable result.
- **Record and leaderboard:** overall, by team and by neighborhood
- **Diehard Dollars:** earn and spend
- **Live conversation:** Discord embedded on the site, with a game-day room
- **Trivia:** daily, plus a weekly live night
- **Today's 5:** five curated must-knows with a short take and a link. Ships only once it passes its newsletter quality test.
- **Bouncer:** AI flags slurs, spam and attacks; a person handles the rest
- **Crowd homepage:** one illustrated bar scene with clickable areas and live counts. On phones, a scroll of storefronts with a bottom menu: Bar, Calls, Scores, Cards.
- **PhillEsports.com:** own homepage, Match Card, watch parties, weekly game nights, and the poker room

**Not in v1. Don't build these without asking:** card selling or trading, auctions, card vault, ticket prices, affiliate shop, phone app, youth sports, walking avatars, neighborhood versions of the bar.

### What happens to today's features

| Today | For v1 |
| --- | --- |
| Accounts | Keep; add profile, neighborhood and teams |
| Trivia | Keep; add the weekly live night |
| Pick'em | Becomes Tonight's Card |
| Leaderboard | Rebuild around call records |
| Scores and schedules | Keep; they feed and settle calls |
| Diehard Dollars / Benjamins | Keep as Diehard Dollars; remove the Benjamins name |
| Poker | Move to the PhillEsports poker room, with separate play chips |
| News homepage | Replace with the crowd homepage |
| eBay affiliate links | Remove; affiliate picks may return later with the Card Shop |
| Benny | Remove |

## Rules that never bend

1. **Protect live data.** Never change production directly. Back up the database before any migration. Ask Kevin before anything destructive or hard to undo.
2. **No secrets in the repo.** Keys and passwords live in environment variables. Never print or commit them.
3. **Code decides; AI only drafts or narrates.** Grading calls, scoring trivia, dealing cards, updating ranks and moving Dollars are tested server code working from the data feed. AI may write the calls and announce results. It never determines a result.
4. **The server keeps time.** Calls lock at a server-side deadline. Never trust the browser for timing, scores or balances.
5. **No gambling.** Say "more or less," never "over/under," odds, lines or wagers. No sportsbook data, links or integrations. Games are always free to play.
6. **Diehard Dollars are earned only.** Never bought, cashed out, transferred between fans or staked on an outcome. Record every change in a ledger. Don't switch on perks with real value until Kevin confirms the lawyer's review is done.
7. **Poker chips stay separate.** They have no value and never convert to or from Diehard Dollars. Fans may earn Dollars for showing up to a scheduled tournament, never for winning hands.
8. **Credit creators.** Today's 5 names the creator, links to the original and keeps our part to a line or two. Embed posts and videos; never copy or re-upload them. Official feeds and APIs only, no scraping.
9. **No team or league logos,** player likenesses, game footage or broadcast audio without a license.
10. **Don't build our own sign-in, payments or email delivery.** Use proven services.

## Accounts: play first, sign up for credit

- Guests can play Tonight's Card and trivia for fun, pick a neighborhood and read the conversation.
- Signing up is required to post, appear on leaderboards, keep a record, or earn and spend Dollars.
- Ask for sign-up after results, when there's something to save. Guest results from that night carry over to the new account.
- Sign in with Google, Apple or an emailed link. No new passwords. Plan a safe move for existing accounts.
- Fans show as first name and neighborhood, such as "Kevin from Fishtown," with a last initial if two match. Offer initials or a nickname for privacy.
- Starting neighborhoods: Fishtown, South Philly, Delco, Northeast, South Jersey. Limit how often a fan can switch.

## The Bartender (house AI, built on Claude)

- Label every message "AI · house." It never pretends to be a fan.
- Voice: a sharp, low-key bartender who knows the stats. No mascot, cartoon face, fake accent or forced jokes.
- Show the source for every stat. Say "not sure" instead of guessing.
- No betting advice or odds. It can say a call is "in trouble," never "you should switch."
- Quiet by default. It posts on its own only for scores and call results. Private updates and chop-busting are opt-in.
- Limit daily questions, with a lower limit for guests, to control API costs.

The plan doesn't say how much of the Bartender ships in v1. Ask before building beyond scores, call results and simple questions.

## Services

| Job | Service |
| --- | --- |
| Chat and voice | Discord, embedded with WidgetBot (pricing and guest access still to check) |
| Newsletter | beehiiv |
| Payments | Stripe; Stripe Connect later for card sales |
| Stats, esports results, site email | Not chosen yet |

Ask before adding a paid service, and give the monthly cost.

## How we work

- One branch per feature, with a pull request and a review before merging. Several people will commit here using AI tools.
- Keep changes small. For anything large, propose a plan first.
- Check every change on staging before production.
- Write tests for anything that settles calls, scores games or changes a balance. Include postponed games, stat corrections, ties and duplicate submissions.
- Check every page at phone size first. Use large readable text and easy tap targets.
- Update this file when a decision or convention changes.

## Ready to launch when

- [ ] 50 friends and newsletter fans have played Tonight's Card for at least 4 games
- [ ] Most came back for the next game without a reminder
- [ ] Cards settle correctly every time
- [ ] Someone new to Discord can join the chat from the site in under a minute

## Open questions: ask Kevin, don't guess

- Minimum age for the site
- Which stats feed and esports results source to use
- Whether WidgetBot can show site names and require sign-in to post
- How many Dollars each activity earns and what perks cost
- How to handle existing balances and poker chips when the two are separated
