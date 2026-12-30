# AI campaign autopilot

Status: proposal, 2026-12-19. Nothing here is built.

## The idea

On New campaign, Google or Meta, the first choice is **Let AI run it**. The full form stays as **Set it up myself**.
The AI plans the campaign, the owner approves it, and the AI then watches it and suggests changes. It is a paid
feature. The admin panel comes first; the controller can use the same engine for Jeffi Commerce's own ads.

## What the owner sees

1. **Three questions:** what to promote (products, a category or the whole store), the daily budget, the end date.
2. **A readiness check:** ad account connected, conversion tracking working, Merchant Center or Facebook Page linked.
   Anything missing is shown with its fix before any money is charged.
3. **The price of the plan**, taken from the wallet only if the plan is delivered.
4. **One review screen:** campaign type, products, audience, texts, images, budget, and the sale value needed to break
   even, from the store's own margins. Every part can be edited or written again.
5. **Approve and launch.** Nothing spends before this click.
6. **A weekly report** in plain words, with changes to accept or refuse.

## The rules it runs under

- The AI proposes and a person approves: the launch, any budget increase, any new audience.
- It may do one thing alone: **pause**. It pauses at the total spend limit the owner set, or when ads keep losing money
  after enough clicks to judge.
- A daily budget and a total limit are required. Today a store has neither a total spend limit nor an automatic pause.
- No promised sales. With little history the screen says so instead of showing a forecast.
- Offers, prices and claims in ads come only from the store's real products.

## Charging

- **Building the plan:** the normal AI price, quoted first and charged only on success, as site generation does today.
- **Weekly watching:** the normal AI price per review, with a switch to stop.
- **Ad spend:** Google and Meta bill the store's own ad account. It never passes through the wallet.
- No percentage of ad spend, which would reward us for spending more of the owner's money.

## What exists and what is missing

| Exists | Missing |
| --- | --- |
| Campaign creation for both, created paused | One planner that turns three answers into a full campaign |
| AI ad texts for both, AI images | Budget and audience suggestions, and AI images, inside the Meta form |
| Daily budget suggestion from past orders (Google) | A saved run: plan, approval, launch, changes, result |
| Product margins and their effect | Total spend limit and automatic pause |
| Assistant proposals that wait for approval | The weekly review and its report |
| Charge only on success | A price quote for campaigns |

## Phases

| Phase | What |
| --- | --- |
| 0. Safety | Total spend limit and automatic pause for every campaign, including those set up by hand |
| 1. Google | The plan, review screen, quote and launch for Search and Shopping |
| 2. Meta | The same for Sales and Traffic, with AI images |
| 3. Watching | Weekly report, suggested changes, pausing poor ads |
| 4. Controller | The same engine for Jeffi Commerce's own ads |

## To confirm before phase 1

- The access level Google has given our Ads account, and whether it still needs the developer token our code requires.
- Meta's App Review for one-click connection. A store using its own Meta app does not need it.

## Decisions for the founder

1. Price per plan and per weekly review, as above, or a monthly fee?
2. Should pausing be the only thing the AI may do alone?
3. Which plans get it? Google Ads is on Pro and above today.
