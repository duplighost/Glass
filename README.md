# SHARD — The Bell Spine

A side-view momentum action game. You are not a shooter. You are not clearing
rooms. You are a **living shard of stained glass**, ricocheting through a
collapsing cathedral-city, killing enemies by cutting through them at speed.

> Pinball + Devil May Cry ranking + stained-glass parkour.

You do not walk. You **snap to anchors, charge tension, sling, slice, and
shatter** — and you chain kills before you ever touch the ground.

## Play

Open `index.html` in any modern browser. No build step, no dependencies.

```
# or serve it locally
python3 -m http.server 8000   # then visit http://localhost:8000
```

## Controls

**Desktop**
| Input | Action |
|---|---|
| Hold **Left-Click** | Tether to the nearest valid anchor in your aim direction, charging tension |
| **Release** | Sling — momentum + charged burst |
| **Right-Click / Space** | Midair dash-slash (dash through a Glass Nun's beam to reflect it) |
| **Shift** | Hard brake / slow-aim |
| **WASD** | Subtle air lean |
| **R** | Restart |

**Mobile**
- **Left thumb drag** — aim the tether; release to launch
- **Right thumb tap** — dash-slash
- **Right thumb hold** — brake / slow-aim

## The Core Loop

1. Aim toward a glowing **anchor**.
2. Hold to **charge tension** (gold ring fills around you).
3. Release to **sling**.
4. **Slice** enemies mid-flight.
5. **Bounce** off walls, bells, and pendulums.
6. **Chain** kills before landing — landing ends your chain.
7. Land badly (or touch a candle floor) and you **crack**.

## The Signature Twist — damage is temptation

Your health *is* your damage system. You have three glass layers:

| State | Effect |
|---|---|
| **Clear Glass** | Balanced |
| **Cracked Glass** | Higher damage, wider slash arc |
| **Splinter Glass** | Very high damage, unstable launches |
| **One-Shard** | One hit kills you — but every contact is lethal and your trail itself cuts |

Heal to stay safe, or stay cracked because cracked-you is a monster.
Reliquary motes (blue stars) repair one layer — if you can resist skipping them.

## Style Heat & Rank

Chaining kills and ricochets without landing builds **Style Heat** and your
rank (D → C → B → A → S → SS). Higher chains multiply score. Touch the
ground and the chain resets.

## Enemies & Hazards

- **Choir Moths** — slow floaters; learn to slice midair.
- **Bell Hounds** — patrol platforms and leap; stomp them from above.
- **Glass Nuns** — stationary snipers firing holy-laser lines; **dash through a beam to reflect it** and kill the nun.
- **Bells** — bounce objects; a loud-enough ring emits a killing shockwave.
- **Rose / glass panels** — shatter on impact; some are platforms, some explode.
- **Pendulum blades** — bait them into enemies.
- **Candle floors** — burn if you linger on the ground. Stay airborne.
- **Cracked stone** — breaks under heavy landings.

## Glass Rites (end-of-climb upgrades)

Reach the summit and choose one blessing:

- **Saint's Rebound** — first wall hit after a kill launches harder.
- **Choir Hook** — enemies killed midair briefly become tether anchors.
- **Black Rosary** — the more you crack, the harder you cut.

Rites persist across restarts within a session.

## Level

One vertical climb up the Bell Spine:

1. **Bottom** — safe training: anchors + moths.
2. **Mid** — bell-bounce section with hounds.
3. **Upper-mid** — glass panels, candle floors, pendulums.
4. **Top** — sniper balconies of Glass Nuns.
5. **Summit gate** — reach the rose window with any glass remaining.

## Project layout

- `index.html` — markup + HUD/menus
- `style.css` — stained-glass UI styling
- `game.js` — all game logic (canvas, physics, entities, render)
- `test_harness.js` — headless DOM-stub smoke test (`node test_harness.js`)

Built as a clean HTML5 Canvas prototype — primitive shapes, but the sling
physics carry the feel.
