# Over-Actioned

A Foundry VTT module for **Pathfinder 2e** that tracks turn actions, shows clickable action pips in the Combat Tracker, nudges players (and GMs) when actions are left unspent, and gently prompts when a turn goes over budget.

> **A nudge, not a rules cop.** Over-Actioned never blocks ending a turn, moving a token, or posting a chat card. Wherever something is ambiguous, it errs lenient and leaves the final ruling to the GM.

---

## Install in Foundry VTT

1. Open **Add-on Modules** → **Install Module** in Foundry VTT.
2. Paste this **Manifest URL** into the box at the bottom and click **Install**:

   ```text
   https://github.com/wonsnot/over-actioned/releases/latest/download/module.json
   ```

3. Launch your Pathfinder 2e world and enable **Over-Actioned** under **Game Settings → Manage Modules**.

*(Foundry checks that URL for future releases automatically.)*

---

## Core Features

- **Clickable Action Pips (`◆` / `◇`):** Displayed on the active combatant's row in the Combat Tracker, automatically sized to the turn's budget (`3` actions, adjusted for *quickened*, *slowed*, and *stunned*). Extra pips highlight in orange when over budget. Owners and the GM can click pips to adjust, and **manual corrections stick** even when later chat cards or movement trigger a recalculation.
- **Automatic Action Detection:**
  - **Chat cards:** Detects Strikes, spells (variable-cost spells count their minimum), 1–3 action feats/activities, and skill actions. Reactions and free actions are never counted. Multi-part activities (like *Double Slice* or *Sudden Charge*) suppress follow-up Strike/movement double-counting.
  - **Movement:** Sums total distance moved during the combatant's turn and divides by the matching movement Speed, rounded up (`ceil(distance / speed)`, with any movement counting as at least 1 action). Supports land, fly, swim, climb, and burrow Speeds across PF2e v7+ and legacy actor data. Split drags don't inflate the count, undoing a move (`Ctrl+Z`) subtracts distance, and teleports, forced movement on other turns, and difficult terrain are ignored.
- **End Turn / Next Turn Nudge:** Hovering **End Turn** (players) or **Next Turn** (GM) shows how many actions remain along with a quick list of generic options (*Strike*, *Stride*, *Raise a Shield*, *Seek*, *Take Cover*).
- **Gentle Overspend Prompt:** Fires once per upward crossing past the turn budget asking the user to check with their GM (won't nag repeatedly on extra actions or re-pop on refresh). On PC turns with no owning player connected, the GM receives the fallback prompt.
- **GM & Recording-Account Friendly:** Tracks NPCs and monsters just like PCs (hidden from players by default, toggleable to everyone). Observer accounts—such as a streaming or recording account—see live PC pip updates cleanly without being able to click pips or receiving tooltips/popups.
- **Synced & Persistent:** Turn state lives on the Combatant document so every client stays in sync and pips survive a browser refresh (with a clean reset each new turn).

---

## Module Settings

| Setting | Scope | Default | Description |
| :--- | :--- | :--- | :--- |
| **NPC Action Visibility** | World | GM only | Choose whether players and observers can see action pips for combatants without a player owner (*GM only* or *All players*). |
| **Auto-Fill Opt-Out Role** | World | Nobody | Minimum Foundry user role allowed to disable automatic action tracking for themselves (*Player*, *Trusted Player*, *Assistant GM*, or *Nobody*). |
| **Auto-Fill Actions** | Client | On | Automatically fill pips from chat cards and token movement. Only applies if your role is allowed to opt out by the GM setting. |

---

## Compatibility & Roadmap

- **Foundry VTT:** v13 minimum, verified on **v14**.
- **System:** **Pathfinder 2e** (`pf2e`). The module cleanly no-ops in other systems.
- **Architecture:** Built around a system-agnostic core and a thin system adapter (`scripts/adapters/`), so support for other popular TTRPG systems can be added later without rewriting the tracker, state math, or UI.

---

## Development & Testing

Pure logic (turn state, permissions, movement math, state ops, and PF2e rules parsing) is unit-tested in Node with Vitest:

```bash
npm install
npm test
```

For end-to-end verification inside a live Foundry world, see [docs/manual-test-checklist.md](docs/manual-test-checklist.md).

GitHub Actions (`.github/workflows/release.yml`) automatically packages `over-actioned.zip` and `module.json` and publishes a GitHub Release whenever a `v*` tag is pushed.
