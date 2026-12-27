# AI Surf World — Anytime World Engine MVP

A top-down, AI-native surfing simulation game. The ocean is a dynamic world:
waves propagate over a bathymetry height field, shoal, refract and break where
the bottom tells them to. Player and rule-based AI surfers share the same
lineup, read the same ocean, and compete for waves.

**Play it:** https://suitzero.github.io/surf-world/

This is Milestone 1 of a long-term research project: build the surf game
first, then extract the common structure (an Anytime World Runtime) from
several working domains — not the other way around.

## How the ocean works (M1 approximation — not a high-fidelity physics claim)

- Bathymetry: 2D depth grid (128×96, 4 m cells), seeded generators —
  sandbar, straight beach, point break, reef.
- A travel-time field τ solves |∇τ| = 1/c with c = √(g·depth), seeded at the
  offshore boundary by the incoming swell (height, period, direction).
- Phase = ω(t−τ); shoaling amplification follows Green's law (d_ref/d)^¼.
- A cell breaks when it is near a crest and local height/depth ≥ 0.78 while
  the water just upwave is still subcritical — so the break line is a thin
  contour, whitewater (foam) sits shoreward of it, and because c varies
  along the crest the break point sweeps alongshore: peeling.
- Swell arrives in sets (slow amplitude envelope).

## Wave Studio (studio.html) — how each seabed breaks a wave

`/studio.html` is a 3D (WebGL2, no dependencies) bench for *reading* how a
wave breaks over a given bottom. It replaces the "simulate the free surface
and look at it" approach of Wave Lab / Particle Tank with: simulate only what
the bathymetry decides, and draw the shape with a proper breaking-wave model.

- **Crest-line model** (`src/lab/studio/waves.ts`): each wave is a crest
  x = xc(z) on 128 alongshore slices. It moves normal to itself at the linear
  phase speed (refraction), carries energy flux H²·cg·cosθ along its rays
  (shoaling + focusing), breaks at H ≥ γd (γ grows with bed slope) or next to a
  breaking neighbour (this is the **peel**). The Iribarren number at onset sets
  the **breaker type** as a continuum (spilling → plunging → hollow barrel).
  After the lip lands it is a bore; if the water deepens again it reforms.
- **Shape** (`profile.ts`): the front is a curve morphed through keyframes
  SWELL → STEEP → PITCH → BARREL → LAND → BORE, blended with a spilling set by
  hollowness, so the lip really overhangs and the tube is empty air.
- **Views**: LINEUP follows the curling section from the channel, SIDE cuts the
  water at one slice (stencil-filled cross-section, waves travel left→right),
  FRONT looks from the inside, TOP shows the bathymetry (1 m contours) and the
  accumulated **break map** (yellow = spilling, red = plunging).
- **Readout**: break depth, Hb, H/d, ξ, breaker type, and peel speed / peel
  angle per direction (atan(c / v_peel); ~0° = closeout).
- **Seabed reading** (each toggleable): 1 m contours, depth colour map
  (red awash → yellow → green → blue deep), see-through water, and a 2D
  **section panel** (vertically exaggerated bed profile, live surface with
  the curl, where waves broke on that section and at what depth). Tap the
  scene to pick the section; the section is marked across the 3D view.
- **Wave-driven currents** (`currents.ts`, toggle surface / near-bed arrows,
  or FLOW for both): breaking dissipation D = gH³/(4hT) pushes the water
  along the rays, the wave mass flux is returned by a rigid-lid projection
  (div(hU + Qw) = 0), quadratic friction (rough reef > sand). Shows the
  undertow (offshore near the bed, shoreward at the surface), longshore
  currents under oblique swell and rip currents in channels. In the side
  cut a vertical profile of arrows is drawn on the cut plane.
- **Instantaneous flow** (`orbital.ts`, on by default, "with waves (now)"
  toggles back to the average): adds the wave's own back-and-forth, read off
  the drawn surface with the permanent-form relation u = c·η/(h+η),
  w = −c·∂η/∂x. Water ahead of the wave is sucked back to sea, climbs the
  face and is thrown shoreward with the lip; in the side cut arrows follow
  the face itself.
- **Rip lanes** (`rips.ts`, green, with the surface arrows): the averaged
  outflow is much slower than a wave's own back-and-forth, so it is hard to
  see among the other arrows. The strongest outflows are followed through the
  averaged field and drawn on their own, drifting at the speed of the water:
  the easy way out beside a jetty, under a pier or between two bars.
- **Jetty / pier**: the jetty is part of the bed, so crests end on the rocks
  (splash), the lee is sheltered (diffusion stands in for diffraction)
  and a rip runs out along the wall. The pier stands on open piles:
  waves pass, the banks beside it break first, the scoured channel under the
  deck drains as a rip.
- **Reflection / wedge**: oblique energy reaching the wall feeds a second
  crest line that leaves at the mirror angle (K = aξ²/(ξ²+b), Seelig 1983:
  rubble ~0.5, smooth wall ~1). Heights add where it crosses an incoming
  crest, so the peak jacks up beside the wall and breaks first; one wave
  later it meets the next crest further along (shorter period = closer).
- **Terrains are GFL programs** (`src/lab/studio/breaks/*.gfl`, language:
  [suitzero/gfl](https://github.com/suitzero/gfl)). `terrain.ts` compiles one
  and bakes the top of the solid into the heightfield everything else reads.
  Metres, x toward the beach, y up from still water, z along the shore; gray =
  rock, brown = timber, other colours = sand. Rock that stands out of the water
  and joins the beach is recognised as a jetty and reflects according to its own
  side slope; timber posts are recognised as a pier. **CODE** opens the program:
  edit it and the waves follow, errors name line and column, and the program
  can be shared as a link or opened in the GFL playground.
  `src/gfl/` is a copy of the language core (`scripts/sync-gfl.sh` updates it).
- **Forecast** (`forecast.ts`): set what a surf forecast says, in its own
  terms: up to three swells (height, period, compass direction offshore), wind,
  tide, and which way the beach looks. Each swell is bent and resized to the
  edge of the strip by Snell and the energy flux (straight depth lines assumed:
  no islands or canyons), then runs as its own train of crests. Where crests of
  different swells cross, the water is higher and breaks earlier. Offshore wind
  lets a crest stand in shallower water and hollows it, onshore wind tips it
  early (a hand-set factor within ±20 %) and adds chop, whitecaps and spray.
  Tide moves the water level over the same ground. `copy link` keeps it all.
- **Sand over time** (`sand.ts`; gentle beach, sandbar, shorebreak and any
  all-sand GFL program): keep the forecast going for up to 180 days, scrub back
  through the days, the day 0 bed stays dashed in the section panel. A coarse
  averaged model (2 x 3 m): the mean profile follows a rule (the bar walks to
  the depth where the present swell breaks, fast in big surf and slowly in
  small; low long swell puts the sand back on the beach), the pattern along the
  shore grows by itself from waves, mean flow and transport, so rips cut
  themselves, wander with an angled swell and fill in small surf. Sand is
  conserved. Rates are set by hand to plausible magnitudes, **not calibrated to
  a real beach**; the m³/day drift is the CERC rule of thumb.
- Terrains: gentle beach, sandbar with rip, reef A-frame, point, slab,
  shorebreak, jetty, wedge, pier. Slow-mo, sets.
- **Explainer** (`why.html`, `why.ts`, Korean): a self-running three
  minute presentation of why waves break and why bigger ones break further out.
  Each shot is this same engine over a purpose-made seabed, labels read their
  numbers off the model. Space / arrow keys, optional browser voice,
  `?clean` hides the controls for screen recording. The two arrows in part 3
  (crest water against wave speed) are a drawing, not a measurement.
- Verification: `tests/studio.test.ts` (breaker type and peel follow the
  bathymetry, mirror symmetry, determinism, real overhang in the mesh,
  undertow / rip / longshore current directions, flow around the crest,
  jetty shelter and rip, pier banks) and `tests/studio_forecast.test.ts`
  (refraction, tide, wind, crossing swells, bar out and back, rips form and
  fill, drift direction, sand conserved).

## Controls

- Paddle: WASD / arrow keys, or drag on the ocean (touch or mouse).
- Takeoff: paddle hard toward shore on a steep face, or press SPACE.
- World controls: bathymetry, swell height / period / direction, tide,
  AI surfer count (0–8), restart with a new seed.

## Tasks

- [x] S01 Game client (HUD, controls, measured FPS / sim ms)
- [x] S02 Bathymetry generator (4 seeded terrains)
- [x] S03 Basic ocean solver (propagation, shoaling, breaking, peeling)
- [x] S04 Wave visualization (depth map, crests, foam)
- [x] S05 Surfer dynamics (paddle, takeoff, ride, wipeout)
- [x] S06 Rule-based agents (catch waves using only current observable state)
- [ ] S07 High-fidelity teacher model hookup (SWASH / XBeach class)
- [ ] S08 Dataset pipeline
- [ ] S09 Neural Ocean Model
- [ ] S10 Neural inference runtime
- [ ] S11 Physics / Neural comparison
- [ ] S12 Hybrid correction
- [ ] S13 RL surfer training
- [ ] S14 Future rollout executor
- [ ] S15 Anytime compute control
- [ ] S16 Distributed workers
- [ ] S17 Public demo (this page)
- [ ] S18 Runtime refactoring (extract common interfaces from real code)

## Verification (tests/)

1. Same swell breaks at different locations on sandbar vs straight beach.
2. Reversing the swell angle sign flips the peel direction.
3. Wave speed in shallow water is slower than in deep water.
4. Bathymetry is deterministic per seed.
5. A rule-based AI catches at least one wave in a bounded headless run.
6. Whole-world determinism: same seed + inputs → identical trajectories.

## Develop

```
npm install
npm test        # vitest verification suite
npm run build   # tsc + vite build into dist/
npm run dev     # local dev server
```

Dependencies: vite, typescript, vitest. Nothing else.
