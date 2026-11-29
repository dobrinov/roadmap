# Test drive: Lumen

A made-up bank with four teams, built to show every feature. Open `cards.roadmap` for a single plan, and `company.planspace` for the company view.

Every plan pins `today 2026-11-27` so the warnings stay the same while you test. Delete that line to use the real date.

## cards.roadmap: one plan, every feature

| Where | What it shows |
|---|---|
| Contactless payments | Finished work is hidden. Turn on **Finished initiatives** in the View menu, or press D. |
| Apple Pay and Google Pay | A late external wait (+14d), an agreed launch (solid diamond), and too little buffer before it. |
| Virtual cards | A planned timeframe (grey track), a duration (`+3w`), a soft end (`~`), and a tentative launch (`?`) outside the timeframe. |
| Card controls | A lane per phase, ISO dates, work in parallel, and an agreed date at risk. |
| Rewards → Cashback offers | A blocked initiative, filled red; everything waiting on it gets a red dashed outline. |
| Savings pots | Everything on one line, a phase still open past its end, a beta that starts too early, and no GA. |
| Shared accounts | A timeframe with no phases yet. Double-click in its row to add one. |
| Instant payouts | Waits on Platform (on time) and Risk (late). The late one only shows in the company view. |
| Undecided | Ideas with and without a rough window. |

Things to try:

1. **Drag** the Apple Pay beta later and watch the agreed GA stay put. Drag a bar's right end to make it longer.
2. **Right-click** (or double-click) in the Shared accounts row and pick what to add. Do it on top of an existing bar to add something that runs alongside it.
3. **Select** a bar or an initiative name and edit it in the side panel.
4. **Ask Claude** at the bottom: "Apple needs 3 more weeks", or "Finance approved the rewards budget". Check the preview, then Apply or Discard.
5. **Plan health**: click the pill and use **Find options** on the agreed date at risk.
6. **Customise**: recolour a phase, switch lanes, turn the buffer rule off and watch the warnings change, and read the File tab.
7. **History**: mark a version as a baseline, move something, then turn on **Compare with baseline**.
8. **Share**: present it, or export it to HTML or PNG.

## company.planspace: four teams

Cards, Platform, Risk and compliance, and Growth. The view groups work by goal: goals with the same name in different plans are one group, and each initiative has a tag with its plan's name (click it to open that plan). Links between teams:

- Cards' Instant payouts waits on **Platform's Ledger v2**, which is on time.
- Cards' Instant payouts waits on **Risk's KYC refresh**. That one lands a week late, so the company view flags it.
- Cards' Cashback offers waits on **Growth's Offer engine**.
- Risk's Fraud scoring waits on Cards' whole **Apple Pay and Google Pay** initiative (a link to an initiative, not a single phase).
- Growth's Referral programme waits on Cards' wallet launch, and is blocked itself.

Try **Needs attention**, the Weeks/Months/Quarters zoom, and opening a team's plan from its row.
