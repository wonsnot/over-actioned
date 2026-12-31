# Over-Actioned — Design

*Foundry VTT module, Pathfinder 2e first. Module ID: `over-actioned`. (Name checked: no existing Foundry package found. Prior art: "PF2e Manual Action Tracker" tracks actions manually; Over-Actioned differs by auto-detection and the End Turn nudge.)*

## Intent and why

Combat turns drag, and players end turns with actions left unspent when there was still something useful to do. This module tracks how many actions the current combatant has used, shows it as clickable pips on the Combat Tracker, and nudges them (via a tooltip on **End Turn**) with how many actions remain and some generic things they could do with them.

It is a **nudge, not a rules cop**. TTRPGs run on the honor system with the GM as final arbiter, so wherever the module is uncertain it errs lenient and defers to the GM.

## Goals

- Track actions spent per combatant per turn, in PF2e, for **both player characters and GM-controlled NPCs/monsters** (the GM is easily overwhelmed and players won't nudge the GM).
- Auto-detect spent actions from chat cards (Strikes, spells, feats/actions with an action cost) and from movement.
- Show pips on the active combatant's tracker row; owners and GM can click to correct.
- Tooltip on End Turn: "You still have N action(s) left" plus a short static list of generic actions.
- One gentle popup per overspend asking the user to check with the GM.
- Architecture that makes other systems (stretch goal) a matter of adding an adapter.

## Non-goals (V1)

- Systems other than PF2e (architecture supports them; no adapters shipped).
- Smart, character-specific action suggestions. The list is generic only.
- Difficult terrain, per-Stride movement splitting, or exact rules enforcement.
- Tracking reactions or free actions.

## Anti-goals

- Nagging. False "you have actions left" nudges that slow turns down instead of speeding them up. (This is why pips are correctable.)
- Blocking play. Nothing in the module prevents ending a turn or taking an action.
- Revealing NPC action state to players unless the GM opts in.

## Constraints

- Foundry VTT **v13+**, current PF2e system release. (v13 records per-token movement history, which movement tracking relies on.)
- State must sync across all clients and survive a refresh.

## Approaches considered

- **A. PF2e-only, hardcoded.** Fastest to a working module; adding another system later is close to a rewrite (e.g. D&D 5e's action / bonus action / reaction economy doesn't fit 3 interchangeable actions).
- **B. System-agnostic core + system adapter.** *(Chosen.)* Core owns pips, tooltip, overspend popup, movement totals, settings, syncing. A PF2e adapter answers system questions. Slightly more upfront work; the PF2e work is nearly identical to A, and the stretch goal stays realistic.
- **C. Separate module per system.** Most flexible, double maintenance; overkill.

## Decided behavior

### Action budget
- Normally 3 per turn. PF2e adapter derives it from conditions: **quickened +1**, **slowed −value**, **stunned −min(value, remaining budget)** (minimum 0). *(Call: the module only reads stunned; reducing the stunned value is left to the PF2e system/GM. Pips are correctable if it's off.)* There is no "actions per turn" field on the PF2e sheet; this is the "or more as indicated on the character sheet."
- Pips reset at the start of each combatant's turn.

### Movement
- Sum **total distance** the token moved during this turn. Actions = `ceil(distance / speed)`; any movement > 0 counts as at least 1. E.g. Speed 25: 10 ft → 1, 30 ft → 2, 55 ft → 3.
- Use the Speed matching the movement type (land, fly, swim, etc.) where Foundry/PF2e reports it; otherwise land Speed.
- Difficult terrain ignored (lenient).
- *(Call:)* Only the **active combatant's own token, during its own turn** counts. Teleports and undone/rewound moves are excluded. Forced movement of other tokens (Shove, Reposition) therefore never counts, since it isn't their turn.
- Movement pips are recomputed from total distance, not added per drag, so splitting a move into several drags doesn't inflate the count.

### Auto-detection
- Chat cards carrying an action cost (Strike attack rolls, spell casts, actions/feats with 1/2/3-action cost) fill pips automatically.
- Reactions and free actions never fill a pip.
- Generic actions that don't post (Step, Interact, Seek, etc.) are not caught; the user clicks a pip.

### Pips
- Shown on the **active combatant's** tracker row: one pip per action in the budget. Filled ◆ = spent, empty ◇ = available. (Visual style beyond that is the builder's call.)
- **Clickable** by the combatant's owner(s) and the GM: toggles spent/unspent. GM's change wins on conflict.
- **NPC visibility** world setting: **GM only (default)** / everyone. Player-owned combatants are visible to everyone.
- **Manual corrections stick.** State is stored as separate parts: movement actions (recomputed from total distance), detected actions (from chat), and a manual adjustment (from clicks). Spent = sum, clamped at 0. Clicking a pip changes only the manual adjustment, so later recalculation never erases it. Example: moved 30 ft (2), user unclicks one (adjustment −1, shows 1), moves 5 ft more (movement still 2, shows 1), moves to 55 ft (movement 3, shows 2).

### Recording / observer account (critical)
- The group runs a **recording account** that has Observer ownership on all player-controllable tokens and watches everything for the recording.
- Observers must **see pips update live** for every combatant they can see, exactly as players do. They cannot click pips and never receive the overspend popup or End Turn tooltip (those are for whoever is acting).
- The module must not depend on Owner permission for display; only for clicking.
- NPC pips follow the normal NPC visibility setting for the recorder too (no special per-user override). If the GM wants NPC pips on the recording, they set visibility to "everyone."

### Auto-fill permission
- Auto-fill from detection is **on universally** (world setting).
- GM chooses which user role may **opt out** of auto-fill for themselves: Player, Trusted Player, Assistant GM, or nobody. Users at or above that role get a client setting to turn auto-fill off (pips then change only by click).
- *Note:* "Observer" is a per-document ownership level in Foundry, not a user role, and observers can't click pips anyway, so the roles above are Foundry's user roles.

### End Turn tooltip
- *(Call:)* The same tooltip also appears on the GM's **Next Turn** control in the tracker, showing the active combatant's remaining actions, so GM-run NPC turns get the nudge.
- On hover over End Turn: "You still have N action(s) left" + a short static list of generic actions (e.g. Strike, Stride, Raise a Shield, Seek, Take Cover). The list comes from the adapter.
- If 0 left, tooltip says so briefly or doesn't appear (builder's call).

### Overspend popup
- When spent > budget, show a gentle popup ("This looks like N actions — check with your GM?") to the combatant's owner (and the GM for NPCs). **Once per overspend:** fires when crossing over the budget, not again until it drops back to/below budget and crosses again.

### Persistence and sync
- Turn state stored on the **Combatant** document (flags), so all clients see the same pips and it survives refresh.

## Adapter contract (shape, not exact API)

The core asks the adapter:
- action budget for this combatant this turn
- action cost of a chat message (or "not an action" / reaction / free)
- the token's Speed for a given movement type
- generic action suggestions for the tooltip
- (future) how pips should be grouped/labeled for systems with typed actions (e.g. 5e)

## Left to the builder

- Exact detection hooks and PF2e flag paths; how to avoid double-counting where an activity rolls Strikes (e.g. Double Slice: the 2-action feat card plus two attack rolls). Err lenient (under-count rather than double-count).
- Variable-cost spells (e.g. Heal, 1–3 actions): pick a sensible detection; fall back to the minimum and let the user click.
- Who writes combatant flags when the actor's owner can't update the combatant (route through the GM client via socket if needed).
- Pip styling, tooltip styling, popup implementation, localization structure.

