---
name: Pegasus Operations
description: A near-black control surface with a wine brand accent for live fleet routes, status, and exceptions.
colors:
  asphalt-deep: "#0f0c0d"
  asphalt-base: "#161113"
  asphalt-raised: "#1c1618"
  asphalt-active: "#291e22"
  asphalt-line: "#3d2e33"
  asphalt-stroke: "#5a464c"
  chalk: "#f5f4f4"
  chalk-muted: "#b0abac"
  wine: "#b82054"
  wine-strong: "#a0183c"
  wine-deep: "#7c1428"
  wine-text: "#e0627f"
  focus-wine: "#f4a4b8"
  warning-amber: "#f2c94c"
  survey-cyan: "#61c3d0"
  works-red: "#df735f"
  field-green: "#79b889"
typography:
  headline:
    fontFamily: "Manrope, Segoe UI, sans-serif"
    fontSize: "20px"
    fontWeight: 650
    lineHeight: 1.2
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Manrope, Segoe UI, sans-serif"
    fontSize: "14px"
    fontWeight: 650
    lineHeight: 1.3
  body:
    fontFamily: "Manrope, Segoe UI, sans-serif"
    fontSize: "11px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "Manrope, Segoe UI, sans-serif"
    fontSize: "11px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "0.05em"
  metric:
    fontFamily: "Manrope, Segoe UI, sans-serif"
    fontSize: "22px"
    fontWeight: 650
    lineHeight: 1.15
    letterSpacing: "-0.03em"
rounded:
  control: "6px"
  panel: "8px"
  compact: "4px"
  pill: "16px"
  circle: "50%"
spacing:
  micro: "5px"
  compact: "8px"
  control: "12px"
  panel: "14px"
  section: "18px"
  frame: "24px"
components:
  button-utility:
    backgroundColor: "{colors.asphalt-raised}"
    textColor: "{colors.chalk}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "36px"
  button-utility-hover:
    backgroundColor: "{colors.asphalt-active}"
    textColor: "{colors.chalk}"
    rounded: "{rounded.control}"
  filter-chip:
    backgroundColor: "transparent"
    textColor: "{colors.chalk-muted}"
    rounded: "{rounded.pill}"
    padding: "0 10px"
    height: "30px"
  filter-chip-active:
    backgroundColor: "{colors.wine}"
    textColor: "#ffffff"
    rounded: "{rounded.pill}"
    padding: "0 10px"
    height: "30px"
  search-field:
    backgroundColor: "{colors.asphalt-base}"
    textColor: "{colors.chalk}"
    rounded: "{rounded.control}"
    padding: "0 11px"
    height: "40px"
  operations-panel:
    backgroundColor: "{colors.asphalt-raised}"
    textColor: "{colors.chalk}"
    rounded: "{rounded.panel}"
    padding: "14px"
---

# Design System: Pegasus Operations

## Overview

**Creative North Star: "The Roadworks Control Surface"**

Pegasus treats the city as an active work surface: an asphalt-dark shell holds mineral panels, chalk-like text, road-paint actions, and survey-colored data. The interface is dense, quiet, and continuously operational rather than promotional. Fine boundaries, tight type, and tabular figures make many vehicles readable without turning every datum into a separate card.

The map remains the spatial anchor. Selected routes are repainted in a light wine tint, repeated bands are surveyed in cyan, and exceptions stay adjacent to the map so an operator can move from consequence to vehicle without losing context. Status always has a textual or structural cue in addition to color.

**Key Characteristics:**
- Asphalt shell with restrained mineral surface steps.
- Compact Manrope hierarchy optimized for scanning and numeric comparison.
- Wine carries the brand: selection, active filters, and decisive action. Amber is reserved for warnings; cyan for live or selected data.
- Fine borders and tonal layering at rest; shadows only for floating overlays.
- Responsive density that preserves the map as the primary work surface.

## Colors

The palette pairs near-black neutrals (a faint wine undertone) with soft white text, the Pegasus wine accent taken from the brand mark, and a small set of status signals. Brand marks live in `public/brand/` (white low-poly Pegasus, wine diamond, favicon).

### Primary
- **Pegasus Wine** (`#b82054`, strong `#a0183c`, deep `#7c1428`): The brand accent for selection, active filters, primary buttons, counts, and route actions. White text sits on wine fills (6.2:1). Wine as *text or thin lines* on dark uses the lighter **Wine Text** tint `#e0627f` (5.2:1); the raw wine alone is only 2.8:1 on the ground and must not carry small text.
- **Warning Amber** (`#f2c94c`): Warnings only: long stops, warning severity, the stopped status, and the "field activity" data category.
- **Survey Cyan:** Live fleet data, moving vehicles, selected-data accents, and focused fields.

### Secondary
- **Field Green:** Healthy live status and service-state cues.
- **Works Red:** Critical exceptions and operational failure accents.

### Neutral
- **Deep Asphalt:** The application and grid ground.
- **Base Asphalt:** Menus, map overlays, list rows, and recessed controls.
- **Raised Asphalt:** Navigation, panels, controls, and drawers.
- **Active Asphalt:** Selected navigation and hover surfaces.
- **Asphalt Line / Stroke:** Structural dividers and stronger interactive boundaries.
- **Chalk / Muted Chalk:** Primary and supporting text.

### Named Rules
**The Brand Accent Rule.** Wine marks selection, the active filter, and direct action; amber means warning. Neither is general decoration.

**The Survey Data Rule.** Cyan identifies moving or selected operational data, while green is reserved for healthy live and service states.

**The Redundancy Rule.** Never communicate fleet status by color alone; pair it with text, icon shape, position, or selection structure.

## Typography

**Display Font:** Manrope (with Segoe UI and sans-serif fallbacks)  
**Body Font:** Manrope (with Segoe UI and sans-serif fallbacks)  
**Label/Mono Font:** Manrope with tabular numerals for measurements and metrics

**Character:** A single utilitarian sans serif keeps the control room coherent. Weight, scale, tracking, and tabular numerals establish hierarchy without introducing a decorative display face.

### Hierarchy
- **Headline:** Compact page headings; one per operational view.
- **Title:** Panel, drawer, and map-region titles.
- **Body:** Dense labels and supporting copy, generally 10–12px in implementation.
- **Label:** Small operational metadata; uppercase and tracked only for short status or action labels.
- **Metric:** Large tabular figures for the four turn indicators.

### Named Rules
**The Compact Hierarchy Rule.** Hierarchy comes from a narrow 8–22px working range, not oversized display typography.

**The Numeric Scan Rule.** Distances, speeds, counts, and times use tabular numerals wherever values align or update.

## Layout

The desktop shell uses a fixed 220px navigation rail and a fluid workspace. Within the workspace, a 24px frame contains a four-column metric strip and a primary grid with a flexible map plus a 292px exception queue. Panels use 14–18px internal spacing and a compact 5–12px control rhythm.

At 1080px the navigation rail collapses to 76px and content gutters tighten to 18px. At 820px navigation becomes an off-canvas drawer, controls reach at least 44px, metrics become a 2×2 grid, and map and exceptions stack. At 540px the map keeps a 540px working height, the vehicle summary joins document flow, and secondary controls simplify.

**The Map-First Rule.** On wide screens, the map receives the flexible column and the exception queue remains narrow and adjacent.

**The Density-With-Reach Rule.** Desktop controls may be compact; touch layouts increase primary targets to at least 44px without inflating the entire system.

## Elevation & Depth

The system is flat by default. Depth comes from the asphalt tonal ladder and one-pixel borders; only menus, selected-vehicle summaries, and slide-in drawers cast shadows because they physically float above the work surface. Backdrops use a dark translucent veil.

### Shadow Vocabulary
- **Menu lift** (`0 12px 30px rgba(0, 0, 0, 0.34)`): Small temporary menus above panels.
- **Summary lift** (`0 16px 42px rgba(0, 0, 0, 0.36)`): Selected-vehicle overlay on the map.
- **Drawer cast** (`-24px 0 70px rgba(0, 0, 0, 0.42)`): Right-side drawers.
- **Live halo** (`0 0 0 3px rgba(121, 184, 137, 0.16)`): A restrained status halo, not general elevation.

**The Flat-at-Rest Rule.** Structural panels use tonal contrast and borders, never ambient card shadows.

## Shapes

Corners are contained and practical: 6px for controls, menus, and compact summaries; 7–8px for larger panels; 16px or full circles only for filters, counts, avatars, map points, and status indicators. Borders are one pixel and low contrast. Route geometry uses round line caps and joins to read as painted paths.

**The Contained Corner Rule.** Use modest 4–8px radii for rectangular work surfaces; reserve pills and circles for compact status-bearing elements.

## Components

### Buttons
- **Shape:** Utility controls use a restrained 6px corner and a one-pixel asphalt stroke.
- **Utility:** Raised asphalt surface, chalk text, 36px desktop height, and 12px horizontal padding.
- **Hover / Focus:** Move one tonal step lighter and strengthen the border; keyboard focus is a 2px focus-wine outline with 2px offset.
- **Compact:** Map controls reduce to 32px on desktop and grow to 42px on narrow screens.

### Chips
- **Style:** Unselected filters are transparent with muted text and an asphalt stroke; selected filters become wine with white text.
- **State:** Filters are 30px high with a 16px pill radius and semibold-to-bold active text.

### Cards / Containers
- **Corner Style:** Larger operational panels use an 8px radius.
- **Background:** Raised asphalt over the deep-asphalt workspace.
- **Shadow Strategy:** No shadow at rest; floating summaries follow the elevation vocabulary.
- **Border:** One-pixel asphalt-line boundary.
- **Internal Padding:** 14px is the common panel rhythm, expanding to 18px for metric cells.

### Inputs / Fields
- **Style:** Recessed base-asphalt field, 6px corners, one-pixel stroke, and 40px height.
- **Focus:** The wrapper border shifts to the wine-text tint; the global focus outline remains visible.
- **Placeholder:** Muted and subordinate, but still legible against the recessed surface.

### Navigation
- **Style:** A 220px desktop rail with 43px rows, 6px corners, muted default text, and 160ms color/background transitions.
- **Active:** Active rows use the active-asphalt surface, an asphalt-line border, chalk text, and a wine-text icon.
- **Responsive:** The rail compacts to icons at 1080px and becomes a 280px maximum off-canvas drawer below 820px.

### Operations Map
- **Routes:** Default routes are subdued; selected routes use a light wine-tint line (`#e0627f`) over a dark 10px route shadow. Repeated paths add a 3px cyan parallel band.
- **Vehicles:** Top-down car icons use status color, a chalk outline, and a dark halo; heading follows the route, and selection increases icon and halo size.
- **Motion:** Route width changes use 520ms; camera fitting uses 650ms and becomes immediate under reduced-motion preference.

### Exceptions
- **Rows:** Full-width, border-separated list actions with icon, title, vehicle, detail, and explicit action text.
- **Severity:** Warning, critical, and informational states combine distinct icons and copy with amber, red, or cyan accents.
- **Ordering:** The queue is presented by consequence and remains visually tied to the map.

### Drawers
- **Form:** Right-edge surfaces, 390–420px wide, with a directional cast shadow and dark backdrop.
- **Motion:** Enter over 220–230ms using `cubic-bezier(0.16, 1, 0.3, 1)`; all motion collapses under reduced-motion preference.

### Theme (dark and light)
- **Tokens:** Every surface color is a CSS variable in `src/styles.css`; the light theme only overrides them under `:root[data-theme="light"]` (warm paper `#f1ecec` to `#ffffff` in place of asphalt, ink `#1d1819`, wine unchanged, data colors deepened for contrast). Translucent uses go through the `-rgb` triplets (`rgb(var(--asphalt-900-rgb) / 0.9)`), never hard-coded rgba.
- **Choice:** Dark is the default (brand identity). The choice is stored in `localStorage` (`pegasus-theme`) and applied before first paint by a small script in `index.html`.
- **Map:** Dark uses the CARTO dark vector style; light swaps in the Esri Light Gray raster (with labels) under the operational layers, no `setStyle`. Pegasus labels flip to dark text with white halo; the disc behind each vehicle turns white.
- **Switch (exception to "no pills"):** The theme switch is deliberately a distinct pill: a piece of sky where the moon with twinkling stars becomes a wine sun with rays and clouds. The orb crosses with a spring and stretches; the new theme opens as a circle from the switch (View Transitions). It is the one expressive control in an otherwise restrained interface; under reduced motion everything is instant.

## Do's and Don'ts

### Do:
- **Do** build hierarchy with asphalt surface steps, fine borders, and compact type.
- **Do** keep wine scarce and operational: selected routes, active filters, and direct actions; keep amber for warnings.
- **Do** preserve textual, iconic, or structural status cues alongside color.
- **Do** use tabular numerals for changing fleet measurements.
- **Do** increase target sizes and stack major regions below the observed responsive breakpoints.

### Don't:
- **Don't** surround the map with equal-weight generic cards or reduce it to a decorative thumbnail.
- **Don't** add ambient shadows to resting panels; shadows belong to overlays and drawers.
- **Don't** use pills for ordinary rectangular controls or containers.
- **Don't** add ornamental textures, gradients, or oversized display typography.
- **Don't** expose a status using color as its only signal.

## Login: "A Decolagem"

The login is the one expressive surface in Pegasus; everything after it returns to the operate rules above. It is always nocturnal, regardless of the chosen theme, and uses fixed colors in `src/auth/auth.css`.

- **Scene:** a live Three.js scene (`src/auth/scene/`), loaded only on the login. The brand mark is rebuilt from its 66 facets; the wine diamond is the gate; wine light trails are vehicles on the city grid.
- **State is the animation:** one diamond facet lights per typed character, a refused password shatters and rebuilds the mark, an accepted one opens the gate onto the real system. Every state also has text.
- **Layout is CSS:** `.login-hero` and `.login-gate` reserve the places; the scene measures them. Change position and size there, not in the scene.
- **Glow stays wine.** Trails and lit facets must read as wine, never neon pink; the mark stays the brightest object.
- **Never in the way:** the field works before the scene loads, any click or key skips the exit, and reduced motion or missing WebGL2 gets the still version of the same composition.

## The login's identity inside the panel

The panel shares the login's world at working volume: same night, same wine, same facets, almost no motion.

- **Street map** (`src/map/street-map.ts`): one vector map, two hours of the day. Night is near-black with wine streets, brighter the larger the road; day is warm paper with dusty-rose roads, darker the larger the road, turning white up close. Streets stay well below routes and vehicles; tests guard that.
- **Night sidebar** (`.night`): dark in both themes. Its foot carries the login's own city (`public/brand/cidade.webp`, rendered from the login scene) with four lights running on its streets, compositor-only.
- **Facet material** (`--facet`): hard-cut neighboring wines, never a smooth gradient. Only for the active navigation item, the primary button of a surface, checked boxes, switches and the avatar.
- **Diamond marks:** status dots are small diamonds; the text beside them still carries the meaning. Vehicle and chart colors are unchanged.
- **Gate loader** (`GateLoader`): the eight facets light in turn while the map loads. While data syncs, a light trail runs along the base of the top bar.

## Reading the fleet on the map

- **Groups** (`src/map/vehicle-groups.ts`): vehicles that would cover each other become a diamond with the total. Its eight facets show the mix of states, in order: moving, in service, stopped, no signal, did not run; a minority always keeps one facet. No vehicle is ever dropped, and a lost-signal alert inside a group still blinks on it.
- **Bases** count only who is within 300 m, to the right of the pin. Whoever is outside but hidden by the pin at this zoom gets a second count on its left, "Perto da Base". Pins are asphalt with a wine ring: violet is no longer used on the map.
- **Signal age** (`src/map/signal-age.ts`): hovering a vehicle says when its last signal was. Without a signal on the day shown it is drawn as an outline only, because the place is an old one; the legend counts them.
- **Click** zooms until the group splits; when everyone is in the same spot it opens the list instead.
- **Legend** always names the colors on screen, with counts. The filter counter and the framing follow the "Rodaram / Não rodaram" choice.
- **Light trail** (`src/map/trail.ts`): the real path of the last 30 minutes behind each moving vehicle, never a decorative tail. Cyan, the color of "moving", transparent at the oldest end and lit at the vehicle, with a short pulse running toward it every few seconds. It restarts after a signal gap instead of inventing a path. Vehicles without signal step back: smaller and slightly faded.
- **Opening a vehicle** (`src/map/trace-load.ts`): the stored path of the day shows at once and is replaced when a newer one arrives. One line under the card heading says the age of the path, a slow answer or a failure (with "Tentar de novo"); it is silent when the path is current.
- **Vehicles** (`src/map/vehicle-icon.ts`): one silhouette per fleet type, seen from above. The body carries the state color; glass, cargo, boom and basket stay neutral, so shape says the type and color says the state. Headlights light the ground only at night and only when moving. They grow with zoom.
- **Motion** (`src/map/glide.ts`): a vehicle glides from the previous signal to the last one along its trail and waits there. It arrives within 10 seconds, so the map does not show a place it has already left, and it never goes ahead of the signal. Signal gaps and impossible jumps are not animated. A ring opens when it leaves and closes when it stops. Nothing moves with reduced motion.
- **Right click** opens a small window: "Ver em preview", "Ver na rua" (Google Street View in another tab, no 3D needed) and "Marcar ponto".
- **"Histórico do percurso"** (`DayHistory`, `src/map/day-history.ts`) reads the day in order: totals, one bar with the colors of the "Tempo do dia" ring, then place, trip, place. The place name comes first, the time on the left, the duration on the right; coordinates live only in the point window. A GPS jump is a detail of the trip where it happened, never an event of its own, and its km count when the vehicle really changed place. Rest goes to the footer, with the km driven outside the workday, so the numbers add up. Clicking a place takes the vehicle there and opens its window.
- **Points of the route** (stops, GPS jumps, start, end, base stops) open their window only on click, never on hover; the click also pauses the playback and takes the vehicle there (`src/map/map-point.ts`, `progressAtStop`). Stacked markers share one window. The map moves when the window would be cut off.
- **Planned works** spin like a tornado seen from above, inside the real radius of the work (`src/map/tornado.ts`): one animated image for all of them, from zoom 8.5, redrawn only while one is in view. With reduced motion it stays still.
- **Preview** (`src/map/preview/`): a window with the place in 3D: satellite over real relief, streets at their real width, houses raised from open footprints and the fleet as faceted models. Roof colors come from the photo; wall heights, doors and windows are estimated, so it is a likeness, never a record of a building. It opens as the losango and dives once; houses rise as you get near.
- **Moving in the preview**: "Girar em volta" (the view goes where the mouse goes: right turns right, up raises the camera; right drag pans) or "Andar" (drag looks, W A S D, arrows, on-screen pad or a click on the ground walk; the wheel changes height). Vehicles are larger than life from above and real size on foot. "Voltar ao veículo" shows only after leaving it. Mode, spin and speed are remembered.
- **Route in the preview**: the GPS path is matched to the streets in the browser (`road-graph.ts`); gaps in the signal are cut, never invented. The camera chases the vehicle and keeps the angle the person chose. Stops are a short pause with their duration.
- **Playback** (card and preview): pausing keeps the place and the button reads "Retomar". The day's points (start, stops, end, last signal) are marks on the bar and a list below it; picking one jumps there and, if playing, keeps playing.
- **Framing** (`src/map/fleet-frame.ts`) follows the operation; a few far-away vehicles do not set the zoom.

## Alertas

Two jobs, two pages with the same header (`src/components/alerts/`). **Alertas** is a worklist; **Análises** explains where time and fuel went, and is the only place with those numbers: no drawer or map ranking repeats them. Never mix the two in one screen again.

- **One row per team**, most important first: off plan, lost signal on duty, speeding, overdue maintenance, stop of 3 h or more (`src/map/alert-inbox.ts`). Everything normal (stops of 30 min to 3 h, vehicles just without signal) sits under "Só para acompanhar" and never counts as needing attention. The bell shows the same number as the page: teams that need attention and were not marked as seen.
- **"Só operacionais" is the default** (`fieldOnly`): office, fleet, transport and spare cars are parked for hours as a matter of course, so they leave the list, except for speeding (safety) and off plan (they are on duty that day). The line under the count says how many were left out, "Toda a frota" brings them back, and the bell follows the choice. Marking a group in the team filter shows that group whole.
- **Preventiva vencida** (`withPreventiveAlerts`) is for any vehicle that keeps running (checklist within 7 days), with nothing scheduled and out of the workshop. Only live: today's km would accuse a past day. A record whose km is impossible (over 600 km a day since the last one) is an error in the register, not a delay. The board waits at most 3 s for CGB Frota.
- **Lost signal** uses the map's rule (`hasLostSignal`). Being offline alone is not an alert.
- Every row answers who, where (town), what and since when. The detail sits beside the list, and becomes a bottom sheet when there is no room.
- "Visto" is per alert, not per vehicle: a new stop on the same day comes back.
- **Guidance for the team** (`Orientation`, `server/orientations.ts`) is shared: one file per note, by plate, so two people writing at once never overwrite each other. The field says that everybody sees it; a failure keeps the text in the field, and a failed reading is never shown as "no notes". Deleting asks once more on the same button.
- The list is never cut silently. A cap once hid 70 of the 79 longest stops of a day.
- **Fuel needs data.** A day with no refill in the whole fleet is a day without data, not a day without refuelling: it accuses nobody of stopping without the card, and its km stay out of km/L and cost per km. With no refill in the period, the group Combustível disappears and one line says why.
- **Análises**: an index in two groups, Tempo and Combustível, each item with its number; one analysis at a time (`src/map/analysis-views.ts`). Each one says in a sentence where its number comes from.
- **"Até o primeiro serviço"** (`first-service.ts`): from leaving where the vehicle slept to the first service stop, operational teams only, without surveyors (their work is made of short stops), and only departures from 5 a.m. to noon (before that it is an on-call job). The list is ordered by what goes beyond the usual road time for that distance, so whoever works far away is not accused. Medians, never averages: one odd day must not become the team. A shift carried over from the night, or a vehicle that first shows up on the road, has no known departure and stays out, and so does a day in which the tracker went silent for 30 min or more on the way (`silence.ts`): nobody is accused by lack of signal.
- **"Onde o carro dorme"** (`src/map/bed-stops.ts`) replaced the count of hotels by proximity, in Dia, Período and Mês alike. A bed is where the car spent more than one night (3 h or more between 20h and 5h), outside a base, in the whole history; a stop of the day within 150 m of it counts there, never in the field. The name is the hotel, when there is one, or the town. The text says where the car was and never that the team was idle: a job next door also counts. The hotel layer of the map and the vehicle card still use the map's hotels.
- **Places used by the teams** (`src/map/team-places.ts`, `server/team-places.ts`): checked hotels and restaurants name the lunch (within 80 m) and the overnight stay (within 120 m) on the map, in the day history, in the replay and in "Onde o carro dorme". A service stop next to a restaurant stays service. The list says where the teams sleep: it lives in the private storage and only goes to who is signed in. This repository is public, so never write it in code, tests or commits.
- **Team filter**: the groups of the "Equipes e veículos" panel (group, GOMAN process, base) plus the base select, in the page header, for both tabs. Lists, index numbers, totals and exports all follow it (`src/map/team-scope.ts`); totals are redone from `perVehicle`, never from the fleet sum. Motos sit in their own group, so GERE here counts the same vehicles as in the panel. The bell ignores the team filter.
- **Loading, failed and empty are three different states.** Never show zeros while the day is still loading, nor live zeros for what only exists when the day closes.

## Oficina, documentos e preventiva

- **Source:** CGB Frota, by two read-only functions in its Supabase (`pegasus_oficina`, `pegasus_frota_situacao`; `server/fleet-reader.ts`). Without them, or with it down, nothing about the workshop shows and nothing breaks; documents say that the system did not answer, never that something is missing.
- **Workshop** (`src/map/workshop.ts`): an order has no coordinates, so time joins the two: a stop spent mostly with the order open is a workshop stop, whatever place it is in, except at the planned work itself. Blue (`#5f8fe8`) everywhere: card, map label, ring, history, summary. With the order open, time without movement is workshop, not driving.
- **Orders left open** are common: the car is back at work and nobody closed the order. A whole day with the order open and 20 km or more (5 km when the forecast has passed) is service (`driving`): the order explains nothing that day, alerts stay on, and the card says that it is still open.
- It explains instead of accusing: these stops raise no alert, a vehicle there does not blink for lost signal, and in Programado x Realizado the result is "Carro na oficina", out of the percentage.
- **Documents and maintenance** (`src/map/fleet-care.ts`) follow the rules of CGB Frota; change both or none. The card only speaks of what needs action (expired, due within a week, overdue); "Resumo da operação" has one button that says how many documents there are and the worst of them. A maintenance record with placeholder km never becomes a number of km overdue.
- **Documents window** (`DocumentsModal.tsx`, `server/fleet-documents.ts`): list on the left, file on the right; opens on the one that expires first. The file always comes through the Pegasus server, for whoever is logged in; the original address (permanent, no password) never reaches the browser. PDF and image open there; the rest only downloads. The downloaded file is named after the car and the document.

## Controle de equipes

- **Pendências** (`src/map/team-pending.ts`, `server/plan-pending.ts`) sit above the table as filters with counts: no management, planned without a car, one prefix on two cars, incomplete registration. Each one is fixed where it is shown; a pending item with zero leaves the row.
- **No management** is fixed per coordinator, all cars at once and in a single write (`saveManyChanges`). What the registration already answers is filled in by `fillGerencia` and never asked: the same coordinator with one management elsewhere, or a coordinator who is a manager. Two managements for one coordinator are never guessed.
- **One prefix on two cars** shows the last tracker signal of each: it is what tells the old car from the current one.
- Choosing a car for a planned team opens the usual editor with the prefix already changed; nothing is saved without the person confirming.

## Checklists

- **Page** (`ChecklistsPage`, `src/map/checklist-page.ts`, `server/checklist-period.ts`): it opens on who is running today without a checklist; "Quem repete" is a grid of teams by day, worst first, with the same button of "Comparar dias" in each cell. Structure and marks come from `plan-visits.css`: the two pages must read alike.
- **Only who ran 1 km or more is charged.** A justification of "não rodou" that the GPS denies counts as missing, here, on the card and in "Comparar dias" (`deniesRunning`).
- **Workshop line** (`ChecklistRepairsLine`, `src/map/checklist-repairs.ts`, `server/checklist-repairs.ts`): one line under the summary, for the whole period, and the list in a window. It counts corrective visits with a checklist sent in the 3 days before the entry; "Revisão" is planned and stays out. Three groups, in the order of what can be fixed first: a problem written in the text with everything marked as conforming, no warning, item marked. The text never blames the driver: a defect may appear after the inspection. If a day or a text cannot be read, the visit leaves the count.
- **Never accuse without an answer:** a day in which the fleet system failed leaves the page and is named; a vehicle with no real plate in the tracker (`isPlate`) is listed apart. A car with nothing in the whole period says to check its registration in CGB Frota.

## Programado x Realizado

- **Page** (`PlanVisits`, `src/map/plan-visit.ts`, `server/plan-visits.ts`): each work of the SGPO against the path of the vehicle, for 7 or 14 days and today. A visit is a stop of 15 min or more inside the same region the map draws; sleeping, the base and the support point do not count, lunch at the work does.
- **Say what is not known.** "Sem como conferir" (no place, wrong place, no vehicle) and "Carro sem percurso" stay out of the percentage. The page always says that the GPS is the one answering: "não foi" may also be a wrong place or a team moved elsewhere.
- **"Esteve na cidade"** is for a work with no reliable place: the vehicle made a service stop (no lunch, base or workshop) within 10 km of the town centre. It is not a visit: hollow green diamond, never in the percentage, and the row says that the GPS cannot tell more.
- **Order:** within a day, who did not go comes first; over the period, the teams that missed the most. The day strip repeats the bar in numbers; the diamond is filled only for a visit.

## Repetição de região

- A row is a proven return: the team worked at a place, was at one of the CGB bases, and came back to the same place the next day (`src/map/base-return.ts`). Same place = 1 km, because line work moves along the grid from one day to the next; at least 30 min there on both days and 1 h on one of them, measured from GPS points, not from the stop list (a silent tracker or a lunch on site cuts stops short); a place where the vehicle sleeps two or more nights is never a workplace. A return belongs to the day the team came back, so leaving on the eve of the period still counts. Passing by the base does not count.
- One block per team: a tinted band with name, plate, supervisor, actions and total, then **one line per day**, read as the day happened: day, where and when it started, arrival and departure at the place, where and when it ended, km (`src/map/site-days.ts`). Never put two dates on the same line. What happens after midnight belongs to the next day's line; a base visit that is neither the start nor the end of the day shows under the moment it came before or after.
- Marks are the map's: wine ring = base, filled dot = place, gray ring = anywhere else, joined by a line.
- The km column adds up to the team total. The first day counts only the way back and the last only the way out, because those are the trips a hotel would have avoided; the line says so ("só a volta", "só a ida").
- The map draws base → place in one color. Test this page with the side menu open: the table drops to about 750px.
- **Km** go from the place to the base and back, detours left out (`commuteKm` in `src/map/day-trace.ts`). The hotel comparison is trip by trip and only shows with both costs filled in.
- "Comparar dias" uses the same function, the same history of where the vehicle sleeps (`sleeps` from `/api/vehicle-day`), the same minimum km and the same marks. The two screens must never disagree. Its panel reads the same way: each day from start to end with the same times and marks (`src/map/day-moments.ts`), and one line between days saying whether the team came back. Every time in it is a button that shows on the map where the vehicle was; when the tracker was silent, the notice says which time the position is from. The colored dots on the map are the stops of the day (filled = service, hollow = lunch): each has a balloon, a click, and a line in the day's stop list. Never draw a dot the screen cannot explain. Beside each date, a small checklist button (`DayChecklistButton`): icon and color say whether the checklist was done that day (check, green), sent on a later day or with non-conformities (list, amber), done with a blocking item (list, red), not done (x, red) or justified (dash, blue). It opens the checklist, or explains in one line why there is none. While loading or after a failure it stays neutral: never show "not done" without an answer from the fleet system. Overtime in that panel comes from the time clock of the Gerenciador de Equipes (`src/map/ponto-real.ts`), never from the vehicle: it is computed person by person and then added up and averaged, so one person leaving early does not hide what the others did. The GPS estimate only appears when it differs by 30 min or more. When the vehicle stays in one place from late morning to afternoon the GPS cannot see the lunch: on a day without SI, the 2h of the rule leave the workday (`src/map/estimated-lunch.ts`), always written "almoço estimado", never as a seen lunch; the stop keeps its real length and only the totals lose the 2h. With SI, with a doubtful SI or with no answer from SGPO, nothing is discounted. The usual lunch has two parts: half an hour at a restaurant of the teams' list and, a few minutes away, over an hour parked to rest. Both are lunch (`src/map/restaurant-lunch.ts`): two "Almoço" rows, one total. On a day with no lunch at all, the stop at one of those restaurants is the lunch. Today stays "em aberto". The "Resumo da operação" window opens from the same (i) in Comparar dias and in the vehicle card (`VehicleInsights`, only the day on the map). When the GPS has no workday it still shows the people, since the time clock does not depend on the vehicle. In it, "Hora extra por pessoa" (`PeopleOvertime`) reads the whole week (Monday to Sunday, with arrows), whatever days are being compared: name, week total with a bar, then one column per day. One wine tint, stronger with more overtime; a triangle marks more than 2h in a day, under each day its SI from SGPO. Lunch follows the operation's rule (`src/map/si-rule.ts`): a day with SI has no lunch; a day without it requires 2h, so shorter breaks are flagged ("sem almoço", "almoço 1h04"). The SI field is free text: only 6-digit numbers count, and any doubt reads "conferir SI" and never accuses. The hours stay those of the time clock, never discounted. Saturday and Sunday only appear when someone punched in. Times stay behind "Mostrar horários", remembered. Names are only fetched when that view is open.
- Bases are filters with a bar for their share. Every choice is remembered (`pegasus.repetition`).
- **Replay in Comparar dias** (`ReplayBar.tsx`, `day-replay.ts`): the play button beside each day leaves only that day on the map and the car runs its route again. The bar says the time and what is happening, naming every stop, also the ones the service list leaves out (fuel, hotel, support), with the town. The progress follows distance, so the car rests 1.3 s at each stop: without it an hour at a stop would last one frame. A click on a time in the list takes the car there.
- **Marked section** (`replay-section.ts`): "Marcar trecho" sets A where the car is, "Marcar fim" sets B; both can be dragged. The replay, the lit line and the framing keep to that part. Below the bar: time to go, time there, time back, and the two trips added. Marked only up to the place, the way back is the one that came later that day; a start marked while parked counts from the departure. Time stopped on the way is said apart.
- **Ruler time** (`trip-time.ts`): the typical time for that straight line and the range around it, measured on 6,396 trips of the fleet (moving time only). Always "cerca de", rounded to 5 min above 20, and never a road route.

## Controls

One stylesheet, `src/components/controls.css`, loaded last, owns height, corner, color and state of every control. Screens only place them. Components: `src/components/controls.tsx`.

- **Roles.** *Primary*: facet wine, at most one per surface. *Secondary*: outlined, every other action, including repeated row actions. *Quiet*: icon or text only, for closing and clearing. *Selected*: light wine tint and outline, for anything on, chosen or filtered. On is not an action, so it never uses the facet button.
- **Sizes.** `--control` 34px, `--control-small` 28px, `--control-field` 38px; 42/36/44px on touch. One corner, 6px. No text under 11px.
- **Map layers** (`LayerToggle`) carry a small diamond, hollow off and filled on, so state does not depend on color. **Exclusive options** (`Segmented`) sit side by side: the label names the current choice, never the next one.
- **Checkbox**: 18px square with two cut corners, drawn on the native input, so keyboard, screen reader and the mixed state keep working. **Switch**: only for settings that apply at once.
- **Selects** use the browser's customizable list where it exists and the system list elsewhere. A chosen filter clears in place; "Limpar filtros" appears from the second filter on.
- **Vehicle card numbers** are one ruled table, not a set of small boxes.
