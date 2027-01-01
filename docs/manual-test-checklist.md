# Over-Actioned — Manual Verification Checklist (Foundry VTT v13 + PF2e)

Because no live Foundry VTT v13 server is available in the automated test environment, run these checks manually in a PF2e v13 world after running the automated unit suite (`npm test`).

## Setup & Installation

1. **Install the module:** Symlink or copy this repository folder into `{FoundryData}/Data/modules/over-actioned`.
   - Windows (Administrator or Developer Mode):
     ```cmd
     mklink /D "C:\path\to\FoundryData\Data\modules\over-actioned" "C:\path\to\Whats left"
     ```
   - macOS / Linux:
     ```bash
     ln -s "/path/to/Whats left" "/path/to/FoundryData/Data/modules/over-actioned"
     ```
2. **Enable in a PF2e v13 world:** Launch Foundry VTT v13, open a PF2e world, go to **Game Settings → Manage Modules**, enable **Over-Actioned**, and save.
3. **Connect three test accounts** (three browser windows/profiles):
   - **GM:** Gamemaster user.
   - **Player:** Non-GM user (`Player` role) with **Owner** permission on a test PC (with a weapon Strike, a 2-action spell, a reaction/free action, Double Slice or another 2-action Strike activity, and 25 ft land speed).
   - **Observer:** Non-GM user with **Observer** permission (not Owner) on the same PC, standing in for a recording/spectator account.
4. **Start an encounter:** Add the PC and at least one NPC to the Combat Tracker and click **Begin Combat**.

---

## Verification Checklist

| # | Check | Expected | Result (Pass/Fail) | Notes |
| --- | --- | --- | --- | --- |
| 1 | PC Strike with axe → 1 pip; 2-action spell → 2 pips; reaction/free action → 0. | Strike fills 1 pip; casting a 2-action spell fills 2 pips; triggering a reaction or free action adds 0 pips. | | Spot-check a skill-check action (e.g., Demoralize / Trip) and verify `game.pf2e.actions`. |
| 2 | Speed 25 PC moves 10 ft → 1 pip; continue to 30 ft total → 2; Ctrl+Z last segment → back down. | After 10 ft, 1 movement pip is filled; continuing to 30 ft cumulative fills 2 movement pips; pressing `Ctrl+Z` on the last segment decrements the movement distance and pip count back to 1. | | |
| 3 | Click a filled movement pip off, move 5 ft more → still corrected count (spec example: 30 ft = 2 → click off = 1 → +5 ft = 1 → 55 ft = 2). | Clicking off 1 pip applies a manual offset (`-1`); moving +5 ft (35 ft total) remains at 1 pip; moving to 55 ft total (3 movement actions − 1 offset) shows 2 pips. | | |
| 4 | Spend 4 → popup once for the player only; spend 5 → no second popup; click back to 3, then 4 → popup again. | Crossing from ≤3 to 4 triggers the `Action Budget Exceeded` DialogV2 popup once on the owning Player client only (not GM or Observer). Spending to 5 does not re-trigger. Clicking back down to 3 and up to 4 triggers it again. | | |
| 5 | NPC turn: GM sees pips and Next Turn tooltip; player and observer see no NPC pips. Switch `npcVisibility` to `all` → both see them. | With **NPC Action Visibility** set to `GM only` (default), only the GM sees NPC pips and the `Next Turn` tooltip. Switching `npcVisibility` to `All players` makes NPC pips visible to both Player and Observer (still read-only). | | |
| 6 | Observer sees PC pips update live, cannot click, never sees tooltip/popup. | On the PC's turn, Observer sees pips update in real time, `.oa-pip` buttons are `disabled` (clicking does nothing), and no End/Next Turn tooltip or overspend popup appears. | | |
| 7 | Quickened → 4 pips; slowed 1 → 2; stunned reduces current turn budget (does not lower stunned value). | Applying Quickened expands total budget to 4 pips; Slowed 1 reduces budget to 2 pips; Stunned N reduces the current turn budget without modifying the actor's Stunned condition value. | | Confirm `actor.system.attributes.speed` path; also check `slowed`+`stunned` stacking if applicable—`budgetFromConditions` in `scripts/adapters/pf2e.js` subtracts both (`3 + quickened - slowed - stunned`), whereas PF2e RAW takes only the larger reduction. |
| 8 | Double Slice → 2 pips total, not 4. | Activating Double Slice (2-action activity) fills 2 pips and suppresses the two follow-up weapon Strike messages within the 30 s window, staying at 2 pips total. | | |
| 9 | GM sets `optOutRole` to Player; player unticks auto-fill → their Strikes no longer fill pips; clicks still work. | Setting **Auto-Fill Opt-Out Role** to `Player` and unchecking **Auto-Fill Actions** on the Player client stops auto-filling from chat cards and token movement; manual pip clicks still update state. | | |
| 10 | Refresh mid-turn → pips persist (and no duplicate overspend popup); next turn → reset. | Reloading browser (`F5`) mid-turn preserves filled pips and `overspendSeq` without re-opening the overspend popup. Advancing to the next turn resets pips for the new turn. | | |
| 11 | Disconnect GM, player clicks a pip on a combatant they can't update (if any) → warning notification, nothing breaks. | With no active GM connected, clicking a pip on a combatant the Player lacks `update` permission for displays the warning `"Over-Actioned: No active GM is available to save this action change."` and throws no unhandled errors. | | |
| 12 | Tooltip renders the suggestion list on End Turn / Next Turn (confirms `data-tooltip-html` vs `data-tooltip`). | Hovering `[data-action="nextTurn"]` renders the localized remaining-actions header and `<ul class="oa-tooltip-list">` suggestions via `data-tooltip-html` (not raw HTML text). Also spot-check `.oa-pip` button CSS specificity in the Combat Tracker (18×18 px square, `0px` radius, green filled / orange overspend states not overridden by core Foundry button styles). | | |
| 13 | Live v13 `moveToken` payload spot-check (deferred from Task 7 Step 3): log `(doc, movement)` on drag and Ctrl+Z to confirm `movement.passed.distance`, waypoint `.action`, `movement.method === "undo"`, and teleport flags. If different, update `extractMove` in `scripts/core/movement.js` and its fixture test in `tests/movement.test.js`. | Console log matches `extractMove` assumptions: `movement.passed.distance` (numeric segment delta), `movement.passed.waypoints[i].action`, `movement.method === "undo"` on `Ctrl+Z`, and `teleport: true` / `displace` / `blink` on teleports. | | Check whether `passed.distance` is positive or negative on undo. |

---

## Check 13 Console Spot-Check Snippet

Run this in the GM browser DevTools console before dragging a token and pressing `Ctrl+Z` (and optionally testing a teleport/displace waypoint):

```js
Hooks.on("moveToken", (doc, movement) => {
  console.log("[OA v13 moveToken check]", {
    tokenId: doc?.id,
    method: movement?.method,
    passedDistance: movement?.passed?.distance,
    waypoints: movement?.passed?.waypoints?.map((w) => ({
      action: w?.action,
      teleport: w?.teleport,
    })),
    rawMovement: movement,
  });
});
```

If any field path or value differs in Foundry VTT v13:
1. Update `extractMove` in `scripts/core/movement.js`.
2. Update the fixture expectations in `tests/movement.test.js`.
3. Re-run `npm test`.
