<div align="center"><img width="100%" src="https://capsule-render.vercel.app/api?type=waving&color=0:0d1117,50:7c3aed,100:06b6d4&height=220&section=header&text=INDORE%20LIFE&fontSize=64&fontColor=ffffff&animation=fadeIn&fontAlignY=38&desc=Indore%2C%20but%20playable&descAlignY=60" alt="Indore Life" /><br/><b>Indore, but playable. A persistent co-op life-and-crime sim where the NPCs remember you.</b><br/><br/><img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" /> <img src="https://img.shields.io/badge/Phaser-8B5CF6?style=flat-square" alt="Phaser" /> <img src="https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js" /> <img src="https://img.shields.io/badge/WebSockets-06b6d4?style=flat-square" alt="WebSockets" /> <img src="https://img.shields.io/badge/SQLite-003B57?style=flat-square&logo=sqlite&logoColor=white" alt="SQLite" /> <img src="https://img.shields.io/badge/Docker-2496ED?style=flat-square&logo=docker&logoColor=white" alt="Docker" /></div>

---

# Indore Life

A persistent, private co-op life/crime simulation in a compressed Rajwada–Sarafa neighbourhood. Phaser renders the world; an authoritative Node server simulates residents and saves the town in SQLite. All residents and businesses are fictional adaptations.

## Run

Requires Node.js 24 or newer.

```sh
npm install
npm run dev
```

Open **http://localhost:5173**. The Oakawol Studios intro leads to the Life Sim title menu. Choose **Continue** to open your previous save directly, or **New Save** to create a town or join friends. The intro can be skipped with a click, Enter, Space or Escape. **Quit** closes the tab when the browser allows it, otherwise it shows an exit screen. Share your town's six-character invite code to play together. Friends must open the same server, not their own localhost. On the same Wi-Fi, use `http://YOUR-COMPUTER-LAN-IP:5173`; allow the development server through your local firewall if needed. Up to four player identities can share one town. Continue in the original browser to restore your identity.

For production:

```sh
npm run build
npm start
```

Open **http://localhost:8787**. The Node server serves the built client and WebSocket endpoint. For internet play, deploy the included Dockerfile behind an HTTPS reverse proxy with WebSocket upgrades, set `PUBLIC_ORIGIN`, and persist the container's `/data` volume. Vite development mode is for local/LAN use.

## AI providers

Copy `.env.example` to `.env`, configure the provider keys you use, and restart the server. Keys stay on the server. Missing keys retain authored offline dialogue and autonomous simulation behavior. Conversation panels show whether the service is configured, connected, or using offline replies.

AI requests use these routes:

| Activity | Provider and model | Server key |
| --- | --- | --- |
| Nearby, typed NPC conversations | Z.AI (Zhipu AI), `glm-4.7-flash`; Gemini `gemini-3.5-flash-lite` when Z.AI is busy or temporarily unavailable | `ZAI_API_KEY`, `GEMINI_API_KEY` |
| Phone Messages and social conversations | Gemini `gemini-3.5-flash-lite` first (fastest), then `gemini-3.1-flash-lite`, then Z.AI `glm-4.7-flash`, then authored dialogue | `GEMINI_API_KEY` (or `GOOGLE_API_KEY`), `ZAI_API_KEY` |
| Background work email, random events, gang events and social planning | Kilo Gateway, `kilo-auto/free` | `KILO_API_KEY` |

Nearby NPC chat uses OpenAI-compatible messages for both providers. It preserves the NPC system prompt, keeps at most the latest 12 dialogue messages, and drops older messages to stay within 20,000 characters. Z.AI allows one in-flight request: a second request goes straight to Gemini. A Z.AI rate limit, server/network error or six-second timeout also falls back to Gemini. Debug logs identify the chosen provider and routing reason without conversation text or credentials.

Configure request/token/daily budgets separately for each provider. Budget reservations persist in SQLite. Requests have bounded queues, timeouts and cancellation, with authored responses when no usable provider is available. Player conversations take priority over background planning. The authoritative simulation validates every proposal; stale background proposals are discarded. Nighttime event proposals run at most once per 60 game minutes and 60 real seconds per active room, with one request pending per room.

## Controls

- **WASD / arrow keys:** walk or drive. Hold **Shift** to run on foot. Mobile uses the on-screen joystick.
- **E / touch action:** use the nearest door, prop, person or animal.
- **F / vehicle button:** enter or leave a nearby vehicle.
- **P / phone button:** open your phone. Map destinations place a waypoint.
- **I / Bag button:** open Inventory directly. Eat carried meals, drink bottled water or other drinks, use medicine, and feed an owned pet standing nearby. Gameplay shortcuts stay inactive while typing into chat or another text field.
- **V / Town view:** open the map with readable place names. Click/tap anywhere to place a waypoint, or select a building to mark its entrance. Drag to pan; use the zoom buttons or mouse wheel to zoom. V or Escape returns to your character with the waypoint saved. Small screens start closer so labels remain readable.
- **Space / WorkPlace task button:** perform your job task at the appropriate workstation.
- **Escape:** cancel furniture placement. Buy furniture in Home, then click/tap the room floor.

Clicking ordinary ground also places a waypoint. Click people to talk and nearby entrances to enter; these interactions keep priority over placing a pin.

The HUD minimap shares its destination with the phone and town maps. It shows your live position, home, workplace, and a walking route; indoors it switches to the room floor plan and guides work routes to a reachable station. Home and Work shortcuts set a destination, delivery routes follow the current parcel and return to dispatch after handoff, and resident, pet, and vehicle pins follow their movement. The **💀** shortcut marks the secret alley entrance beside Rang Tailors. Tap the map to expand it or × to clear the route.


WorkPlace explains the exact requirement for starting each task. The phone, E interaction, and Space use the same station rules for all nine careers, including bartending and the delivery desk at Patel Motors. Finish tasks beside the station to get paid; courier parcels and recipient stock change only when the handoff finishes. Your chosen character stays consistent throughout tasks, including seated work and emergency responses.

Buy clothing at the public front counter of **Rang Tailors** while a tailor is on duty. Press **E** beside the counter or open **Local Shops** inside the shop to see its catalogue: five everyday outfits and uniforms for all nine careers. Your Wardrobe starts with zero purchased clothes; each purchase adds that garment to both Inventory and Wardrobe, where you can wear it. Your arrival outfit remains available. Owning the required uniform makes it equip automatically during scheduled shifts, then restores your everyday outfit afterwards. Reporting for duty without it brings one manager email warning, followed by a **₹60 deduction after 15 actual game minutes on duty** without the uniform, at most once per shift. Paused or disconnected time does not count.

NPC food delivery uses fixed home or workplace addresses, with approximately equal demand from both. Residents order only while physically at the address and when a rider can reach them before they need to leave. Fifteen scooter riders cover morning, middle and evening shifts, with capacity limited to two outstanding NPC orders per fit scheduled rider. Riders physically collect, drive, park and hand over each meal. After a handoff, a rider walks back to the company scooter and returns it to Aangan before collecting another order; this return journey survives reloading. Route and queue estimates appear in the Food app, which shows NPC order counts separately from private player orders. Urgent needs cancel invalidated orders with a single refund; residents without capacity use home meals or packed food. Player deliveries continue to follow the player's current location. The 18-item menu appears in the dine-in menu, Food app and inventory, with distinct art for every dish and drink.

Drinks include chai, coffee, a ₹12 water bottle, ₹35 nimbu pani and ₹50 sweet lassi. They restore the separate **Water** need; a plain bottle restores up to 55 water without adding hunger. Food and drinks delivered to a player stay in Inventory until the player chooses **Eat** or **Drink**. Delivery costs **₹10 plus ₹3 for each started 10 steps** of the actual walkable street route from Aangan to the recipient's exterior meeting point. The fee appears before ordering, applies once per order, and is saved with that order; moving afterwards does not silently change the amount paid.

Residents collect their own vehicle, pull out onto the road, and park in a free grass bay near their destination before walking to the door. Home and workplace parking keeps entrances clear and reserves separate spaces for arriving vehicles. Journeys and parked vehicles survive reloading. Cars, vans, SUVs, pickups, auto-rickshaws, motorcycles and scooters have distinct pixel art and paint colours. New towns begin with two established private commuters; residents can save wages toward showroom purchases, while delivery staff use assigned company vehicles.

Your home exit is at the bottom centre of the room. Talk to people in person and exchange numbers before messaging remotely. Residents stop for nearby conversations; people on duty or running an errand keep it to two brief replies before returning to their task. Appointments use the shared game clock. The host can click the HUD speed button to pick 1×, 3× or 5×, or pause/change speed in phone settings. The clock, NPC movement, needs, deliveries and work all advance together using small simulation steps; paused conversations work while world actions wait for resume.

The phone uses a handset view with apps for everyday life, work and nightlife. Wardrobe holds your purchased clothing. Food offers Indian, South Indian, Chinese and Italian meals plus hydrating drinks from Aangan Family Restaurant, with physical rider deliveries. Local Shops shows restaurant and essential supply stock, and opens the clothing catalogue when you are inside Rang Tailors. Work email holds manager instructions and replies. Pets and Car show the town's real animals and vehicles. Street birds, leaves, kitchen steam, working screens and evening lights animate around the residents' simulated routines.

Daylight follows the shared game clock: sunset fades smoothly from 18:00 to 20:00, streets settle into indigo overnight, and dawn returns from 05:00 to 07:00. Streetlights and doorway lamps cast soft, warm pools of light, with glowing windows and restrained shop accents. Labels stay readable and interiors retain room lighting through the night.

## Nightlife and taxis

**Sarafa Social** opens 16:00–24:00, **Nagar Taproom** 18:00–02:00, and **Pulse Nightclub** 20:00–04:00. Visit the staffed counter and press E or the touch action to buy drinks. The Nightlife app shows hours and venues; Inventory lets you consume carried drinks. Residents visit during free time, meet in small groups, drink or choose soft drinks, dance, and return home for rest. Bartenders, servers, security and a DJ have real rosters and homes.

Beer, wine, spirits and cocktails raise intoxication by 18, 24, 32 and 28 points respectively. Tipsy begins at 20, drunk at 45 and heavy intoxication at 75. Alcohol fades by 12 points per active game hour; water and coffee do not instantly sober anyone. Heavy drinking can cause a hangover, while reaching 100 causes a medical blackout. Intoxication affects movement and driving. Most drinking residents walk or use a taxi; a small minority risk driving.

Travel offers two physical yellow taxis operated by six drivers. Choose a destination, wait at the marked pickup, then board when the taxi arrives. The quoted fare is **₹25 plus ₹3 for each started ten road units**, reserved from cash then bank. Cancelling before boarding or a failed pickup refunds the reservation once. During a journey, request a safe stop from Travel. Drivers, passengers, fares and journeys survive reloading.

Police must actually witness a drunk driver moving before issuing a DUI case. A first conviction costs **₹1,000 and 12 game hours in custody**; repeats cost ₹2,000, then ₹3,000, with 24 hours in custody. Available cash pays part of the fine and the balance appears once in **Bills**, where it can be paid from cash or bank. Parking, reloading and repeated police observations do not duplicate the same charge.

## Relationships, dates and shared homes

Friday and Saturday evenings attract about 70% of eligible off-duty adults across the evening, with staggered arrivals and capacity limits. Visits after midnight belong to the preceding evening. Residents keep their work, sleep, budget and emergency obligations.

Adults may approach nearby eligible adults with a dating or casual invitation. Offers expire after 30 game minutes. Use **Accept** or **Decline** in the notification or relationship panel: dialogue never accepts a milestone. Dating is exclusive; casual encounters leave relationship status unchanged. Kissing, making out and private fade-to-black encounters require mutual consent and sober, available participants. Family and existing commitments block incompatible invitations.

Accepted dates persist through travel, meeting and socializing; the phone shows progress and allows cancellation. Follow the destination yourself while your partner travels around their obligations. Player movement and work stay under your control.

Moving in is a separate agreement and requires a free eligible bed. Household records retain previous accommodation. **Move out** or a breakup restores valid housing and reconciles future rent. After moving in, a separate **Share wages** agreement opens a joint account. Future employment earnings go there; existing cash and savings stay personal. Both partners can deposit, withdraw or spend joint funds, with attributable transaction history and no overdrafts. Ending sharing restores personal payroll and divides the remaining balance equally, assigning an odd unit consistently.

Existing saves migrate without resetting adult relationships, homes, jobs, balances or nightlife visits. Invitations, dates and joint banking details are visible only to their participants. Milestone and money commands have durable receipts so reconnecting or retrying cannot duplicate an acceptance or transfer.

## Night locks and the underworld

Most building entrances lock from **22:00 until 06:00**. Nightlife venues instead follow their posted opening hours, and Aangan Family Restaurant admits diners from 06:00 until midnight. Residents retain keys to their home and workplace; owned businesses remain accessible to their owner, and exits always work. Locked doors display a lock and explain the required tool. Normal NPC routines use their own keys.

The **Underworld** phone app sells a ₹75 lockpick set and a ₹160 worn crowbar. Payment reserves a physical delivery; nothing appears instantly in Inventory. An anonymous visiting courier walks in from the edge of town, meets the player outside, hands over the package, then walks away and disappears. This visitor has no household, contacts or permanent NPC slot. Pending orders and completed handoffs survive saving, with no duplicate charge or item grant.

Stand at a locked door and press **E**, or use a carried tool from Inventory. Lockpicks take 12 game minutes; crowbars take 5 and make noise. A tool is consumed when the attempt starts, and moving away interrupts it. An opened lock stays broken for that night. Breaking in can draw police investigation under the existing witness rules.

Inside a building broken into that night, find the small valuables cache and press **E** to search. Each place contains only **one or two modest items per night**, shared by everyone in the town. Repeated searches and reloads cannot replenish an emptied cache. Owners cannot loot their own property.

Rang Tailors looks like an ordinary clothing shop from the street. Follow the **💀** map marker to the side alley and press **E** at its secret gate. The gate leads to a physically separated back room, where the dealer buys carried watches, old handsets and small ornaments. Sales work only at this counter after using the secret entrance. The public front door and the phone app cannot sell loot remotely; leave through the concealed gate when finished.

**Malwa Riders** and **Sarafa Crew** each have eight dedicated adult residents living in a concealed underground base, with individual bunks, kitchen, bathroom, meeting area, lab and supplies. Their associates retain their daytime businesses. Open **Underworld** after **20:00**, find a recruiter, physically deliver the introductory parcel, and return to earn an invitation. Joining requires an explicit choice: it ends your normal employment while keeping your home, rent, debts, fines and career history. Leaving permits legal job applications again. Discovered hatches near Patel Motors and Sarafa lead to the underground rooms; members may enter during the day while operations are closed.

Gang work runs **20:00–06:00**. Lab tasks pay **₹300** after 20 actual minutes at a workstation, at most twice nightly. Collect drug packages at the underground supply counter and meet an assigned adult buyer for **₹450**, at most twice nightly. Personally participate in an assigned rival clash, survive, and return to your leader or counter for **₹600**, once nightly. Clash participation requires at least five minutes nearby and ten damage to an assigned rival. Maximum base earnings are **₹2,100 per night**. Midnight, changing gangs and reloading do not reset limits. Packages, buyer cash and gang funds are reserved; cancellation refunds unused reservations without paying wages. Offline time earns nothing, and unfinished work expires at dawn.

Rival crews attempt street confrontations every 30 game minutes at night when healthy members are available; visible rivals can also clash where they meet. Gunfire can hurt civilian NPCs, who flee; police and ambulances respond. Individual wanted stars require observed crimes or evidence. Separate gang heat reaches **increased investigations at 30/100** and **raid eligibility at 60/100**. Officers must witness use of a secret hatch or follow an identified suspect before a base is discovered. Up to two officers physically raid a discovered base once per gang per night, seize encountered stock and contraband, and arrest offenders caught with evidence. Membership alone does not cause arrest. Player-target damage continues to respect the room’s PvP setting.

## Simulation

The town has **145 adult residents**, including 16 dedicated gang residents, across 36 surface buildings, 16 ordinary homes and two underground bases. Each employed NPC works five days of at most eight hours, with staggered days off, eight hours reserved for sleep, meals and free time. At least six officers and three paramedics are scheduled around the clock. Software staff work weekdays 09:00–17:00, stagger home days around shared laptops, and eat packed lunches at the office so Narmada Tech stays visibly staffed. Jobs, money, food, water, sleep, hygiene, wages, rent, stock, debt, relationships and incidents persist across restart.

Employed residents earn six paid units through actual productive work. Delivery routes, police patrols and emergency responses count as work; meals, rest and ordinary commutes do not. Overnight shifts retain their starting workday, so midnight or reloading cannot pay them twice. Unemployed NPCs earn up to **₹200 per game day** through completed freelance tasks. These payments advance only with the active town simulation.

Residents limit paid restaurant food to **60% of their daily salary**, or 60% of the ₹200 daily freelance target, and their available cash. Unemployed residents earn that target by completing four 30-minute laptop tasks at home; interrupted progress is saved, and unattended time earns no income. Each new NPC food portion includes a **₹12 water bottle**, for both dining in and delivery. Food, water, delivery fees and unpaid table bills all count toward the budget, reserving **₹37 for a basic meal and water in each remaining meal window**. Residents choose cheaper filling dishes or eat at home when they cannot afford the combined meal and water. Saved spending survives reloading and order-history pruning; cancelling a prepaid delivery refunds its charge once. Existing orders keep their saved price. Players choose their own food and drinks and are not subject to the NPC allowance or automatic water bundle.

Water decreases as the shared clock advances and decreases more slowly during sleep. Prolonged dehydration damages health. Residents manage thirst using carried drinks or their household sink; players use their own carried drinks. Existing saves receive the new Water need at 85 without resetting other needs, and receive missing drink stock without refilling already sold-out items. Paused or disconnected players neither drink automatically nor lose water.

Most player contracts pay 65% of the base career rate across six completed tasks, with ten-hour shifts and six workdays. The new bartender career instead works Monday–Friday, 16:00–24:00, starting at ₹422 per completed day, with its own uniform, coworkers, manager emails and promotions. A software developer starts at ₹585 per day; rent and utilities cost ₹1,800 per week. A missed or unproductive online shift first brings a warning, then deductions of ₹80, ₹160 and at most ₹240 per reviewed shift. Repeated failures can add up to two unpaid hours and a seventh workday. Completing productive shifts reduces the added hours. Partial onboarding days and disconnected time do not create absence penalties.

Software developers can work from their own **home laptop on up to two days per Monday–Sunday week**. Start a task beside it during your normal shift to reserve a home day, then finish the task for a manager verification email. Starting uses the day even if a task is cancelled. WorkPlace shows the saved weekly counter, verification status and route to the laptop; reloads and job changes cannot refill the allowance. Home and office tasks share normal pay, the six-task daily limit, attendance and uniform rules. Software NPCs also use home laptops on scheduled days, with shared households staggering their turns; only actual productive attendance earns wages.

Every rental has a resident landlord who appears in Messages with a daily rent reminder and a receipt or missed-payment notice when the weekly bill is settled. Buying a home ends its tenancy and future reminders; offline time still suspends the due date. These business contacts do not increase friendship trust.

Joining any of the nine careers introduces two actual coworkers in Messages with task tips and conversation about the boss. A coworker checks in once on later scheduled workdays; changing jobs updates the crew without deleting old conversations. Phone AI receives the real role, task, contract and landlord payment context.

Your manager sends contract, assignment, review, deduction and company notice emails in the Work email app. Replies stay in your inbox. A configured AI provider can write the manager’s messages and responses; authored messages remain available when AI is unavailable. Home-work approval and verification emails always retain their exact server-recorded day and weekly allowance.

The surface building plots keep their footprint and front apron clear of straight streets with right-angle junctions and marked pedestrian crossings. The 16 homes have address-specific floor plans and finishes; workplaces have equipment suited to their business. Every bathroom has tiled walls and a walkable doorway, with nearby walls fading while you are inside. Existing towns receive layout updates on load while keeping purchased or moved furniture and resident progress. Characters covered by a changed plot or prop move to a nearby open position.

Aangan apartments house three new roommates: Mira Sethi (grocer), Nikhil Mehra (pub server) and Sahil Qureshi (taxi driver). The main room keeps one bed for the player; a separate guest wing keeps three more beds for co-op players. The four other apartment buildings each gain six dedicated beds. Existing residents, player partners, furniture and bed assignments survive migration, with replacement roommate beds added when an established occupant already uses their intended bed. Household members have separate, consistent bed assignments; moving in requires a free eligible bed, and occupied households retain enough beds when selling furniture. Sleeping starts after they reach the bed; the character lies on its pillow under the blanket. Moving wakes the player immediately. World labels use separate high-resolution text textures while the artwork keeps pixel filtering.

The town has **145 residents**, including 15 food riders, 27 officers, 15 paramedics, eight gang enforcers and two freelance housemates in the craft home. NPCs follow work, meals, rest and social routines. Longer commutes use their actual parked cars or scooters, then continue on foot after parking. Aangan Family Restaurant has nine dining tables with 36 seats and clear aisles. Waiters visit seated diners to take orders, collect prepared dishes from the kitchen, and serve and charge each customer once. Diners eat before returning to work or their other routines; orders that become unaffordable are cancelled politely before payment. Meal and payment progress survives reloading. Activity labels are hidden inside the restaurant, while brief order and service dialogue remains visible. The former poha shop is a craft market and Sarafa is a community hall. Contacts shows each resident's current location and activity; Find resident places a waypoint at their position or building entrance. Existing saves receive additive migrations without resetting decorated rooms, money or paid receipts.

Legal NPC careers pay for six earned units of 12 productive minutes, with the same uniform supplements, perfect-shift/week bonuses and promotion thresholds as player careers. Attendance, commuting and recovery are tracked separately from productive tasks. Promotions increase daily rates by 12% per level while operational job names stay stable. Career records track titles, daily rates and recent earned pay; financial records remain private in snapshots for other residents. Uniform and attendance fines appear as itemized bills; hospital incapacity is excused and custody is unexcused. Initial required uniforms are issued once. Home laptop reservations are shared with remote workers. Each of the 16 surface homes has a television for up to three seated viewers, with 45-minute sessions and a 90-minute daily limit after duties and urgent needs.

On-duty police patrol three districts using six police cars shared between patrol and reinforcement crews. Wanted levels 1–2 request one officer, level 3 two, level 4 four and level 5 six, with at most one car per two officers (and one for a single officer). Officers physically collect and leave their vehicles and seek arrest first; armed force requires actual armed aggression. Witnessed crimes establish warrants that capable officers can recognize on sight. Teams share observed last-known locations and search when sight is lost. Anonymous reports trigger investigation without identifying a hidden suspect. Night lighting, facing and building occlusion affect sight. Firefighters respond to fires. Player-target violence is disabled by default.

**Police** and **Ambulance** remain available in Contacts. Call for yourself or a selected person within 12 tiles, in the same zone and line of sight. Calls report dispatched, queued or already responding status, deduplicate before a saved 30-game-minute service cooldown and remain accessible while riding or at low health. Calling an ambulance for an injured person requests hospital transport: a medic reaches the patient, carries them to the ambulance, drives them to the hospital, then escorts them inside for treatment. Travel shows the medical journey while the crew handles movement. Three ambulances and continuously scheduled medics also respond automatically to combat/crash injuries and critical illness. Automatic calls for stable casualties receive five minutes of physical first aid when safe, restoring at least 80 health without a bill; health at or below 25 requires hospital transport. Hospital admission keeps the existing ₹250 treatment charge. Crews stage away from active gunfire, refresh pickup locations and require physical proximity and sight to treat or load patients.

Overnight rival enforcers patrol their territories and fight where they meet. Up to two clashes run simultaneously with exclusive participants, a 35-minute limit and saved recovery/pair cooldowns. Fists require proximity; pistol shots consume actual rounds and empty weapons fall back to fists. Notifications and News report the physical location at the start, gunfire escalation and resolution. Civilian flight and emergency response follow the observed encounter. Ambient and AI encounters follow the town's event setting; explicit player missions remain available.

The Police app separates active cases from settled history. Unresolved identified cases survive reloads and reconnects; serving a sentence settles existing cases while witnesses retain their personal memories. An anonymous report needs visible evidence before an officer can identify a suspect. Injured officers recover before returning to pursuit.

Adopted companions return to your home along walkable routes and through building entrances, then stay there while you are out. Feed or play with a nearby animal along a clear line of sight; pets pause their care needs while their owner is disconnected. Ownership, home and hunger survive saving. Co-op arrivals and obstructed saved positions move to an open, reachable spot without resetting the resident's progress.

Relationships include personal memory, trust, affection, dating, mutually accepted non-explicit affection and cohabitation (married NPC couples exist; player wedding ceremonies are not in this release). Residents share numbers after at least four friendly conversations over time and 50 trust. Positive conversation progress counts at most once per 15 game minutes; repeating the same message or asking for a number does not build trust. Existing contacts remain available. Romance uses the requested opposite-sex compatibility rule. Player-to-player romantic actions need both players to accept. Children/aging, wall construction and public matchmaking are outside this release.

An empty room pauses. A disconnected character is suspended without offline income or needs/bill decay; existing injury, jail and wanted consequences resume with them. Room state lives in `data/indore.sqlite`; back up the entire data directory when the server is stopped.

## Verification

For contributors and coding agents: keep routine checks small. For a localized change, run **1–5 relevant test cases** covering the changed behavior. Select the affected file and filter by test name. Run `npm run check` when TypeScript changes; run `npm run build` when changing bundling, assets or production startup. Documentation-only edits need a read-through, with no tests or build.

Choose the relevant command for the change. For example, a tailor purchase fix:

```sh
npm test -- tests/clothing.test.ts -t "public counter"
```

For a browser interaction change, run one affected scenario on one relevant device:

```sh
npm run test:e2e -- tests/browser/workplace-appearance.spec.ts --project desktop --grep "real Rang Tailors counter"
```

Add a mobile check when touch controls or responsive layout are affected. Install Chromium once with `npx playwright install chromium` if needed. Stop after the focused checks pass; expand only when failures or shared-system changes require more coverage.

**Full suites are occasional checks.** Use unfiltered `npm test` or `npm run test:e2e` only when explicitly requested or when a broad simulation/persistence change requires coverage across systems. Avoid running dozens of tests for a small fix.

Unit tests cover simulation, road clearance, interior access, save migrations and server persistence/AI budgeting. Browser tests cover desktop/mobile rendering, private co-op, shared pause, reconnect and continuous walking. AI tests use a mock provider and do not spend quota.

For a visual audit, run the dev server and capture interiors with Playwright screenshots.

## Art credits

This build uses six free packs: Kenney RPG Urban, Roguelike Modern City, Roguelike/RPG, Tiny Town, Tiny Dungeon, and LimeZu Modern Interiors FREE. The five Kenney packs are CC0. **LimeZu's bundled free-version license permits noncommercial projects only**, so this combined build is for noncommercial use. Its character sprites and furniture are supplemented with original action poses, clothing variants and Indore-specific props. Original license files and the full source manifest are preserved in `public/assets/ASSET-LICENSES.md`.

## Performance benchmark

Run `npm run perf` for a fresh town, or `npm run perf -- --save "data/indore.sqlite"` to also measure the largest saved room. Add `--peers 4` to measure four online players and four personalized snapshot encodes per broadcast. These commands work in PowerShell; quote any save path containing spaces.

The script opens saves read-only and advances detached memory copies. It disables AI calls and generated town events, reports tick p50/p95/p99/max for 600 ticks at 1×, 3× and 5×, and compares the previous snapshot encoder with the optimized encoder after warm-up. Snapshot JSON must match exactly. Output includes counts and timings, without character names, conversations, credentials or saved room contents.

This measures headless CPU work. Rendering, DOM updates, frame pacing, network compression, SQLite writes and AI response time require separate browser/server profiling. Heap columns show process memory at the start/end and the highest sample; garbage collection affects them, so they are not per-operation allocation totals. The reported raw snapshot bytes are before the server’s existing WebSocket compression. Compare runs on the same machine and save fixture after other builds/tests finish; simulation transitions and garbage collection can affect the tails.


## Hosting

The frontend is a static Vite build with relative asset paths (`base: ./`), so the same `dist/client` works at a domain root (Cloudflare Pages or Netlify) and in a subdirectory iframe (itch.io, index.html at zip root).

- Cloudflare Pages + separate backend (recommended): publish `dist/client`; run the Node + SQLite + WebSocket server on Render/Oracle/VPS with `npm start`, set `PORT` and server-only `GEMINI_API_KEY` there.
- Netlify: `netlify.toml` publishes `dist/client` with a Functions polling fallback in `netlify/functions/api.mjs`; WebSocket/SQLite parity still needs the separate Node backend, and function persistence is ephemeral without an external database.
- itch.io: zip `dist/client` contents with `index.html` at the root; itch hosts no backend, so point the client at an HTTPS/WSS backend.

Pre-deploy: `npm run check`, `npm run build`, verify dist size, set env vars from `.env.example` (secrets server-only), and test 2-3 player rooms.
