# Over-Actioned Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Foundry VTT v13+ module that tracks PF2e actions spent per combat turn, shows clickable pips on the Combat Tracker, nudges via an End Turn / Next Turn tooltip, and warns once per overspend.

**Architecture:** A system-agnostic core (pure logic in `scripts/core/`, Foundry glue in `scripts/foundry/`) talks to a system adapter (`scripts/adapters/pf2e.js`) through a small contract. All decision logic is pure and unit-tested with Vitest in Node; Foundry hooks are thin wrappers verified by a manual checklist in a live world. Turn state lives in Combatant flags; writes from users who can't update the combatant are relayed to the active GM over the module socket.

**Tech Stack:** Plain ES modules (no bundler), Foundry VTT v13 API, PF2e system, Vitest (dev only), Node 26 / npm 11.

**Spec:** `docs/superpowers/specs/2026-12-31-over-actioned-design.md`

## Global Constraints

- Module ID `over-actioned`, title `Over-Actioned`. Flag scope `over-actioned`. Socket name `module.over-actioned`.
- Foundry `compatibility.minimum: "13"`, `verified: "13"`. `relationships.systems`: `pf2e` (V1 ships only the PF2e adapter; module must no-op cleanly in other systems).
- Nothing blocks play: never prevent ending a turn, moving, or posting a chat card.
- Err lenient: when unsure, count fewer actions, never more.
- Reactions and free actions never fill a pip.
- NPC pips visibility default: **GM only**. Player-owned combatants' pips visible to everyone who can see the combatant.
- Display requires only seeing the combatant (Observer is enough); clicking requires Owner or GM. Observers never get the tooltip or popup.
- All user-facing strings go through `languages/en.json` (`game.i18n`).
- Styling follows the wonsnot palette (sharp corners, `--green` filled pips, `--orange` overspent pips) via Foundry CSS variables fallback.

## Review Focus

1. **Activities that roll Strikes or include movement** (Double Slice, Flurry of Blows, Sudden Charge): must not double count — expect the activity's cost only. Test: `detect strike suppression after activity` in Task 5.
2. **Undo of a token move** (Ctrl+Z) during the turn: expect the movement pips to drop back. Test: `undo subtracts distance` in Task 4.
3. **Speed 0 or missing speed type** (e.g. immobilized, or flying without a fly Speed): expect any movement to count as exactly 1 action (lenient), not Infinity/NaN. Test: `zero or missing speed` in Task 4.
4. **Stale state from a previous turn/round** (refresh, rewinding the tracker, same combatant twice in a row across rounds): expect a fresh zeroed turn. Test: `stale turn key reads as fresh` in Task 2.
5. **No GM connected** when a non-owner-capable write must be relayed: expect a warning notification, not a silent failure. Test: `relay without GM returns no-gm` in Task 6.

---

## File Structure

```
module.json                      manifest (esmodules, styles, languages, socket: true)
package.json                     vitest dev dependency, "test" script
languages/en.json                all strings
styles/over-actioned.css         pips, tooltip list, overspend pip style
scripts/main.js                  entry: init/ready hooks, wires everything
scripts/core/state.js            turn state shape + pure math (spent, click, overspend)
scripts/core/movement.js         pure: distance → actions, move extraction
scripts/core/permissions.js      pure: who sees / clicks / gets nudged / may opt out
scripts/core/adapter-registry.js register/get system adapter
scripts/adapters/pf2e.js         PF2e adapter (budget, message cost, speed, suggestions)
scripts/foundry/settings.js      register settings, user opt-out flag mirror
scripts/foundry/store.js         read/write Combatant flags, GM socket relay
scripts/foundry/detect.js        createChatMessage + moveToken hooks → store
scripts/foundry/tracker-ui.js    renderCombatTracker: pips, clicks, tooltip
scripts/foundry/overspend.js     updateCombatant → popup to the right users
tests/*.test.js                  one per core/adapter file
```

---

### Task 1: Scaffold module, manifest, test runner

**Files:**
- Create: `module.json`, `package.json`, `languages/en.json`, `styles/over-actioned.css` (empty placeholder), `scripts/main.js`, `.gitignore` (`node_modules/`), `tests/smoke.test.js`

**Interfaces:**
- Produces: `scripts/core/constants.js` (create it): `export const MODULE_ID = "over-actioned"; export const FLAG_KEY = "turn";` — pure modules import from here, never from `main.js`.

- [ ] **Step 1:** `git init`, add `.gitignore`, commit the existing `docs/` folder: `git add docs .gitignore && git commit -m "docs: over-actioned design and plan"`.
- [ ] **Step 2:** Write `module.json`: `id`, `title`, `description`, `version: "0.1.0"`, `compatibility {minimum:"13", verified:"13"}`, `esmodules: ["scripts/main.js"]`, `styles: ["styles/over-actioned.css"]`, `languages: [{lang:"en", name:"English", path:"languages/en.json"}]`, `socket: true`, `relationships.systems: [{id:"pf2e", type:"system"}]`.
- [ ] **Step 3:** `package.json` with `"type": "module"`, `"scripts": {"test": "vitest run"}`; run `npm install -D vitest`.
- [ ] **Step 4:** `tests/smoke.test.js`: `expect(MODULE_ID).toBe("over-actioned")`. Run `npm test` → PASS.
- [ ] **Step 5:** `scripts/main.js`: `Hooks.once("init", () => console.log("over-actioned | init"))`. Commit: `chore: scaffold over-actioned module`.

---

### Task 2: Turn state math

**Files:**
- Create: `scripts/core/state.js`, `tests/state.test.js`

**Interfaces:**
- Produces:
  - `TurnState = { round:number, turn:number, movementActions:number, detectedActions:number, manualAdjust:number, overspent:boolean, overspendSeq:number, processed:string[], distances:Record<string,number> }`
  - `freshState(round, turn) -> TurnState` (all counts 0, `overspent:false`, `overspendSeq:0`, `processed:[]`, `distances:{}`)
  - `readState(raw:object|undefined, round, turn) -> TurnState` — returns `freshState` if `raw` missing or `raw.round/turn` differ.
  - `spent(state) -> number` = `max(0, movement + detected + manual)`
  - `pipCount(state, budget) -> number` = `max(budget, spent(state))`
  - `clickPip(state, index) -> TurnState` — pip `index` (0-based) currently filled (`index < spent`) → target spent = `index`; empty → target = `index + 1`. Sets `manualAdjust = target - (movement + detected)`. Nothing else changes.
  - `applyOverspend(state, budget) -> {state, crossed:boolean}` — if `spent > budget && !overspent` → `overspent:true`, `overspendSeq+1`, `crossed:true`; if `spent <= budget` → `overspent:false`; else unchanged.

- [ ] **Step 1: Write failing tests** (`tests/state.test.js`):
  - `fresh state is zero`: `spent(freshState(1,0)) === 0` and `distances` deep-equals `{}`.
  - `stale turn key reads as fresh`: `readState({round:1,turn:2,movementActions:2,...}, 2, 2).movementActions === 0`; same key keeps values.
  - `spec example — corrections stick`: state movement 2 → `clickPip(s,1)` → `spent === 1`, `manualAdjust === -1`; then set movement 2 (recalc) → still 1; set movement 3 → 2.
  - `click empty pip fills up to it`: spent 1, `clickPip(s,2)` → spent 3.
  - `spent never negative`: manual −5 → 0.
  - `pipCount shows extra pips when over`: spent 4, budget 3 → 4.
  - `overspend fires once per crossing`: budget 3; spent 4 → crossed true, seq 1; spent 5 → crossed false, seq 1; spent 3 → overspent false; spent 4 → crossed true, seq 2.
- [ ] **Step 2:** `npm test` → FAIL (module missing).
- [ ] **Step 3:** Implement `scripts/core/state.js` (pure, no Foundry globals; return new objects, never mutate).
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: turn state math`.

---

### Task 3: Permissions

**Files:**
- Create: `scripts/core/permissions.js`, `tests/permissions.test.js`

**Interfaces:**
- Consumes: nothing (plain fact objects so it is testable).
- Produces (all pure; `u = {isGM:boolean, role:number, isOwner:boolean}` where `isOwner` = OWNER on that combatant; `c = {hasPlayerOwner:boolean}`):
  - `canSeePips(u, c, npcVisibility:"gm"|"all") -> boolean` — GM: true; `c.hasPlayerOwner`: true; else `npcVisibility === "all"`.
  - `canClickPips(u) -> boolean` — `u.isGM || u.isOwner`.
  - `canSeeNudge(u) -> boolean` — same as `canClickPips` (observers excluded).
  - `shouldGetOverspendPopup(u, c) -> boolean` — PC (`hasPlayerOwner`): `!u.isGM && u.isOwner`; NPC: `u.isGM`.
  - `OPT_OUT_NOBODY = 99`; `canOptOut(role, optOutRole) -> boolean` — `role >= optOutRole` (Foundry roles: PLAYER 1, TRUSTED 2, ASSISTANT 3, GAMEMASTER 4).

- [ ] **Step 1: Failing tests:** `observer sees PC pips` (`{isGM:false,isOwner:false}`, PC → true); `observer does not see NPC pips by default` (→ false; with `"all"` → true); `observer cannot click or get nudge`; `owner can click`; `GM gets NPC popup, not PC popup`; `owner gets PC popup`; `opt-out by role` (`canOptOut(2, 2)` true, `canOptOut(1, 2)` false, `canOptOut(4, OPT_OUT_NOBODY)` false).
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: permission rules incl. observer/recording account`.

---

### Task 4: Movement math

**Files:**
- Create: `scripts/core/movement.js`, `tests/movement.test.js`

**Interfaces:**
- Produces:
  - `MoveRecord = { distance:number, action:string, isUndo:boolean, isTeleport:boolean }`
  - `extractMove(movement:object) -> MoveRecord` — maps the v13 `moveToken` hook's `movement` argument: `distance = movement.passed?.distance ?? 0`, `action = last passed waypoint's .action ?? "walk"`, `isUndo = movement.method === "undo"`, `isTeleport = action === "displace" || action === "blink" || any passed waypoint .teleport === true`.
  - `addMove(distances:Record<string,number>, rec:MoveRecord) -> Record<string,number>` — teleport: unchanged; undo: subtract from `distances[action]` clamped at 0; else add.
  - `movementActions(distances, speedFor:(action)=>number) -> number` — total `= Σ distances[a] / speed(a)`; if all distances 0 → 0; any speed ≤ 0 or non-finite for a type with distance > 0 contributes exactly 1 (lenient); result `max(1, ceil(total))` when any distance > 0. Use a small epsilon (`1e-9`) before `ceil` so 25/25 = 1, not 2.

- [ ] **Step 1: Failing tests:** spec examples with Speed 25: `10→1`, `30→2`, `55→3`, `25→1`; `split drags don't inflate` (10+10+5 walk → 1); `mixed types` (walk 15 @25 + fly 20 @40 → ceil(0.6+0.5)=2); `undo subtracts distance`; `teleport ignored`; `zero or missing speed` (walk 5 with speed 0 → 1; `undefined` → 1); `extractMove reads v13 shape` with fixture `{method:"dragging", passed:{distance:30, waypoints:[{action:"walk"}]}}`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: movement action math`.

---

### Task 5: Adapter contract + PF2e adapter

**Files:**
- Create: `scripts/core/adapter-registry.js`, `scripts/adapters/pf2e.js`, `tests/pf2e.test.js`

**Interfaces:**
- Produces (`adapter-registry.js`): `registerAdapter(systemId:string, adapter)`, `getAdapter(systemId) -> adapter|null`.
- Adapter contract (documented in a JSDoc typedef in `adapter-registry.js`):
  - `budget(actor) -> number`
  - `describeMessage(message) -> MsgDesc|null` (Foundry-touching; extracts plain data)
  - `costFromDescriptor(desc:MsgDesc) -> {cost:number, kind:"strike"|"activity"|"spell"|"action"}|null` (pure)
  - `speedFor(actor, action:string) -> number` (feet)
  - `suggestions() -> string[]` (i18n keys)
- PF2e specifics:
  - `budgetFromConditions({quickened:boolean, slowed:number, stunned:number}) -> number` (pure, exported) = `max(0, 3 + (quickened?1:0) - slowed - stunned)`. `budget(actor)` reads `actor.itemTypes.condition` slugs `quickened`, `slowed`, `stunned` (`system.value.value`).
  - `MsgDesc = { messageId, actorId, tokenId, contextType:string|null, originType:string|null, actionType:string|null, actions:number|null, spellTime:string|null, actionSlugs:string[], lookupCost:(slug)=>number|null }`. Built from `message.flags.pf2e.context?.type`, `message.flags.pf2e.origin?.type`, `message.item` (PF2e getter; fallback `fromUuidSync(flags.pf2e.origin.uuid)`), item `system.actionType.value`, `system.actions.value`, spell `system.time.value`, `context.options` entries starting `action:`, and `lookupCost = slug => game.pf2e.actions.get(slug)?.cost ?? null`.
  - `costFromDescriptor` rules, in order:
    1. `contextType` in `damage-roll`, `saving-throw`, `flat-check`, `initiative` → null.
    2. `contextType === "attack-roll"` and `originType` in `weapon`, `melee` → `{cost:1, kind:"strike"}`; any other attack roll (spell attack) → null.
    3. `originType === "spell"` and `contextType == null` (the cast card): `spellTime` `"1"|"2"|"3"` → that number; matches `/^1 to 3$|^1 - 3$/i` or other `"N to M"` → N (minimum, lenient); `reaction`/`free`/anything else → null. kind `"spell"`.
    4. `originType` in `action`, `feat` and `contextType == null`: `actionType === "action"` → `{cost: actions ?? 1, kind:"activity"}`; `reaction`/`free`/`passive` → null.
    5. `contextType === "skill-check"` with an `action:<slug>` option: `lookupCost(slug)` number 1–3 → `{cost, kind:"action"}`; otherwise null.
    6. Else null.
  - Strike suppression (Review Focus 1): exported pure `shouldCount(result, actorId, now, suppress:Map) -> {count:boolean, suppress:Map}` — counting an `activity` with cost ≥ 2 sets `suppress[actorId] = now + 30000`; a `strike` for that actor before expiry → `count:false`; anything else counts. Also expose `suppressMovementUntil(actorId)` from the same map so detect.js skips movement for that actor within the window (covers Sudden Charge).
  - `speedFor(actor, action)`: `walk` → `actor.system.attributes.speed.total`; `fly`/`swim`/`climb`/`burrow` → matching entry in `actor.system.attributes.speed.otherSpeeds` (`type`, `total`); missing → 0 (core treats as lenient 1).
  - `suggestions()` → keys `OVERACTIONED.Suggest.Strike|Stride|RaiseShield|Seek|TakeCover`.

- [ ] **Step 1: Failing tests:** `budget` (none → 3; quickened → 4; slowed 1 → 2; stunned 2 + quickened → 2; stunned 5 → 0); `strike counts 1`; `spell attack roll ignored`; `damage roll ignored`; `2-action spell card counts 2`; `variable spell counts minimum` (`"1 to 3"` → 1); `reaction spell ignored`; `feat activity 2`; `free action ignored`; `skill action via lookup` (slug `demoralize`, lookup → 1); `detect strike suppression after activity` (activity 2 at t=0 → strike at t=5000 not counted, strike at t=31000 counted); `registry returns null for unknown system`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implement; `describeMessage`/`budget`/`speedFor` are thin Foundry readers (not unit-tested, verified in Task 9).
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: adapter contract and pf2e adapter`.

---

### Task 6: Settings and store (flags + GM relay)

**Files:**
- Create: `scripts/foundry/settings.js`, `scripts/foundry/store.js`, `tests/store.test.js`
- Modify: `scripts/main.js` (call `registerSettings()` on `init`, `initStore()` on `ready`), `languages/en.json`

**Interfaces:**
- Consumes: `state.js`, `permissions.js` (`OPT_OUT_NOBODY`, `canOptOut`), `constants.js`.
- Produces:
  - Settings (`settings.js`, `registerSettings()`):
    - world `npcVisibility` choices `gm`/`all`, default `gm`.
    - world `optOutRole` choices `1` Player / `2` Trusted / `3` Assistant GM / `99` Nobody, default `99` *(call: spec says auto-fill is on universally; GM grants opt-out)*.
    - client `autoFill` Boolean default `true`; `onChange` and on `ready` mirror to `game.user.setFlag(MODULE_ID, "autoFillOff", !value)`. Setting hint explains it only applies if your role is allowed.
  - `autoFillAllowed(combatant) -> boolean` (settings.js): for each relevant user (PC: non-GM users with OWNER on the actor; NPC: active GMs), if `canOptOut(user.role, optOutRole)` and `user.getFlag(MODULE_ID,"autoFillOff")` → false. Otherwise true.
  - Store (`store.js`):
    - `getState(combatant) -> TurnState` via `readState(combatant.getFlag(MODULE_ID, FLAG_KEY), combat.round, combat.turn)`.
    - `async mutate(combatant, fn:(TurnState)=>TurnState) -> "ok"|"relayed"|"no-gm"` — if `combatant.canUserModify(game.user,"update")`: compute `fn`, then `applyOverspend` with `getAdapter(game.system.id).budget(actor)`, write `setFlag`. Else emit `{type:"mutate", combatantId, combatId, op}` on `module.over-actioned` if `game.users.activeGM` exists, else return `"no-gm"` and `ui.notifications.warn(i18n "OVERACTIONED.NoGM")`.
    - Ops are serializable: `{kind:"click", index}`, `{kind:"movement", value}`, `{kind:"detected", add, messageId}` (Task 7 adds `move`). Pure exported `applyOp(state, op) -> TurnState` (`detected` skips if `messageId` already in `processed`, else adds and appends id; keep `processed` ≤ 50 ids).
    - `relayTarget(users) -> userId|null` pure helper (active GM id or null).
    - Socket listener on `ready`: only `game.user === game.users.activeGM` handles relayed mutates.

- [ ] **Step 1: Failing tests** (`tests/store.test.js`, pure parts only): `applyOp click delegates to clickPip`; `applyOp detected is idempotent by messageId`; `applyOp movement sets movementActions`; `relay without GM returns no-gm` (`relayTarget([{active:true,isGM:false}]) === null`).
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implement settings + store + en.json strings for all setting names/hints and `NoGM`.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: settings, flag store, gm relay`.

---

### Task 7: Detection hooks

**Files:**
- Create: `scripts/foundry/detect.js`
- Modify: `scripts/main.js` (call `initDetection()` on `ready` when `getAdapter(game.system.id)` is non-null)

**Interfaces:**
- Consumes: `getAdapter`, `extractMove`, `addMove`, `movementActions`, `shouldCount`, `mutate`, `autoFillAllowed`.
- Produces: `initDetection()`.

Behavior (runs **only on the active GM client** so each event is counted once; GM can always write):
- `createChatMessage(message)`: active combat started; `desc = adapter.describeMessage(message)`; desc's actor/token must match `combat.combatant`; `autoFillAllowed`; `costFromDescriptor` non-null; `shouldCount` → `mutate(combatant, s => applyOp(s, {kind:"detected", add:cost, messageId}))`.
- `moveToken(tokenDoc, movement)`: token is `combat.combatant.token`; `rec = extractMove(movement)`; skip if inside the actor's suppression window; update `state.distances` with `addMove`; recompute `movementActions(distances, a => adapter.speedFor(actor, a))`; `autoFillAllowed` false → still store distances but don't change `movementActions`.

- [ ] **Step 1:** Add op `{kind:"move", record:MoveRecord, speeds:Record<string,number>, autoFill:boolean}` to `applyOp` (updates `distances`; sets `movementActions` only when `autoFill`) with test `applyOp move recomputes from total distance` (two 10 ft walk ops @25 → `movementActions` 1). `npm test` → FAIL, implement in `store.js` → PASS.
- [ ] **Step 2:** Implement `detect.js` using that op.
- [ ] **Step 3: Verify the v13 `moveToken` payload in a live world:** temporarily `Hooks.on("moveToken", (d,m)=>console.log(m))`, drag a token, press Ctrl+Z. Confirm `passed.distance`, waypoint `action`, and `method === "undo"`. If names differ, fix only `extractMove` and its fixture test, re-run `npm test`.
- [ ] **Step 4:** Commit `feat: chat and movement detection`.

---

### Task 8: Tracker UI (pips, clicks, tooltip) and overspend popup

**Files:**
- Create: `scripts/foundry/tracker-ui.js`, `scripts/foundry/overspend.js`
- Modify: `styles/over-actioned.css`, `languages/en.json`, `scripts/main.js`

**Interfaces:**
- Consumes: `getState`, `spent`, `pipCount`, `mutate`, permissions, adapter `budget`/`suggestions`.
- Produces: `initTrackerUI()`, `initOverspend()`.

Behavior:
- `renderCombatTracker(app, element)` (v13, `element` is HTMLElement) and re-render on `updateCombatant`/`updateActor` (conditions) via `ui.combat.render()`:
  - Active combatant row `li.combatant[data-combatant-id]`: if `canSeePips`, append `<div class="oa-pips">` with `pipCount` buttons; class `oa-filled` for `i < spent`, `oa-over` for `i >= budget`. Glyphs ◆ / ◇. Buttons are `disabled` unless `canClickPips`; click → `mutate(combatant, s => applyOp(s,{kind:"click", index:i}))`; `stopPropagation` so the row doesn't pan to the token.
  - Every `[data-action="nextTurn"]` button in the tracker (player End Turn and GM Next Turn): if `canSeeNudge`, set `data-tooltip-html` (fall back to `data-tooltip` if the v13 TooltipManager ignores it — verify in Task 9) to: remaining > 0 → `OVERACTIONED.Remaining` ("You still have {n} action(s) left") + `<ul>` of localized suggestions; remaining 0 → `OVERACTIONED.NoneLeft` ("All actions used."), no list.
- `overspend.js`: on `updateCombatant(combatant, change)` when the flag's `overspendSeq` increased vs. a per-client cache and `shouldGetOverspendPopup` → `foundry.applications.api.DialogV2.prompt` with `OVERACTIONED.Overspend.Title` / `OVERACTIONED.Overspend.Body` ("This looks like {n} actions — check with your GM?"), single OK button. Never shown to observers.
- CSS: pips square, 0 radius, 1px border `--border-strong`, filled `--green`, over `--orange`, hover outline when enabled.

- [ ] **Step 1:** Implement UI + popup + strings + CSS.
- [ ] **Step 2:** `npm test` → PASS (no regressions).
- [ ] **Step 3:** Commit `feat: tracker pips, end-turn nudge, overspend popup`.

---

### Task 9: Live verification in Foundry

**Files:**
- Create: `docs/manual-test-checklist.md` (the list below, with pass/fail columns)

Install: symlink or copy the repo folder to `{FoundryData}/Data/modules/over-actioned`, enable in a PF2e v13 world with a GM, one player (owner of a PC), and an observer account (stand-in for the recording account).

- [ ] **Step 1:** Run each check; record results in the checklist:
  1. PC Strike with axe → 1 pip; 2-action spell → 2 pips; reaction/free action → 0.
  2. Speed 25 PC moves 10 ft → 1 pip; continue to 30 ft total → 2; Ctrl+Z last segment → back down.
  3. Click a filled movement pip off, move 5 ft more → still corrected count (spec example).
  4. Spend 4 → popup once for the player only; spend 5 → no second popup; click back to 3, then 4 → popup again.
  5. NPC turn: GM sees pips and Next Turn tooltip; player and observer see no NPC pips. Switch `npcVisibility` to `all` → both see them.
  6. Observer sees PC pips update live, cannot click, never sees tooltip/popup.
  7. Quickened → 4 pips; slowed 1 → 2.
  8. Double Slice → 2 pips total, not 4.
  9. GM sets `optOutRole` to Player; player unticks auto-fill → their Strikes no longer fill pips; clicks still work.
  10. Refresh mid-turn → pips persist; next turn → reset.
  11. Disconnect GM, player clicks a pip on a combatant they can't update (if any) → warning, nothing breaks.
  12. Tooltip renders the suggestion list (confirms `data-tooltip-html` vs `data-tooltip`).
- [ ] **Step 2:** Fix any failure in the owning task's file, add a unit test when the logic is pure, re-run `npm test`.
- [ ] **Step 3:** Commit `test: manual verification checklist`.
