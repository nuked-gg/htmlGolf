# Solstice Links

A nine-hole, par-36 3D links golf game set on a golden-hour coast, with a freshly generated course every round. Everything is local — no build step, no network calls.

## Play

Double-click `index.html` (or open it in any modern browser with WebGL enabled).

## Controls

| Action | Desktop | Touch |
| --- | --- | --- |
| Aim | Move mouse · `A` / `D` fine-tune | ◀ ▶ buttons |
| Camera zoom | Scroll wheel — dolly in / out from your golfer (bounded close and far) | — |
| Orbit in flight | Drag on the course while the ball is moving · `A` / `D` | drag on the course while the ball is moving |
| Change club | `Q` / `E` · `1`–`5` · HUD arrows | club arrows |
| Swing | Hold mouse or `Space` to charge, release to hit | Hold **Swing** |
| Pause | `Esc` or the menu button | menu button |
| Sound | `M` or speaker button | speaker button |
| Full-screen map | Click the hole map · `+` / `−` / `R` zoom · drag to pan · `Esc` or ✕ to close | Tap the hole map · drag to pan · pinch to zoom · ✕ to close |

Release in the gold **Pure** window (91–100%) for a full strike; releasing under 5% is a free practice waggle. The dotted arc, ring and landing marker preview a full swing with the current club and turn coral over trouble.

The mouse pointer is a dimpled golf ball. Each shot plays out as a broadcast: the camera follows the ball on its own while your golfer stays at the tee (drag on the course, or hold `A` / `D`, to circle the camera around the moving ball), and when the ball comes to rest the screen dips to black and fades back in with the golfer standing beside it, ready for the next stroke. Before you swing, the scroll wheel dollies the camera in or out from your golfer between set close and far limits. When the ball drops, the camera eases around the flag at a slow, settling pace.

Clicking (or tapping) the hole map in the corner opens the full-screen map. Drag to pan, scroll / pinch (or the `+` / `−` buttons, double-click) to zoom up to 7×, `Fit` / `R` to reset the view, and close it with `Esc`, the ✕ button or the dimmed margin. The map shows the played route, live aim line and landing spot, pin, ball and wind.

## The round

- 9 holes · Par 36 · 3,381 yards (2 par 5s, 5 par 4s, 2 par 3s)
- Every round draws a **fresh random links layout** from a new seed (shown as a short layout code on the title and final cards): hole order, pars, yardages, names, elevations, green sizes and pins, fairway widths, bunkers, ponds, burns, trees, wind and scenery are all re-rolled. The 3rd is always the island par 3.
- Holes twist: gentle bends, sweeping doglegs, S-bends, double doglegs and serpentine par 5s, all kept inside the map and reachable with the five clubs; the minimap and full-screen hole map show each new shape before you swing.
- Wind is shown relative to your aim and pushes the ball in flight
- Rough and bunkers take distance off; the putter is automatic on the green
- Water and out of bounds cost one stroke — drop at the last safe spot
- Best round is saved in `localStorage` on this device

## Files

- `index.html`, `css/style.css` — UI shell and styling
- `js/course-data.js` — club definitions, shared helpers and the original handcrafted nine (fallback/tuning reference)
- `js/course-gen.js` — seeded random nine-hole course generator (layout, turns, hazards, scenery)
- `js/course.js` — procedural 3D course, scenery, lighthouse and animation
- `js/audio.js` — procedural surf, wind, birds, music and sound effects
- `js/game.js` — game loop, input, physics, scoring and modals
- `js/textures.js` — loads the PNG texture assets (with embedded copies for `file://`); `tools/sync-textures.mjs` refreshes those copies after a PNG changes
- `vendor/three.min.js` — Three.js r160 (classic global build, MIT licence in `vendor/THREE-LICENSE.txt`)
- `assets/fonts/` — Instrument Serif and Manrope (OFL, see `assets/fonts/OFL-NOTICE.txt`)
- `assets/textures/` — PNG textures: `soft-dot.png` (trail/particle sprite), `flag-solstice.png` (pin flag), `sign-panel.png` (tee-sign panel) and `turf-normal.png` (tileable ground relief). The hole-shaped ground map and the tee-sign lettering are painted at runtime because they change with every generated layout.
