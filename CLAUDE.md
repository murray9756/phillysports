# PhillySports.com: project guide

Read this before any work in this codebase. It is based on the December 2026 plan, updated December 28, and replaces all earlier guides.

If older code, comments or docs mention Benny, Benjamins, a betting board, Congress Hall, live auctions, Discord or WidgetBot, those ideas are retired. Follow this file.

## What we're building

PhillySports.com is a good neighborhood sports bar, online: Philly fans put their takes on the record, rep their neighborhood and earn a rank. It is for fans who care a lot but don't live on X or Discord. They are busy, often older, and mostly on a phone.

PhillEsports.com is the sister brand, the arcade next door. It shares the same codebase, accounts, chat and neighborhood teams, with its own look and homepage.

**Design test:** cover the logo. If the page could pass for Yahoo, ESPN or a sportsbook, it isn't done.

## Current state (fill in after the audit)

Believed to exist: accounts and sign-in, trivia, Diehard Dollars, leaderboard, poker, live scores and schedules, partly built Pick'em, news homepage, newsletter signup, Stripe, eBay affiliate links. Verify each one in the code.

- Front end: TBD
- Back end: TBD
- Database: TBD
- Sign-in: TBD
- Hosting, staging and deploy steps: TBD
- Scores and stats feed: TBD
- Commands to install, run, test and lint: TBD

## First task

If "Current state" still says TBD, do a read-only audit before writing any code:

1. Explain how each part above works, and what is solid, fragile or missing.
2. Compare it with the v1 scope below: what to keep, change, remove and build.
3. Propose the safest order of work.

Change nothing during the audit except filling in "Current state," once Kevin approves the findings.

## Build order

| When | What |
| --- | --- |
| By Jan 8, 2027 | Coming-soon page: newsletter signup, optional neighborhood, countdown to soft launch, founding-member badge for early signups. Check current traffic first: replace the site if it's low, add a banner if it's real. |
| Mid-Jan to Feb 2027 | Build v1. Final homepage mockups are due Feb 12, so start with accounts, calls, grading and the leaderboard. |
| March 2027 | Soft launch, newsletter list first |
| Late Mar to early Apr 2027 | Public launch, around Phillies Opening Day |

## v1 scope

- **Sign-up and profile:** name, neighborhood, favorite teams, record, rank
- **Tonight's Card:** 5–10 quick calls before every Eagles, Phillies, Sixers and Flyers game. One call per screen, about 30 seconds in total. Show what percent of fans agreed after each answer. Calls turn green or red live. End with a shareable result.
- **Record and leaderboard:** overall, by team and by neighborhood
- **Diehard Dollars:** earn and spend
- **Live conversation:** our own chat, built into the site, with a game-day room (see "The chat")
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

## The chat

- It lives on our site, in our look, using site accounts. No Discord, no embeds from another community app, no second sign-up.
- Every post shows the fan's name, neighborhood, record and rank.
- Guests can read. Posting takes a signed-in account.
- Start with one game-day room. Add rooms only when it's busy.
- Before it opens to the public, it needs: report, delete, mute, ban, a slur filter, rate limits and a log of moderator actions.
- No voice rooms in v1.
- First check whether the current codebase has any chat to build on. Then compare building it with running a hosted chat service underneath: monthly cost, moderation tools, and who holds the data. Recommend one and wait for Kevin's decision.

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
| Chat | Our own; build it or run a hosted service underneath (not decided) |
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
- [ ] A first-time visitor can sign up and post in the chat in under a minute

## Open questions: ask Kevin, don't guess

- Minimum age for the site
- Which stats feed and esports results source to use
- Whether to build the chat or use a hosted service, and who moderates on game days
- How many Dollars each activity earns and what perks cost
- How to handle existing balances and poker chips when the two are separated
