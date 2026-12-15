# Family Hub: Frontend Design Notes ("Heirloom")

The agreed look and behaviour for the Pluviose Family Hub frontend (Phase 4a/4b and later), from the design canvas of November 2026. The page files in `pages/` are the visual reference; this file is the spec to build from. Where the two disagree, this file wins.

All names, dates, stories, phone numbers and addresses in the mockups are **made up** sample data.

**Continue with Google is dropped** (owner's decision, November 2026): leave out every Google button, divider and line of Google copy the mockups still show (Sign in, Welcome, Forgot password, the invite email in Members & invites, the sign-in line in My profile).

**Relations drop "Your"** (owner's decision, November 2026): since you're signed in, a relation is just its title, "Mother", "Half-sister", "Cousin once removed", and "You" on your own card, wherever the mockups still say "Your mother".

## Scope for the MVP

`docs/architecture-v3.md` §16 defers a few things this design shows. Until each one lands, build the page as drawn without it:

| Deferred | Where it shows | What the MVP does instead |
|---|---|---|
| **On this day** | Home | Home shows Coming up, New in the tree and Story of the week, without the On this day card. |
| **Record now**, and uploads that resume in parts | Add a story, step 2 | Upload a file only, up to the 2 GiB cap, said in plain words. |
| Any phone video (needs the Phase 6 converter) | Add a story, step 2 | The drop zone says which files work before upload: *"MP4 videos. iPhone videos: share them as 'Most Compatible' or export as MP4."* A video the browser reports as HEVC/QuickTime is refused with that same line. |
| HEIC photos, TIFF scans and phone videos (need the Phase 6 converter) | Events, + Upload | The drop zone says which files work: *"JPEG, PNG or WebP photos and MP4 videos. Scans: save them as JPEG. iPhone: share as 'Most Compatible'."* Other files are refused with that same line. |
| Machine transcription and English translation | Add a story, step 4; the finish screen | The transcript is typed or pasted; no "Show English translation". The finish screen has no "Preparing the video" or "Making captions" steps and the story shows no "Processing…": it's ready when saved. |
| Dark mode | everywhere | Light theme only (§1.1 keeps the variables ready). |

---

## 1. Look and feel

Warm, archival, calm. Parchment ground, cream cards, one deep green accent, a serif for headings. No gradients, no emoji, no icon-only buttons.

### 1.1 Colors (light theme)

| Token | Hex | Used for |
|---|---|---|
| `--bg` | `#F6F1E7` | Page ground |
| `--surface` | `#FFFDF8` | Cards, inputs, panels |
| `--surface-soft` | `#FBF7EF` | Soft panels (tree area, household boxes, textareas) |
| `--brand-panel` | `#EFE7D8` | Hover on account-menu and admin-drawer items and the drawer buttons |
| `--nav-active` | `#E9E0CF` | Current menu item, segmented control track |
| `--border` | `#E2D9C8` | Card and panel borders |
| `--divider` | `#EFE8DA` | Lines inside cards |
| `--chip` | `#F1EADC` | Tags, name chips, "set aside" notes |
| `--accent-tint` | `#E6EEE9` | Selected states, "your household", success notes |
| `--input-border` | `#CFC4AF` | Inputs and secondary buttons |
| `--line` | `#B8AC94` | Tree connector lines, ground line, dashed outlines |
| `--avatar` | `#D9CDB5` | Initials circles (main) |
| `--avatar-soft` | `#E5DBC8` | Initials circles (secondary) |
| `--text` | `#2B2620` | Body text |
| `--text-2` | `#4A433A` | Secondary text |
| `--muted` | `#6B6358` | Labels, hints, dates (passes 4.5:1 on all grounds above) |
| `--accent` | `#2F5D50` | Primary buttons, links, focus person, "You" |
| `--accent-hover` | `#1E3F36` | Link hover |
| `--switch-off` | `#8A8070` | Toggle track when off |
| `--warning-tint` | `#F6E3D4` | "Not found — check spelling" badge |

Illustration colors (trees only): branches `#8C7B5E`, roots `#C2B59B`, mountains `#DED3BD` (back) and `#C9BBA0` (front), grass `#A89878`, logo leaves `#8A6F4A`. Leaf placeholder palette: `#2F5D50 #8A6F4A #9DB3A8 #B59A86 #8E9A86 #A7A08C #C2B59B`.

White text only ever sits on `--accent` (buttons, the focus avatar).

**Dark mode** (owner, 2026-12-15): light by default whatever the device says; a **Dark mode** switch in the account panel (§2.1), in the Account group under Change password: a moon icon, *Dark mode* and a small On/Off switch, sets `data-theme="dark"` on `<html>` for the whole site, saved in the browser since the pages before sign-in use it too. So far only those pages have dark colours (the night scene below); the signed-in pages get theirs later, by `:root[data-theme='dark']`. A tested warm-dark mapping exists: ground `#1C1915`, surface `#26221D`, soft `#221E1A`, border `#3A342C`, text `#EDE6DA`, muted `#A89E8F`, links/strokes `#8CC5B1` / `#7FB7A4`, button green `#3C7A67`. Build all colors as CSS variables from day one so dark mode is a swap, not a rewrite.

### 1.2 Type

- **Headings:** Fraunces (opsz 9–144, weights 500/600). The mockups load both fonts from Google Fonts; the app bundles them as `woff2` files instead (architecture §7), for the CSP and privacy. The type looks the same.
- **Body:** Source Sans 3 (400/600). Base size **17px**; never below 13px.
- Page title (h1): 40px Fraunces 500. Sign-in heading 44px.
- Section titles: 20–24px Fraunces 500.
- Small caps labels ("PARENTS", "FAMILY HUB"): 13px, uppercase, letter-spacing 0.08–0.12em, `--muted`.
- Line height 1.5 for paragraphs.

### 1.3 Shape, spacing, size

- Radii: 8px menu items · 10–12px cards and inputs · 14–16px panels · 18–22px hero cards · fully rounded (pill) buttons.
- Page padding 32–40px; gaps 12–32px; cards pad 14–24px.
- **Touch targets at least 44px tall**; primary buttons 48–52px.
- Pages are fluid: sidebar 220–260px, content takes the rest (`flex: 999 1 560px`), side columns 260–340px that wrap under the content on narrow screens.
- Canvas mockups are 1280 × 1260.

### 1.4 Accessibility rules (non-negotiable)

- Real `<button>`, `<a href>`, `<label>` + `<input>`. No clickable `div`s.
- Visible text labels on every action (no icon-only buttons); `aria-label` where the visible text isn't enough.
- Everything reachable and usable by keyboard; hover effects also appear on `:focus-visible`.
- Toggles are `role="switch"` with `aria-checked`; segmented controls use `aria-pressed`; tabs use `role="tab"` / `aria-selected`.
- **`prefers-reduced-motion: reduce` turns every animation off** (trees appear fully grown and still).
- Decorative SVG gets `aria-hidden="true"`; meaningful SVG gets `role="img"` and an `aria-label`.

---

## 2. Shared pieces

### 2.1 Left menu (signed-in pages)

- Top: logo mark (92px, the Lakay mark in the cover's gold; 48px on the rail) **centered above** "Pluviose" (Fraunces 26px/600) and "FAMILY HUB" (13px small caps). The whole block links to Home.
- Items, in order: **Home · Family tree · Members · Events · Stories**. My profile moved to the account picture (below; owner's call, 2026-11-21).
- **Admin** section (admins only), under a thin divider and small "ADMIN" label: **Members & invites**.
- **Account picture** (owner's pick A of three, 2026-11-21, like Reddit's): your initials in a 40px accent circle at the top right of every signed-in page, in a row of its own so it never sits on a page's top cards (owner's call): the row overlaps the page's top padding, moving pages down 32px (`--account-bar`), which the tree and the Members book take off their window-sized height. Requests waiting for an answer (architecture §5.2) show as a count in a `--notice` dot on it, read out as *"Your account, 2 requests waiting"*; it rereads the count every minute. A click opens a **floating sheet** (owner's pick C, 2026-11-25): frosted, 24px corners, inset 12px from the window's edges, sliding in from the right over a scrim. Your picture, name and **View my profile ›**; then rows with an icon and a › on rounded cards under small headings: *Account* (**Change password**, **Dark mode**) and then *Family* (**Requests**, its count in a `--notice` badge; **Suggest a relative**), Account first since 2026-12-15 (owner); **Sign out** in `--notice` on its own card at the foot. The admin drawer floats the same way. Esc or a click on the scrim closes it back onto the picture; Tab stays inside. Suggest a relative and Change password open the **Account** page (`/account`). Since 2026-11-25 it's built like the sheet (owner's pick A): your picture (in a gold ring), name and email at the top, then frosted panels under small labels, one row per setting with hairlines between: *Sign-in* (**Email**, shown only; **Password** · *Set* · **Change ›**) and *Family* (**Know someone who should be here?** with its line and **Suggest ›**). Each form opens inside its row; its behavior is unchanged.
- Current page: `--cover-current` background with a 3px gold edge, 600 weight, `--on-cover-current` name, `aria-current="page"`.
- **Hover / keyboard focus:** a `--cover-hover` wash, transition 150ms; keyboard focus adds a 2px gold outline.

**Gliding highlight (owner's pick, 2026-11-22):** the current page's background is one pill that glides (Motion layout spring) to the page opened; a page outside the menu, like Requests, has none.

**Green cover and sky band (owner's pick K, 2026-11-25):**
- The menu is bound like the Members book: a deep green gradient (`--accent` to `--cover-deep`) with a thin gold frame inset 10px, pale gold (`--gold-pale`, for contrast) *Family Hub* and Admin label, and the logo drawn in gold. Names and icons are pale (`--on-cover`, `--on-cover-soft`); the current page is lit (`--cover-current`) with a 3px gold edge, a gold icon and a brighter name (`--on-cover-current`). The admin drawer stays on paper.
- About a fifth of the window wide (`clamp(260px, 21vw, 320px)`, owner's call; 260px keeps *Members & invites* whole), with 17px names, 24px icons and a 92px logo. From 601 to 800px it's a 68px green bar across the top: the logo and pages in one row, scrolling sideways if they don't fit; pages sized to the window take it off their height.
- On phones the tab bar is the same green, with a gold rule along its top; the current tab's icon is gold and its label pale gold.
- Across the top of every signed-in page runs a sky band: a sage-to-peach wash (`--sky-1`…`--sky-4`) with faint endpaper dots, 380px tall (300px on phones), fading into the cream. Pages' cards sit on it.
- Cards on Home, Members & invites, My profile, a person's family and Requests are lifted off the page (`--card-lift`).

**Icons and the rail (owner's picks, 2026-11-25):**
- Each item has a 24px line icon before its name, `--on-cover-soft`, gold on the current page: Home a house, Family tree a tree, Members an open book, Events a calendar, Stories a microphone, Members & invites a key.
- Pointed at, an icon moves its own way, over and over until the pointer leaves (once when keyboard-focused, as focus can stay put; never from a tap): the house's door swings open, the tree sways, the book's page turns, the calendar's page lifts, the microphone bobs, the key turns. Off with reduced motion or Pause motion (§6.4).
- A small round **‹** on the menu's right edge folds it, with a spring, to a 76px rail of icons (the logo stays, the names and the Admin label go). Folded, pointing at or focusing an icon shows its name in a tooltip (Radix Tooltip) to its right. **›** unfolds it. The choice is kept in the browser for the next visit. Up to 800px wide the menu sits above the page, so it has no fold there.
- **Phones:** the menu becomes a tab bar fixed along the bottom: the five pages' icons with their names under them (*Tree* for Family tree; its link keeps the full name), the current one on a pale `--cover-current` pill that glides (see the green cover, above). A folded rail on a wider screen doesn't carry over. The logo and *Pluviose* move to the top left, linking Home. Admins get a **☰** to the left of the account picture: it slides in an **Admin** drawer from the right over a scrim (Radix Dialog) with Members & invites. Pages sized to the window take the tab bar off their height too.

### 2.2 Logo

**Lakay** (owner's pick A, 2026-12-05): a tree under a roof, the family home. Roof, walls and trunk are lines and the round crown is filled, all in `--accent` on paper; the two side leaves are `--logo-leaf`. On the green cover the lines and crown are `--gold` and the leaves `--gold-pale`. The browser tab (`web/public/favicon.svg`) and phone home-screen icon (`apple-touch-icon.png`, 180px) show the cover version on a green tile.

### 2.3 Person cards

Initials avatar (circle, Fraunces), name (600), one line underneath with the relation **from the viewer's point of view** ("Mother", "Half-sister").

**No birthdays or dates in the family tree**: not on cards or chips. Dates appear only on profiles and the birthday lists (the Members book shows none either, §4.3), following the masking rules (living people month/day only, deceased full years, "c. 1935" for approximate dates).

### 2.4 Card hover (everywhere)
Every card-style item lifts on hover **and** on keyboard focus inside it: `translate: 0 -4px` plus `box-shadow: 0 12px 26px rgba(43,38,32,.12)`, 200ms. Use the `translate` property (not `transform`) so it never fights a card's entrance animation. Applies to: Home cards and Story of the week, tree cards (which also scale slightly), Members list rows, Events timeline cards and Media tiles, Stories cards/storytellers/featured story, profile family cards, admin request cards. Off with reduced motion.

### 2.4a Confirm dialog
An answer that can't be undone asks first in one shared dialog (`components/ConfirmDialog`, Radix Dialog + Motion; owner's pick from the Motion + Radix mockup, 2026-11-22): centred over a blurred `--scrim`, it springs in (scale 0.92 → 1 and up 14px) and fades out. A serif question, an optional note under it, an error in a `--warning-tint` box if the answer fails (the dialog stays open), then the quiet choice and the primary one, right-aligned. Focus starts on the primary choice and stays inside; Escape, the backdrop or the quiet choice cancel it (not while the answer is being sent), and focus goes back to the button that opened it, or, once answered, to the line saying what happened. With reduced motion or Pause motion (§6.4) it appears without the spring.

### 2.4b Toast
One note at a time, bottom centre (`components/Toaster`, Radix Toast + Motion, 2026-11-22): `--text` background, `--surface` text, an optional **Undo**, and a `--gold` bar that drains over 5 seconds. It springs up from below; hovering or focusing it pauses the countdown; it can be swiped down. A new note ends the one before as if it had run out. Radix announces it to screen readers.


### 2.4c Name card (owner's pick, 2026-11-22)

Pointing at a person's name with a mouse, after a quarter second, opens a small card (Radix Hover Card) under it: their initials, full name, how they're related to you (*You* for yourself; nothing when there's no link), and two chips, *Profile* and *In the tree* (the tree centered on them). Used on Events' *Who was there* chips and Home's *Coming up* and *New in the family* names. Touch and keyboard don't open it: the name itself is still the link to their profile.

### 2.5 Buttons

Primary: pill, `--accent` background, white 600 text. Secondary: pill, transparent with `--input-border`. Quiet: underlined text link in `--accent`.

**Every pill button** (including segmented switches like Timeline / Media, and links drawn as buttons) responds to hover and keyboard focus: `translate: 0 -1px` + `box-shadow: 0 4px 12px rgba(43,38,32,.16)`, 150ms; on press it settles back (`translate: 0 0`, `box-shadow: 0 1px 3px rgba(43,38,32,.12)`). Quiet text links and switches (`role="switch"`) don't lift. Off with reduced motion.

---

## 3. Before signing in (in this order)

All five pages (and First setup, §3.4) share one layout. **Since 2026-12-14 (owner's pick):** a sunset over the family's home church, drawn from a photo; approved on https://claude.ai/artifact/Fiy2c1jvcTgvBe4bvuK947 (board 3, the clickable flow). It replaces the sky band of 2026-12-05.

- **Background:** a sunset sky (peach to cream, tokens `--sunset-*`) with a soft sun and two clouds drifting across. Along the bottom: mountains, a hill, the church with its fence and red-and-green curb, a mango tree each side (trunks painted red and blue), then a coconut palm each side. Sunset only; the night version (stars, lamps lit) waits for a dark mode. No time-of-day switching.
- **Scene size:** full on Sign in; on the other pages it steps back to about 82%, and grows back on Sign in. On phones it scales with the width, and the trees fall off the sides.
- **Motion:** the trees sway, the clouds drift, and with a mouse the layers shift a little with the pointer, nearer ones more. All of it holds still with reduced motion or Pause motion (§6.4). These pages have no pause button of their own (owner's call, 2026-12-14, to keep to the board).
- **Brand bar** across the top: the logo in `--accent` (30px) and *Pluviose Family Hub* in Fraunces 24px on the left. On the right, a cream pill: **Request access** on Sign in, **Sign in** on the other pages, nothing on First setup. On phones both stay on one line, a little smaller. Pages have no "← Back to sign in" link at the top of their own.
- **No card** (since 2026-12-14): each page sits on the sunset. Forms are up to 560px wide with labels over cream pill boxes, each label indented to line up with the text inside its box (owner, 2026-12-15); messages are up to 520px and centered; headings in Fraunces (30–46px, with the height). Sign in's own look is in §3.1.
- **Night** (2026-12-15; since 2026-12-15 in Dark mode, not by the device's setting): the sunset pages turn to night: a deep blue sky with a few stars, a pale moon where the sun was, a moonlit church, hills and trees, dark fields with light text. The church's round window and fanlights glow; they are the only lights on, and only at night (owner's rule). The church and tree colours are named tokens in `tokens.css` (`--church-*`, `--tree-*`); night swaps them there (`:root[data-theme='dark']:has([data-sunset])`), along with a lighter green accent with dark text on its buttons. The signed-in app has no dark theme yet.
- **Phones:** under 420px, Request access's name boxes stack in one column.
- The checked-in mockups for these pages (`docs/design/pages/Login.dc.html` and the others) still show the green cover, and the 2026-12-05 sky-band prototype is superseded too; the flow board above is the reference.

### 3.1 Sign in
**Since 2026-12-14 (the flow board):** no card; the form sits on the sunset above the church.
- Heading **"Byenveni lakay"** (Kreyòl, `lang="ht"`; Fraunces, large: `clamp(40px, min(6vw, 7.5vh), 84px)`), then *"Welcome home."* under it.
- A notice after setting a password shows as a cream pill under *Welcome home.*
- **Email** and **Password** as two cream pill boxes side by side (stacked on phones), their names as placeholders and hidden labels. Password keeps **Show / Hide** inside its box.
- An error shows between the boxes and the button.
- **Sign in** (primary pill), centered under the boxes, then the link *"Forgot your password?"* under it.
- The **Request access** pill in the brand bar is the only way to Request access.
- Never say "Welcome back" (we don't know who's visiting).

### 3.2 Request access
**Since 2026-12-14 (the flow board):** six short screens on the sunset, no card, up to 560px wide. A rounded progress bar sits on top with *"1 of 6"* centered under it. Each screen fades in. **Continue** is centered on the first screen; after that, **Back** and **Continue** sit side by side, centered. Nothing needs scrolling on a laptop or a phone.
1. **About you** (heading hidden): **First name** · **Maiden name (optional)**, then **Last name** · **Nickname (optional)**, in two columns on phones too. Placeholders are *Maya*, *Pluviose* and *"What the family calls you"*. There is no middle name.
2. **When's your birthday?**: Month · Day · Year, **required**, with *"Only the day and month will be visible to others."*
3. **Who are you related to?**: *I'm the* [relationship dropdown, starting on a blank *Choose…* that must be changed] *of* [one name, placeholder *"Their name or nickname"*, optional] on one line; on phones, *of* [name] goes to a second line. Relationship list: daughter, son, grandchild, sister, brother, niece or nephew, cousin, wife/husband/partner, mother or father, other relative. Names are **typed**, never suggested from the tree (that would reveal family names to strangers).
4. **Where should we send your invitation?**: Email.
5. **Anything else? (optional)**: a note for the admins.
6. **Check your request** (heading hidden): Name (*"Maya Pluviose, “Mimi”"*; a maiden name the same as the last name is said once), Birthday, Related to and Email, each with **Edit** (Continue then returns here). The note isn't repeated. **Send my request** → *"Thank you, <nickname or first name>"*, *"Once your request is approved, you'll get an invitation at <email>. Open it to choose a password, and you're in."* (owner's wording, 2026-12-15: no mention of the admins) and **Back to sign in**. Always the same response, whatever the email.

The question *"How are you connected to the family?"* and **+ Add another name** are gone: the side follows from the relationship (wife, husband or partner → married in; anything else → Pluviose family). **Owner's call (2026-11-21):** the hub follows the Pluviose family only, so the Monestime side is no longer offered or shown anywhere: no side chip in the Members book and none but **Married in** elsewhere, and the family strip drops its *lines* chip. The data keeps the `second` side, so it could come back; people recorded on it count as family.

### 3.3 Welcome (from the invitation email)
**Since 2026-12-14 (the flow board):** no card, no banner naming who invited them, no small print; the invitation email carries both. Labels sit over cream pill boxes; **Save password** is centered under them.
- *"Welcome to the family, Darline"*; *"Choose a password to finish setting up your account for <email>."*
- New password with Show/Hide (shown by default here) and a 4-segment strength bar + label. No rules text up front; if the password is refused, show one plain-language error under the field (e.g. *"Use at least 8 characters"*, *"That password is too common — try a short phrase"*), linked with `aria-describedby`.
- **Confirm password** under it (since 2026-12-05, owner's call, on every screen that chooses a password); if the two differ: *"The passwords don't match. Type the same password in both boxes."* under it.
- **Save password** → **Sign in**, with the email filled in and *"Your password is set. Sign in to finish setting up your account."*; signing in goes on to First-time setup. A reset link's page works the same way and ends on *"Your new password is saved. Sign in with it."*
- A link that no longer works: *"This link doesn't work anymore"*, then *"It may have expired or already been used."* (or *"Open it again from your email."* when the page was reloaded), *"Ask an admin for a new invitation, or use Forgot your password on the sign-in page."* and **Go to sign in**.

### 3.4 First-time setup (2 steps, progress bar, Back / Continue / Skip for now)
**Since 2026-12-15 (owner's pick):** on the sunset like the other pages before sign-in, with no card: a thin rounded progress bar, *"1 of 2"* under it, and the steps' own pill buttons, centered; approved on https://claude.ai/artifact/78FiPx7B9RhydYXwW5icq6.
1. *"Let the family see who you are"*: the initials circle with **Add a photo** under it (photos arrive in Phase 5), and *"A line or two about you"* beside them; stacked on phones. **Skip for now** sits left of **Continue**.
2. *"How can family reach you?"*: phone, email, address and **social accounts** (WhatsApp, Instagram, …) in one cream list, each with a switch, **all start as "Only me"**; label flips to "Visible to family" (email, social) or "Family can ask" (phone, WhatsApp, address). On phones the switch and its label go under the value. **Back** and **See my family tree**, which opens the tree centered on them.

The old step 3, *"Here's your place in the family"*, is gone (owner's call, 2026-12-15): the tree shows it better. So are the lines *"Everything starts as “Only me.”…"*, *"Administrators can see all information you enter."* and *"You can do this later too."*

Not drawn in the mockup, proposed with the real data (November 2026):
- It shows the signed-in person's own data. **Continue** on step 1 saves a changed story (an error keeps them on the step); **Skip for now** leaves it as it was. The switches save as soon as they're flipped, the same switch as My profile's.
- Step 2 lists the rows already on file (an admin may have added some), in My profile's order. With none: *"Nothing here yet. You can add a phone, email or address on My profile."*
- Signed out, it goes to sign in; a login linked to nobody goes straight to Home.

### 3.5 Forgot password (side path from Sign in)
- *"Forgot your password?"* (no intro line, owner 2026-12-14) + email + **Back** beside **Send me a reset link** → a round accent badge with an envelope, *"Check your email. If that email is on our family list, a reset link is on its way. It works for 30 minutes."* + spam/ask-an-admin hint + **Back to sign in**.

### 3.6 Stop reminder emails (`/emails/stop`, from the reminder email)
- On the sunset, signed in or not. It **asks first**, since mail scanners open every link in an email: *"Stop reminder emails?"* / *"You won't get the morning reminder email anymore."* / **Keep them** (home) beside **Stop these emails**. Not drawn; the confirm step was agreed with the owner when the email was planned.
- Then the mockup's board *After the one-click stop link*: *"You won't get reminder emails anymore"* / *"Changed your mind? Turn Reminder emails back on in My profile."* / **Go to my profile**.
- A link that isn't valid (or has no token): *"This stop link isn't working"* / *"You can turn Reminder emails off in My profile instead."* / **Go to my profile**.

---

## 4. Signed-in pages

### 4.1 Home ("Hearth")
- Hero card: small caps day-part ("FRIDAY EVENING"), **"Good evening, Maya"** (52px), one personal line (*"Your mom's birthday is in 6 days, and Fritz added 12 photos from Thanksgiving."*), buttons **Open the family tree** / **See new photos**. Right side: the small family tree (§6.2) with a caption line under it.
- Three cards that rise in one after another (0.3s / 0.45s / 0.6s): **Coming up** (date tiles), **On this day** (two photos cross-fading every 5s + one line), **New in the family** (recent people, "See everyone"). On hover or keyboard focus inside, each card lifts 4px with a soft shadow (use the `translate` property, so it doesn't fight the rise-in animation's `transform`).
- **Refreshed hero and cards (owner's pick H1 of three Home layouts, 2026-11-21):** the hero is a soft gradient from `--surface` to `--accent-tint` (radius 22px), with a small tree drawn on its right (branches `--tree-branch`, leaves `--leaf-1` and `--leaf-3`; hidden on phones, where it would only push the cards down). Under the greeting, one line names the soonest birthday from Coming up: *"Mackenson's birthday is in 3 days."*, *"… is tomorrow."*, *"… is today."*, or *"Your birthday …"* for the viewer's own; no line when none is coming up. Each card's button for the rest of its rows sits in the card's header, right of the title: **See all** on Coming up, **See more** on New in the family. The account picture at the top right and the Requests page come in their own PR. **Living tree (owner's pick, 2026-11-22):** once per visit the branches draw themselves in, one after another, then the leaves bud with a small spring; after that each leaf drifts up and down 2.5px on its own slow cycle (5–7s). Coming back to Home in the same visit shows it grown. Reduced motion shows it grown and still; there's no pause button (owner's choice, below). **The family in numbers (owner's pick, 2026-11-22):** under the buttons, three chips: *N people · N generations · N new this month* (singular for one). They count up from zero once per visit; reduced motion or Pause motion shows the final numbers, and screen readers hear only those.
- **Greeting on the sky (owner's pick A of four, 2026-11-25), replacing the hero card above:** no card, no day-part label, no buttons, tree drawing or number chips. On the sky band: **"Good afternoon, Maya"** (Fraunces 40px/500), then the soonest-birthday line with **See profile ›** (`--accent`, 600) to that person's page; none on your own birthday. It rises in once (0.6s). The owner will rework Home again when Stories arrive; the server's `counts` in `/api/home` are unused until then.
- **Until photos and stories arrive (Phase 5), owner's calls (November 2026):** only **Coming up** and **New in the family** are built, side by side (On this day slots in between later), and the hero's personal line is the next birthday (above). Coming up lists birthdays from today through two weeks out, soonest first with its date tile in the accent tint: *"Nadège's birthday"* and *"Today"*, *"Tomorrow"* or *"In 6 days"*; with none, *"No birthdays in the next two weeks."* New in the family lists the people added in the last 30 days (up to 20), each with their relation to you and when: *"Cousin · added Tuesday"* (*"Added today"* when the tree doesn't connect them to you); the mockup's *"bio added"* lines need an activity log and are left out; with none, *"Nobody new in the last month."* Each card shows its first three, then a button (in its header, above) that opens the rest in place (owner's call, 2026-11-20, after a 5,200-person test family put about 190 birthdays in two weeks); New in the family's **See everyone** link is left out, since People is in the menu.
- **Story of the week on Home (owner's pick A of three, 2026-12-05):** right under the greeting, full width, the Stories page's dark screen (§4.6), the same component: still with play button on the left; *STORY OF THE WEEK*, title, the teller with their gold-ring portrait and *"Your father · recorded October 2026"*; then the story's summary in Fraunces 18px, cut at two lines, upright and without quote marks, since it's written about the story rather than in the teller's words (the app bundles no Fraunces italic); **Watch the story** and **More stories ›** (to Stories). It rises in at 0.15s, between the greeting and the cards (still with Pause motion, like the greeting), and lifts 4px on hover; the cards wait for the stories list, so it never pushes them down. Home fits a laptop screen without scrolling (owner's call, 2026-12-05; checked at 1280×720 with a birthday line): on Home the page fills the screen beside the side menu and the story screen takes the height left over (up to 700px), its title (28–38px) and summary (18–22px) growing with the screen's height; at its smallest the screen is as tall as its words, and the page's spacing is tight (18px gaps). The greeting starts at the top of the page, level with the account picture, so what's under it stands out (owner's call, 2026-12-05); on phones it keeps 24px under the top bar. Phones scroll. With no featured story it's left out and Home is as before. The still's length waits for videos (Phase 5). Coming up and New in the tree follow, side by side.
- **Three at a time (owner's calls, 2026-12-05):** *New in the family* is renamed **New in the tree** (it read like a newborn); empty, *"Nobody added to the tree in the last month."* Neither card has a **See all** / **See more** button any more (the rows couldn't be folded again; this replaces the header buttons and "first three, then a button" above). Each shows three rows; with more, it moves on to the next three every 4 seconds, in order, then back to the first. A last page of one or two keeps the height of three, so the card never changes size as it turns (owner's call, 2026-12-05). It's a quick crossfade: the rows shown fade out over 0.25s drifting up 6px, then the next fade in 0.45s from 8px below, 60ms apart; with reduced motion, a plain fade. A card holds still while the pointer or keyboard focus is on it (each counted on its own, so moving the pointer away doesn't restart it while a link has focus), and doesn't move with Pause motion. With more than three, a small pager sits at the right of the card's title, *‹ 1 of 2 ›* (accent arrows in 36px circles, each a 44px tap target, named *"Coming up: previous"* / *"… next"*), then a pause/play button (*"… pause"* / *"… play"*) that stops that card's turning, so every row can be reached by hand, by keyboard or with autoplay stopped. A hold that starts while rows are fading out calls the swap off; the pager's own presses still go through. The height kept for three rows is measured from the rows and again when the card's width changes; on a short page, from a hidden copy of the first three laid out at the new width, so it's never dropped. The pager's buttons sit side by side without overlapping, each its full 44px. In Coming up the soonest birthday keeps its accent tile on whichever page it's on.

### 4.2 Family tree (focus view)
Built client-side from `/api/tree`.

Look:
- A **family strip** on the left of the search's row: *38 people · 5 generations · Earliest record: c. 1900, Jacmel* (pill chips). **Since 2026-11-25 (owner's pick A):** one quiet line at the right end of the toolbar (below), numbers in Fraunces: *26 people · 6 generations · since c. 1900* (the place is left out).
- The tree sits on a panel (radius 22px) of `--endpaper` green, as on the Members book's first page (owner's call, 2026-11-25; it was `--surface-soft`); the generation labels share it. `--endpaper` is now a paler `#f0f5f1` (was `#e8efe9`), so the tree, Events and the book's endpapers don't merge with the sky band (owner's pick, 2026-11-25). The mockup's pale watermark tree behind the rows is left out (owner's call, 2026-11-20, after trying it in a prototype): names didn't sit on its branches. **The panel is a page of the album** (owner's pick, 2026-11-25): the Members book's endpaper dots (§4.3: two staggered `--accent` dots at 20% and 12%, on a 30px grid) on the green, inside a thin double border inset 7px like the book's printed pages. The dots stay still at rest and move and scale with the tree when it's dragged or zoomed, as if it were drawn on them; the tree passes under the border.
- **Even proportions:** every person, grandparents and grandchildren included, uses **the same card**: 190 wide (owner's call, 2026-11-21, so the tree fills its panel; 150 on phones), radius 14, a 50px framed portrait (cream + sand double ring) that fades between initials and a photo placeholder (6s, each person offset), name 15px/600 on one line (wrapping only on phones), relation 13px. Same gap (14px) between cards in every row and the same spacing between generations.
- **Nicknames (mockup *Nicknames and person details*, approved 2026-12-05):** a card shows the name, then the nickname in quotes (13px, semi-bold, `--text-2`, cut with … if too long), then the relation; cards without one are unchanged. **Find a relative** matches nicknames too, mixed with the name (*bob pluv*), and a match shows the nickname in quotes after the name. The pickers in Add a story, Add a relative and Invite someone match nicknames the same way. The hover preview card (Home's names) shows it under the name the same way. **Elsewhere (2026-12-13):** the Members book puts it under the name on each page (serif, like the profile header); lists and lines of text put it in quotes after the full name, *Jean-Robert Pluviose “Ti Bob”*: Home's New in the tree, *Told by …* and the story chips, *Stories told by …*, Members & invites' Everyone (its buttons' spoken names keep the plain name), and the person pickers' results and chosen chips. Sentences built on a first name (*"Nadège's birthday is tomorrow"*, *"More from Jean-Robert"*) stay as they are.
- Each generation has a small uppercase label above it (*Grandparents · Your parents · Your household & siblings · Your children · Grandchildren*). Couples and parent groups sit in a soft rounded group (`rgba(255,253,248,.75)`, 1px border); your household uses `--accent-tint` with a 2px accent border.
- **▲ / ▼ arrows sit on the panel's top and bottom edges** (owner's calls, 2026-11-21, replacing the pill under each grandparent or grandchild card): they name the family that way (*▲ Jean-Robert's parents*, *▼ Naïka's grandchildren*, or *Back to Jonas* where an arrow only walks back), and show until the tree is moved by hand (a drag, a pinch, Ctrl + scroll); **Recenter** brings them back. ▲ goes one generation up, to a parent: one whose parents' line continues if there is one, else any with parents, since the grandparents are always just above the panel's top; ▼ one down (to the child whose children have children); after an arrow, the other one walks back along the same people, even where nothing lies beyond, until a card, the search or Back to me starts afresh. Other branches are a click on their card away. The accessible name starts with the words shown, *"Jean-Robert's parents: center the tree on Jean-Robert Pluviose"*, so voice control finds it. They sit on the borders, half in and half out, so inside they cover only the empty top of the line down to the parents and the faded bottom edge; a long name is cut short with …
- **Connector lines** (`--line`, 2px, rounded corners) join each set of parents to their children: grandparents to the parent they raised, parents to you and each sibling, your household to each children group, a child to their own children. Lines from the same parents share one joining line just above the row they feed. `aria-hidden`; the generation labels say the same in words.
- Your children are grouped by their other parent (*"With Nadège"*, *"With Guerline"*), so each marriage reads as its own household; the label shows only when there's more than one group or partner.
- Adoptive and foster links get a small word after the relation: *"Son · adopted"*, *"Mother · adoptive"*, *"Daughter · foster"*, on every row, grandparents and grandchildren too. It's left out only when the relation already says it (*"Foster mother"*); a closer tie keeps it (*"Grandmother · foster"*). With no relation to the viewer, the card says *"Foster parent"* or *"Foster child"*, and a sibling only by fostering *"… · foster sibling"*.
- **Lines draw in** once both their ends have landed (0.4s each), from the parents down to the children, with the sign-in tree's drawing trick (§6.1).
- **The chain turns green:** while a card is lifted (hover or keyboard focus), the lines between that card and the focus person turn `--accent` and 2.5px: a grandparent through their child, a sibling through the parents, a grandchild through their parent. A partner shares the household, so nothing lights. (Owner's call, 2026-11-20.) **The green runs** from the lifted card to the focus person (owner's pick, 2026-11-25): each line fills in 0.18s, one after another, up a line from its child end when the card is below; and every card off the lines that lit fades back to 45%. Touch doesn't lift cards, so it's unchanged.

One **focus person**; shows:
- **Grandparents** (two generations up), grouped per parent, with **▲ more** at the panel's top when there's more family above.
- **Parents** household.
- **Focus row:** siblings split left and right · the focus person's **household** box (`--accent-tint`, 2px accent border) with current partners, and former partners with a dashed border, labelled with your relation to them ("Former stepmother", "Mother"), or "Former partner" when there is none.
- **Children**, then **grandchildren**, with **▼ more** at the panel's bottom when any of them has children.
- Half-siblings labelled from the viewer's point of view ("Half-sister", or "… · half-sibling").

Interaction:
- **Every card has a View profile › link** under the relation (13px, 600), so there's no pop-up to open first (owner's call, 2026-11-21, replacing the mockup's quick look with its story lines, shared contact and Center here). Its accessible name adds the person's name, *"View profile of Joseph Pluviose ›"*. The card grows to 150px tall to hold it.
- **Hover or keyboard focus** on a card lifts it (`translateY(-5px) scale(1.07)`, soft shadow).
- **A click or tap anywhere else on the card** centers the tree on that person (owner's call, 2026-11-21: with no quick look, it no longer needs a double-click).
- Opening the page animates: the generations arrive one after another, top to bottom, 80ms apart and 0.4s each, fading and scaling slightly into place (owner's call, 2026-11-20). **Centering, the cards fly to their new places** (owner's pick, 2026-11-25): everyone still in view glides from where they were, with a slight spring (0.52s), so you can follow who moved where; newcomers fade in around them, the groups' boxes and the labels fill in, and the lines draw in once the cards have landed. With reduced motion everything is simply there, the green chain included.
- No visible page title, trail of names or **Back** (owner's call, 2026-11-21: more room for the tree; a visually hidden `h1` stays for screen readers). **One frosted toolbar** (owner's pick A of four, 2026-11-25): the search (magnifier inside, up to 380px), **Back to me** (with a crosshair icon), then the family strip on the right; on phones the strip drops to a line of its own under them.
- **Zoom** (owner's call, 2026-11-21): only the tree zooms, inside its panel, which keeps its size so the rest of the page never moves. A − / 100% / + / **Recenter** control floats in the panel's top-right corner (50–150%, steps of 10%; the percentage is plain text and **Recenter** puts the tree back in the middle at 100% (owner's calls, 2026-11-25), disabled until the tree is moved or zoomed; it glides the tree back over 0.3 s, at once with reduced motion, and a move by hand takes over from where the tree is shown part way); a two-finger pinch on the tree (the page itself doesn't zoom there) and Ctrl + scroll or a trackpad pinch on computers zoom too, keeping the point they're made at in place. The cards and lines scale together.
- **The tree moves within its panel** at any zoom (owner's call, 2026-11-21): drag it with a mouse from anywhere, cards included (past 5px it's a drag, so the card isn't also centered on); on touch, one finger moves it any way and two fingers move and pinch it; a plain scroll of the wheel or trackpad moves it too (where the page doesn't scroll), and so do the arrow keys from a card or link in the tree, where + and − zoom. The panel's bottom edge fades softly where the tree runs on below it. At least 60px of it always stays in the panel. **It can be thrown** (owner's pick, 2026-11-25): let go mid-drag, it carries on at the speed it was moving and slows to a stop; dragged past its limits, it moves only about a third of the way (35%) and springs back when let go. Not with reduced motion, where it stops at the limits. Resetting the zoom, or centering on anyone (even the person already centered, as **Back to me** does when it's you), brings it back to the middle; the zoom itself holds while centering on others, until the page is left.
- Search box suggests up to 6 matching names as you type; picking one centers the tree.
- No tip text (owner's call, 2026-11-25, replacing the *"Click or tap a name…"* tip of 2026-11-21).
- An `aria-live` region announces "Family tree centered on …".
- The tree opens centered on you, or on the person a profile's **Center the tree on …** asked for (`/tree?person=<id>`), if they're in the tree. **The page fits the window and doesn't scroll** (owner's call, 2026-11-21): the tree's panel fills the height the family strip and search leave. On a window too short (under 520px) or narrow (under 800px, with the menu above the page; the panel is then the window's height less 140px, 440–900px) for that, the page scrolls, and a plain wheel and an up-and-down swipe scroll it, as the way back to the controls; dragging, Ctrl + scroll and pinching still move and zoom the tree. The panel's top edge starts where the grandparents' cards end, so nothing shows cut off there: the lines come down from the edge to the parents, then the household and siblings, and on down as far as the window allows (with no grandparents shown, the tree starts at its own top). The line down to the parents is 24px longer than the rest, so their label clears the ▲ arrow at every zoom. Zoomed in on a short window, where the person centered on would fall below the panel, the tree moves up just enough to show their card; where the page scrolls, keyboard focus landing on that card (after a search, say) scrolls the window to it too.
- Later: keyboard arrows and phone swipes to move a generation; URL per focus (`/tree/<person>`) so browser Back works and links can be shared.

### 4.3 Members (route and file: `Members`)
**One page for everyone.** Members replaces both the old People grid and the Directory/Address book, so there is no second list of people anywhere. It's a green clothbound book, **one person per page, two per spread**, with the living A to Z and an **In Memory** section at the back for those who have passed.

**Page order** (index 0 is the empty space left of the closed cover):
1. **Front cover** (closed book, centered on the page). Leather-look green with a soft highlight, a darker hinge strip on the spine side, a double gold border with corner flourishes, the gold Lakay mark (§2.2), **Pluviose**, a gold rule with a diamond, **FAMILY MEMBERS** in spaced capitals, and *Lakay se lakay* at the bottom. A light sheen sweeps across it every 7 s, and every 6 s the cover lifts slightly (rotateY −14°) to invite a click.
2. **Inside front cover:** dotted green endpaper with a bookplate: the Lakay mark, *This book belongs to* / *The Pluviose Family* (owner's call, 2026-11-21: the note under it is gone, leaving room for a bigger logo later).
3. **Welcome** (page 1; owner's call, 2026-11-21, from three options): *Everyone in our family, in one book*, then three numbered steps, each a short title over one line: **Turn the pages** (*Click or drag a page to turn it, or tap or slide along the tabs on the edge.*), **Say hello** (*Email and social accounts appear when someone chooses to share them.*), **Ask for the rest** (*Phone numbers, WhatsApp and addresses are never printed here. Ask, and they decide.*). At the foot, clear of the page number: *Your own page comes from* **My profile ›**. No intro paragraph.
4. **Inside** (page 2): contents with dotted leaders and page numbers (Welcome · Members, A to Z · In Memory), every entry clickable. No letter buttons (the tabs on the edge do that) and no counts (of the living, the remembered or who married in) (owner's call, 2026-11-21): the book shows no family sides at all.
5. **Members A–Z**, one page each, by first name then last name (*Anna* before *Anna Maria*): big corner letter, portrait, name, relation (no **Married in** chip: owner's call, 2026-11-21), Email button, social pills, and the dashed **Request phone number / WhatsApp / address** buttons (become *"✓ … requested"*). Your own page shows *"This is your page"* + **Edit in My profile ›** instead of contact info. Someone without an account shows *"Not on the hub yet."* **Open profile ›** just under the name and relation, above the rule (owner's call, 2026-11-21); memorial pages put it in the same place. A long list of contacts scrolls inside the page, below the rule. **No dates.**
6. **In Memory** divider: an olive-branch drawing, *In Memory*, *Those who came before us…*, and the count.
7. **Memorial pages**, one each: soft parchment wash at the top, portrait in grayscale with a hint of sepia, name, relation, side, a leaf + **IN LOVING MEMORY**, one remembered line in italic quotes, then **Open profile ›**. No contact details and no dates.
8. A **Notes** page if needed to even out the pages, the **inside back cover** (endpaper with *Sa w plante, se li w rekòlte.* / *What you plant is what you harvest.*), then the **back cover** (closed, centered, small gold tree).

**Opening and closing:** click the cover, drag it, or press **Open ▶**. While closed, the book is shifted half a page and scaled up to fill the space (`translateX(calc(-30.5% + 8.54px)) scale(1.22)`, top-center origin, 172 px extra bottom margin so the buttons move down; 0.75 s), so the larger cover sits in the middle, and the green board, spine line and tabs are hidden. They appear as it opens. The back cover works the same in reverse. A cover is the size of the green board (owner's call, 2026-11-21), reaching past the pages at the top, bottom and outer edge as a hardcover does, so closed it hides the pages and their edges; it turns as one stiff board, its inside showing the endpaper within a green rim. Pages lie flat until they turn: no lifted corners (owner's call, 2026-11-21). The bottom corners are still click targets for turning.

**Turning:**
- **Click** anywhere on a page (not a button or link): the right page goes forward, the left page goes back.
- **Drag:** grab a page and pull it toward the spine. The page follows the pointer (`angle = acos(1 − 2p)`) and **bends**: it's two hinged pieces, with the outer 32% rotating an extra `sin(angle) × 30°`. It darkens toward vertical, the outer piece catches a highlight, and shadows fall on the page underneath and on the landing page. Let go past halfway, or flick toward the spine (measured over the last 100 ms, so a page held still isn't flicked), and it finishes; otherwise it falls back (200–660 ms), as it does when the touch becomes a scroll. A 6 px dead zone separates a click from a drag. On touch, use `touch-action: pan-y`.
- Also: a click on a page's bottom corner (the corners lie flat, nothing shows there), **◀ Previous / Next ▶** (0.9 s turn), **← →** when the book has focus, the **letter tabs** on the right edge (one per letter that has someone, plus **♡** for In Memory; the current one is highlighted), and the contents page. Tapping a tab or a contents entry flips straight to it in one turn. The book stays at that person, not just their spread, and a button on the page turned away hands keyboard focus to the book, so the arrow keys keep turning.
- **Slide along the tabs:** press on the tabs and slide up or down (mouse or finger; `touch-action: none` on the tab strip). After 6 px of movement it switches to scrubbing: the nearest tab widens to 46 px, a round accent bubble with that letter pops out on the page side of the tab, and the book jumps instantly (no turn animation) to that letter's spread as you pass each tab. Letting go leaves you there. A press without sliding acts like a tap (animated turn). Keyboard Enter/Space on a tab still works.
- **Page edges** pile up on the left as you go and thin out on the right.
- **Status line** under the book: *"Pages 3–4 · Darline & Fabienne"*; on the cover, *"Click the cover, or drag it, to open the book"*.

**Book / List** switch: the List shows **With us** and **In memory** as two 3-column grids (avatar, name, relation · city or "In memory"), and clicking a row opens the book at that page. **Find someone…** searches everyone and opens the book at the first match.

**Implementation:** one registered CSS property (`@property --fa`, a number in degrees) on the pages container drives the rotation, bend, shading and shadows through `calc()`, `sin()` and `cos()`. While dragging, write `--fa` straight to the element with no re-render per pointer move; animated turns are keyframes on `--fa`, and letting go is a CSS transition on `--fa`. Keep conditional elements (tabs, leaf) *after* the pages container in the markup so it is never re-created mid-drag. A library such as StPageFlip is fine if it keeps the same feel. With reduced motion: no sheen or cover nudge, and turns are instant; a dragged page doesn't follow the pointer, and letting go turns it at once, or not.

**Data:** living members come from `GET /api/directory` (every living person, with `has_account` for *"Not on the hub yet"*); the In Memory pages come from `/api/tree`'s persons with `is_deceased` (name, side, `bio_excerpt` as the remembered line, left out when there's none); relations come from the tree. Contact rules are in architecture §5.2.

**Built (owner's calls, 2026-11-21):**
- **Just the book** (owner's call after the first build): no page title, subtitle, **Find someone…** search or **Book / List** switch; the letter tabs and Contents do the finding. A hidden "Members" heading stays for screen readers. The book and the buttons under it **fill the window without scrolling**: the page height is the window less the buttons (440–820 px; on phones 440–700 px under the menu). On the shortest books, whatever doesn't fit on a page (the Welcome notes, a long remembered line) scrolls inside that page. Closed, the cover slides to the middle at its own size rather than the mockup's 1.22× scale, which would have made the open book shorter. No Pause motion button.
- **Under the book** (owner's call): closed at the front, there's only the line saying how to open it, no buttons (the cover opens by a click, a drag or **→**). Closed at the back (owner's call, 2026-11-21), there are **◀ Previous** and **↺ Start again**, the same pair of buttons: Previous opens the back cover to the last pages; Start again riffles back to Welcome page by page, as a hand would flip it in person, too quickly to read the pages going by (owner's call): the turns share 0.7 s, each no slower than 0.47 s and no quicker than 0.05 s, one straight after another, so a 17-spread book takes about 0.9 s, clicks on the way ignored; with reduced motion it goes straight there. Nothing moves by itself. They go as soon as the book starts to close (Previous, Next, a click, or a drag let go to finish), and come back as it starts to open. Open, the status line becomes a **page box**: *◀ Previous · Page [ 4 ] of 30 · Next ▶*. The two buttons are a matching pair (owner's call, 2026-11-21): the same size and the same outlined light style, neither one green. It shows the page the book is open at: the one typed (or jumped to), from the moment Enter is pressed, even when it's the right-hand page; after ◀ Previous or Next ▶, the spread's first page. Type a page number and press Enter (or leave the box) to turn straight there in one turn, and Escape or a number that isn't a page puts it back. The names in the status line are still announced to screen readers.
- **Page setup** (owner's call, 2026-11-21, from a test of three styles, then of palettes): no ruled lines. Every paper page has a thin double border inset 7px from the edge (2px between the lines), like a printed address book, drawn in see-through ink so both lines show on any tint. The tint fills the frame; the margin outside stays white paper. Pages take eight warm neutrals from coolors' popular neutral palettes in turn (`--book-page-1` to `-8`: papaya cream, desert sand, eggshell, tea green, almond, wheat, champagne pink, pale sage), ordered so each sits well beside the next and facing pages never match. The order starts at Welcome, so it's papaya cream beside the endpaper's light green. The letter tabs on the edge take the same eight in turn (owner's call, 2026-11-21), so no two tabs side by side match; the current tab is white. No greys, and no near-whites, as the page itself is white. The In Memory divider is olive sage (`--book-divider`); memorial pages keep a darker frame. On the tints, the grey secondary text uses `--text-2` so it stays readable. Every line on a page (the rule under the name, the dashed box, the contents' dotted leaders) is see-through ink too, never a cream or white, so none disappears on a light tint. The **Request …** buttons, see-through elsewhere, get the social pills' soft cream fill in the book, with an ink dashed outline, so they don't clash with the tint (owner's call, 2026-11-21). The corner letter and page number sit inside the frame.
- **Quick clicks** (owner's call, 2026-11-21): clicking again while a page turns queues another turn rather than being ignored, so four clicks turn four pages; queued turns run at twice the speed, back to back, and a click the other way turns back. Up to eight are queued.
- **Arrival** (owner's call, 2026-11-21, from a test of four openings): the book and its buttons sit in the middle of the window, a little lower than centered on desktop (44px above, the page 16px shorter than the window allows). On arrival, and whenever **Members** in the menu is clicked (even while already there), the closed book is picked up off the table: it starts lying flat and faded, and tilts up to face you over 1 s (`rotate: x 62deg`, 40px lower, 90% size, to upright), then the cover opens itself to the first pages. Meanwhile the line saying how to open it is kept out of sight (hidden, keeping its space). Not with reduced motion (it stays closed, saying how to open it). Going back to the cover with **◀ Previous** or a click just shows the cover and the line: the animation never replays then.
- **The covers swing flat** (they're board, not paper, so they don't bend like the pages), with no shadow cast where there's no page beside them. The green board inside a cover arrives as the cover lands and goes as it lifts, and the letter tabs fade in after it opens and leave as it starts to close.
- **Phones** turn **one page at a time**: the same book, cover and turns, one page filling the width, without the blank and Notes pages; dragging either way turns, and turning back brings the previous page in from the left. A tap anywhere on the front cover opens the book, and on the back cover goes back. Under the book, ◀ and ▶ show without their words and the page box without its label, so all three fit; the page box counts only the pages a phone shows.
- **The green board, the cover's sheen and its lift are on**, as described here. (The mockup's CSS leaves its reduced-motion block unclosed, so it showed them only with reduced motion; that was a slip.) The sheen, the lift, the peeking corner and the portrait fades stop with reduced motion or the site-wide Pause motion (§6.4); turns are instant with reduced motion.
- **Left out for now, to come back:** the **city chip** (there's no city field yet) and **Share a memory ›** (until Add a story exists).
- As elsewhere, relations drop "Your", and your own page says "You".
- **Ask to share** follows the Directory's rules it replaces: dashed **Request …** buttons become *"✓ … requested"*; once shared, *"✓ Phone number shared with you"* links to their profile, where the value is shown; admins, who can't ask, see *"Phone number and address on request"*. WhatsApp counts as a phone number. *"Not on the hub yet"* shows only when someone without a login has nothing shared either.
- The page edges stop growing at 18px, since a big family has thousands of pages. No library: the CSS-property approach above.

### 4.5 Events
Title **Events**. Segmented **Timeline / Media**, plus two buttons shown to admins (and to members once `MEMBERS_CAN_CONTRIBUTE` is on):
- **+ New event** opens an inline panel: *What happened?*, *Where?*, *When?* with a precision switch (**Exact day · Month · Year · About**, matching the date + precision columns), *Tell the story* (optional), Cancel / **Save event**. *Who was there?* is gone (owner's call, 2026-11-25): people will be tagged, with captions, on the event's photos once uploads arrive. Saved events appear at the top of the timeline.
- **+ Upload** opens an inline panel: drop zone (*"Drag photos and videos here"* + **Choose files**), the cap in plain words (*"Photos and videos up to 2 GB each. Recording a longer interview? Add it as a story instead."*), **Add to event** picker (or *No event — just add to Media*), then a progress row per file (thumbnail tile, name, bar, "64% · 1.1 of 1.7 GB").
- **Timeline:** year column, a dot on a vertical line, event cards with title, date (precision-aware: "c. 1962"), story, photo strip, tagged-people chips. **Since 2026-11-25 (owner's calls):** every card, on either side of the line, puts the date and place on their own line under the title, and the tagged people aren't shown on the timeline (events saved before then keep theirs).
- **Media:** 5-column grid of photos **and videos**; videos show a play button and their length. Captions under each.
- **Built ahead of media (2026-11-21):** the timeline only. Each card shows its title, the date and place on one line, the story and who was there, with each name linking to their profile.
  - Hidden until Phase 5 brings media: the Timeline / Media switch, **+ Upload**, the photo strip and the photo count.
  - Dates are written "November 13, 1984", "July 2025", "1984" and "Around 1962", with "c. 1962" in the year column.
  - An undated event has an empty year column. Undated events come last.
  - On phones, the year sits above each card and the line runs down the left edge.
- **Album page (owner's pick, 2026-11-25):** the timeline sits on the tree page's album page (§4.2): the Members book's endpaper dots on its `--endpaper` green (owner's call, 2026-11-25), inside a thin double frame, with soft fades at its top and bottom edges.
  - Only the timeline scrolls, inside the frame (the dots scroll with it); the title and + New event stay put. The page fills the window; with the New event panel open on a short window, the page scrolls too.
  - The line runs down the middle and the events take turns either side, each joined to its dot by a short tick, the year across the line from it. Phones keep one column with the line on the left.
  - Each card is a print mounted in the album: square corners, dark photo corners top left and bottom right, set slightly askew (−0.4° left, 0.35° right) and straightening as it lifts. Its date and place are in italic serif, `--print-date`.
- **Removing an event (admins, 2026-11-22):** a × at the top right of each card (shown on hover or focus; always on touch screens) asks *"Remove “…”?"* with *"It leaves the timeline for everyone. You'll have a few seconds to undo."*, **Keep it** / **Remove** (§2.4a).
  - The event slides out at once and a toast says *Removed “…”.* with **Undo** (§2.4b).
  - The server is only told once the toast runs out, so Undo has nothing to put back; closing the tab before then keeps the event.
  - If the server refuses, the event comes back and a toast says *Couldn't remove “…”.* and why.
- **Motion:** events slide in when saved and out when removed, and the others glide into their new places.
- **Year handle (owner's pick, 2026-11-22; slimmed 2026-11-25):** when the timeline spans two years or more, a slim green handle (28px wide) sits on the line, 42% down the album page.
  - It shows the month of the event it's on (*Nov*), not the year, which is already beside it on the timeline; an event with no month shows its year (*’84*), an undated one *—*. **▲** (newer) and **▼** (older) glide a year at a time.
  - Its taps reach past its edges, but the grip is 30px tall, under §1.3's 44px (owner's call for a smaller handle).
  - At the very top of the timeline it reads the newest year and at the very bottom the oldest, so every year can be reached however little the timeline scrolls.
  - Dragging its middle scrubs a year per 26px; the up and down arrow keys step too.
  - The year labels it's on turn `--accent` and grow slightly; scrolling moves it along.
- **+ New event, as built:** shown to admins only, since members can't add events yet.
  - **Motion (owner's pick, 2026-11-22):** the panel grows open and shrinks closed; the precision switch's white pill glides to the choice; Save shows three bouncing dots while saving, then a check drawing itself with *Saved* for 0.7s before the panel closes.
  - The date control follows the precision picked:
    - **Exact day:** the browser's date picker, as for birthdays.
    - **Month:** a month menu beside a year box. Safari has no month picker.
    - **Year** and **About:** a year box.
    - Save waits for a title, and for a four-digit year and a month when they're asked for. The date is optional.
  - **+ Add person** opens a name search of the tree (five matches at a time). Each pick becomes a chip with a remove ×.
  - Saving closes the panel, says *Saved "…"*, and the event takes its place on the timeline by date.
  - A refused save keeps the panel and what was typed, and says why.

### 4.5a An event (`/events/<id>`)

Owner's picks, 2026-11-25: layout **B2, full-width cover**, and the **full-screen viewer** for its photos. Clicking anywhere on a timeline card opens its page (the title is the link; an admin's × stays above it), and Events stays lit in the menu.

- **‹ Events** back to the timeline. On the album paper: the **cover**, the event's first photo across the full width, with the title and *date · place* on it over a soft shade; then the story, *In these photos: …* (names from the photos' tags), and the rest of its photos and videos as mounted prints with their captions.
- **Until uploads arrive (Phase 5)**, the cover is a dashed frame, *No photos or videos yet* / *The first photo added becomes the cover.*, with the title, date · place and story under it.
- Under the album, links to the events either side on the timeline: **‹ Newer** and **Older ›**, each with its title · year; none at either end.
- An event that isn't there (removed, or a wrong link): *This event isn't in the album. It may have been removed.*
- **Viewer (Phase 5):** tapping the cover or a print opens a dark full-screen viewer on it: ‹ › arrows, swipe on a phone, ← → keys, Esc or × to close; under the photo its caption, who's tagged (links to their profiles), *3 of 6*, and thumbnails to jump. Videos play there.

### 4.6 Stories (own menu item)
- **Story of the week** hero: large video still with play button and duration, title, storyteller (avatar, relation, recorded date), short summary, people/topic chips, **Watch the story**.
- **Storytellers** row: filter by teller (shows count). Clicking again clears.
- **All stories** grid: thumbnail, length, title, teller · year, "About …". Topic chips. Search covers what was said, not just titles. **+ Add a story**.
- **Your drafts** (only when you have some; admins see everyone's): a row above All stories with the same cards, a "Draft" chip and the step reached, each with **Continue editing**, which reopens Add a story at that step.
- **Look A, "Screening room"** (owner's pick, 2026-11-26): the story of the week as a dark screen (still left, text right, gold **Watch the story**), the storytellers as round portraits with gold rings, and Your drafts and All stories on the album paper, each story a mounted print with photo corners (still, title, *teller · recorded* in the print-date colour, summary). Topic chips sit beside the album's title.
- **Built ahead of media (2026-11-26):** the stills are placeholders, with no length, until uploads arrive (Phase 5); a draft shows its summary rather than the step reached. **+ Add a story** (beside the search) and each draft's **Continue editing** show to admins only, like the guide (§4.7b); Continue editing reopens the guide at its first step, as drafts don't keep the step reached. Search asks the server, so it covers what was said; storyteller and topic filter what it returns.
- **Sample stories** (`make seed`, 2026-11-26) follow the owner's newer Stories mockup rather than `Stories.dc.html`: the Pluviose family only and video only, so Rose's and Lucien's stories (Lucien's a cassette) are left out.

### 4.7 A story
- Player: dark frame, big play/pause, progress bar, time, **Captions** (on by default, large 20px on dark), Full screen.
- Title, *"Recorded October 2026 in Rose's kitchen"* (no "filmed by": dropped 2026-11-26).
- **Transcript** with timestamps; clicking a line jumps there; the current chapter's lines are highlighted; search box.
- Side: **Told by** card · **Chapters** (click to jump; current one highlighted) · **People in this story** (can include people not in the tree) and matching years on the timeline · **More from Rose**.

- **Layout "Theatre"** (owner's pick, 2026-11-26): the screen across the full width, the title with *Recorded <when> in <place>* in the print-date colour, then the transcript as the main column (chapter headings in the print-date colour, timestamps, its own search that marks the words found) beside frosted cards: **Told by** (portrait, *Your father · 2 stories*, linking to their profile) · **Chapters** · **People in this story** (profile links; people not in the tree in italics) · **More from <first name>**. No "filmed by".
- **Built ahead of media (2026-11-26):** the screen says *Video coming with uploads*; until then Chapters jump to their heading in the transcript, and lines don't seek. "Also on the timeline" and the current line lit wait for the player (Phase 5). A draft says *Draft · not shared with the family yet*.
- **Edit story** (2026-12-04): admins see it under the title, beside Hide this story; it opens the Add a story guide on the story.
- **Hide this story** (owner's call, 2026-11-26): only its storyteller sees it, under the title, while the story is shared. It asks *Hide “<title>”?* (*It goes back to a draft that only you, whoever added it and admins can see. It won’t be shared again unless you agree.*, **Keep it shared** / **Hide it**), then takes it back to a draft and withdraws consent (§9.6).

### 4.7b Add a story (from **+ Add a story** on Stories; admins, or members with `MEMBERS_CAN_CONTRIBUTE`)
A five-step guide with a clickable step bar (Storyteller · Recording · Details · Transcript · Share), **Back / Save as draft / Continue** at the bottom of every step.
1. **Storyteller:** search the tree; pick a person card (radio). "Not in the tree yet? Add them first."
2. **Recording:** choose **Upload a file** (drop zone, any phone video; large files upload in parts and resume if the connection drops; progress shows "72% · 2.4 GB") or **Record now** (camera preview, big record button, timer, tips: quiet room, phone sideways, sit close). Beside it, **Questions to ask** prompts (*"How did you and Lucien meet?"*, *"What did you bring with you when you left?"* …).
3. **Details:** title, where it was recorded, when (Exact day · Month · Year · About), short summary, topic pills (Growing up, Moving & immigration, Weddings, Work, Recipes, Holidays), people in this story (chips + Add person).
4. **Transcript:** "Ready, please check it" + *Spoken in* (Haitian Creole · French · English · A mix); note that Creole needs a human read-through; each line is an editable box with its timestamp; **Show English translation** switch shows a translation under each line. **Chapters** panel: small player + **Start a chapter here (21:30)**, list of chapters.
5. **Share:** required consent checkbox *"Rose agreed to share this recording with the family."*; choose **Save as draft** (only you and admins) or **Publish to the family**. Publishing is disabled until consent is ticked (drafts don't need it).
Finish screen: *"Your story is on its way"* with steps ✓ Recording uploaded · … Preparing the video · … Making captions; **Back to Stories** / **Add another story**. The story shows as "Processing…" in the Stories list until ready.
- **Built ahead of media (2026-12-04), layout "One sheet"** (owner's pick of two): the step pills above one frosted sheet on the sky band. Four steps, without **Recording** until uploads arrive (Phase 5): Storyteller · Details · Transcript · Share. Admins only, at `/stories/new`; `/stories/:id/edit` reopens a story.
  - **Storyteller:** the tree's people as cards (the one picked, then those who've told stories, then A–Z), and a search; picking the one picked again clears it. Under them: *"Not in the tree yet? Add them from a relative's profile first. Your draft keeps everything else."* (owner's wording, 2026-12-04).
  - **Details:** the date field is New event's (Exact day · Month · Year · About). People in this story: type a name to pick someone from the tree, or add the name as *not in the tree*.
  - **Transcript:** typed or pasted into one box, one line per thing said; a line may start with its time (*8:15*), or follow a time on a line of its own as copied transcripts do, and one without keeps the time before it. A preview beside it shows the lines under their chapters as the story page will. Chapters are rows of a time and a title. No machine transcript, translation or "Creole needs a read-through" note.
  - **Share:** the consent box and **Save as draft** / **Publish to the family**; publishing waits for consent. A title is needed to save at all; what stops a save is named with its step. Sharing needs a storyteller. Picking another storyteller clears the consent box. Editing a shared story, every step's save reads **Save changes** and keeps it shared; Share offers no draft-or-publish choice. A save sends only what changed, and leaves the tags of people since removed from the tree in place.
  - **Finish:** *Shared with the family* or *Saved as a draft*, with **View the story** / **Add another story**; no processing steps.

### 4.8 My profile
**Since 2026-11-21 (owner's call):** the Requests card, the Sign-in card and Suggest a relative have left this page for the account panel (§2.1), the Requests page (§4.8a), the Account page (`/account`, Change password only) and, since 2026-12-15, a Suggest a relative page of its own (`/suggest`): opened straight on the form, centred, one question per screen like Request access (§3) — names, birthday (optional), how they're related (optional, "of" you by default), their email, a note (optional), then a review with Edit links and **Send suggestion**; the thanks offers **Suggest someone else** and **Back to Home**; the side column keeps **See me in the tree**. Their behavior below is unchanged.

Photo + story editor · name and birthday · contact rows (phone, email, address, WhatsApp, Instagram, Facebook, others) with switches: **Only me / Visible to family** for email and social accounts, **Only me / Family can ask** for phone, WhatsApp and address; a **"Requests for your details"** card at the top of the side column (*"Darline Monestime asked for your phone number." — Share / Not now*; sharing reveals it to that one person; declining is silent), and under it **Shared with**: one line per person you shared with (*"Darline Monestime · phone number"*) and a **Stop sharing** button that revokes it; add button reads *"+ Add a phone, email, address or social account"* · Sign-in (Change password, Sign out) · **"Know someone who should be here? Suggest a relative"** · **See me in the tree**.

Not drawn in the mockup, settled with the owner (November 2026):
- **Your story** has a **Save** button that stays under the box, dimmed until the text changes; **Cancel** appears beside it while there's an unsaved change. Saving says *"Saved."*
- **Name, birthday and photo:** a quiet **Edit** link under the birthday line, or a click on the initials circle (which carries a small camera badge), opens one form in place: First name · Middle name (optional), Maiden name (optional) · Last name, Nickname (optional) (laid out like Edit details; stacked on phones), Birthday, with Save / Cancel. A blank nickname, middle or maiden name is cleared. Members may fix their own maiden name (owner, 2026-12-13). The card shows the middle name in the full name, with the nickname in quotes under it (Manage profile's card too). The circle stays on the left with *"Photos are coming soon."* until uploads arrive (Phase 5). People fix their own details, since admins can't know every birthday (owner's call). A partial date on file (*"1978"*) stays unless a full one is picked; emptying a full date removes it. The mockup's *"· only you and admins see the year"* is dropped (owner's call).
- **Contact rows:** a quiet **Edit** link beside each row's label opens an inline form (the value and an optional label such as "Mobile" or "Work"; type and platform never change), with **Remove** inside it. The add button opens the same form with a **Type** list first. New rows start as "Only me". Rows keep the mockup's order: phone, email, address, WhatsApp, then social accounts.
- **Change password** opens inside the Sign-in card: current password, new password with the strength meter, **Confirm new password**, the line *"You'll be signed out everywhere, this device too, and sign in again with the new password."*, Save / Cancel. Afterwards it goes to **Sign in** with the email filled in and *"Password changed. You're signed out everywhere, so sign in again with your new password."* The card's status line reads *"Password set"* (no Google).
- **Phone and WhatsApp numbers** get dashes once all 10 digits are in, with no +1 needed: *1115550000* reads *111-555-0000*, and *11115550000* reads *1-111-555-0000*. Any other number (with a **+**, or shorter or longer, like a Haitian *3412-3456*) stays as typed.
- The mockup's line *"Admins can see all information you enter."* is dropped (owner's call); the invitation email still says it.
- A login not yet linked to anyone in the tree sees *"Your login isn't linked to you in the tree yet, so there's no profile to fill in. An admin can link it."* and the Sign-in card.
- **Requests for your details** stays at the top of the side column even with nothing to answer: *"No requests right now."* **Share** and **Don't share** each ask first, in the confirm dialog (§2.4a; inside the request until 2026-11-22): *"Share your phone number with Darline?"* with *"Darline will see every phone number you've set to “Family can ask”, including ones you add later."* **Yes, share** / **Cancel**, or *"Don't share your phone number with Darline? You can't change your mind later."* **Yes, don't share** / **Cancel** (owner's calls: against an answer given by accident, and the mockup's **Not now** reads **Don't share**, since a decline is final). An answered request stays in place for the rest of the visit, saying *"Shared with Darline."* or *"Not shared. Darline won't be told."* **Shared with** sits inside the same card, under the requests, once something is shared. A share covers every detail of that kind set to "Family can ask", later ones too (architecture §5.2), so the card's footer says so instead of the mockup's *"Sharing shows it to that one person only."*: *"Sharing shows that one person every detail of that kind you've set to “Family can ask”, including ones you add later. You can stop sharing any time."*
- **Stop sharing** asks first, in the confirm dialog (§2.4a): *"Stop sharing your phone number with Darline?"* **Yes, stop** / **Keep sharing**. A share taken back can't be given again, and they can't ask twice; **Don't share** is just as final, only silent. Afterwards: *"Stopped sharing your phone number with Darline."*
- **Suggest a relative**: the card's line reads *"Suggest a relative and an admin will take a look. If they approve, your relative gets an invitation by email."* (the mockup's *"… an admin will send them an invitation"* promised too much). The button opens a form inside the card: **First name** · **Last name** · **Middle name (optional)** · **Nickname (optional)** (since 2026-12-06, like Request access), **Their birthday (optional)**, **Their email**, *"How are they related? (optional)"* as *"They're the [—] of [your name]"* (Request access's list; the name starts as yours and can be changed, so the admins' queue can find it in the tree), *"Anything else? (optional)"*, then **Send suggestion** / **Cancel**. Afterwards: *"Thanks. An admin will take a look, and if they approve, Darline gets an invitation by email."* and **Suggest someone else**. A login linked to nobody sees neither card.
- **Emails card** (mockup board *My profile: the Emails card*, 2026-12-15), under Contact details, and for a login linked to nobody too: **Reminder emails** with *"One email at 8 am on days with a birthday, an event a week away or, for admins, a request waiting."* and an **On / Off** switch that saves as soon as it's flipped (the contact rows' switch), then *"Sent to darline@example.com, the address you sign in with."*

### 4.8a Requests (`/requests`)
Owner's pick R1, 2026-11-21: requests for your details on their own page, opened from the account panel. Title *Requests*, then *"Family asking for your phone number, WhatsApp or address. They only see it if you say yes."* Three tabs: **Waiting** (with its count), **Answered** (*✓ Shared*, *Not shared* or *Stopped sharing*, newest first) and **Shared with** (Stop sharing, as before). The tabs are Radix Tabs (arrow keys, Home and End move and select; one Tab stop), with a 2.5px `--accent` underline that glides to the tab picked (2026-11-22). Share, Don't share and Stop sharing keep §4.8's confirm steps and wording; an answer given on this visit stays in Waiting, saying what happened. The server now lists answered requests too (pending first); a requester is still never told of a decline. The footer keeps the sharing note.

### 4.9 Full profile (from "Open full profile" / "View profile")
Back to the tree · portrait, relation, complete name, first · middle · maiden · last (*Nadège Monestime Pluviose*; the middle and maiden names show only in profile headings, here and on My profile / Manage profile; owner, 2026-12-13), the nickname in quotes under it, birthday, place, story · **Center the tree on Nadège** and a dashed **Request phone number** button (never the number itself, unless she has shared it with you) · family grouped as Parents / Married to / Siblings / Children / Step-children / Grandchildren · photos · moments (events + stories).
- Foster parents and children are listed with their own (Parents, Children), marked *"Foster parent"* / *"Foster child"* when they have no relation to the viewer, so an admin sees a foster link they added.
- **Manage profile (admins only;** mockup *Manage someone's profile*, option A, approved 2026-12-06**):** an outlined **Manage profile** link beside *Center the tree*, on anyone's profile, opens `/people/<id>/manage`: My profile's page for that person. Title *"Nadège's profile"*; a tinted note *"You're managing this profile as an admin"*, then *"Nadège has no login yet, so admins keep it up to date. If she joins, she'll see what you filled in here on her own My profile."* or, with a login she can use, *"She can change this too, on her own My profile."*, for a login that's turned off *"Nadège's login is turned off, so admins keep it up to date."*, or, for someone who has passed away, *"Admins keep Nadège's profile up to date."* (and the contacts note drops the consent line); the name with the nickname in quotes, *Born …* and **Edit details**; *"Nadège's story"*; **Contact details** with *"What you add starts hidden. Turn it on only once Nadège says it's OK."*, where an off switch reads *Hidden*, and a phone, WhatsApp or address can't be turned on for someone without a login they can use (*"Hidden: needs a login to ask"*), since nobody could answer the request; aside **See Nadège in the tree** and *"← Back to Nadège's profile"*. An admin's own goes to My profile; members are sent back to the profile. Members still edit only their own, on My profile.
  - **Edit details** (mockup *Nicknames and person details*, approved 2026-12-05) opens a bottom sheet like *Adding a relative*'s: *"Edit Rose's details"*, *"For everyone in the tree, with a login or not. Leave out anything you don't know."* Sections **Name** (First · Middle (optional), Maiden name (optional) · Last, Nickname (optional): the complete name's order; owner, 2026-12-13), **Born** (Birthday · **How sure**: Exact day / Month / Year / About; Birthplace (optional); Sex: Female · Male · Other · Not known), **Life** (Living · Passed away, which adds *Date of death (optional)* with its own *How sure*), **About** (*A few words (optional)*), then **Save**. Only the fields changed are sent.
- **Adding a relative (admins only):** no mockup in the design; it follows a prototype the owner approved on 2026-11-20. Parents, the last partner group (or an empty *"Partners"*), Siblings and Children each end in a dashed card: *"Add a parent"*, *"Add a partner"*, *"Add a brother or sister"*, *"Add a child"*. For admins these groups show even when empty. The card opens a bottom sheet on every screen (Radix Dialog; owner's pick, 2026-11-22): it springs up from the bottom edge, and dragging its grab handle down, or Escape, Cancel or a tap on the dimmed page, slides it away. It asks one question per screen, an answer moving on by itself, with Back, Cancel and step dots:
  - *"Who is Nadège's child?"*: one search box over the tree, its last row *"Add someone new"* once something is typed. Someone new then gets *"What's their name?"*: First name, Middle name *(optional)*, Last name and Nickname *(optional)* in empty boxes, two by two (one column on phones), and a small *Next* on the right that waits for a first name; nothing typed in the search is split into a name (owner, 2026-12-05). Someone already related that way is listed but can't be picked (*"Already Nadège's child"*).
  - Parent or child: *"Birth mother / Adopted Nadège / Fostered Nadège"* or *"Born to / Adopted by / Fostered by Nadège"*. A child then asks *"Who is Paolo's other parent?"* among her partners, or *"Someone else, or not known yet"*.
  - Partner: *"Are they married?"*, then *"Are they still together?"*. Sibling: *"Which parents do they share?"* when more than one is recorded, *"Both"* offered only when there are exactly two; always a birth sibling (an adopted one is added as a child from the parent's profile). With no parents recorded, it asks for a parent first.
  - Last: *"Add Paolo Pluviose?"* with both people and the link word between them, a sentence, and one button. The new card is then highlighted, and a toast offers **Undo** (taking off the links, and the person if they were new) until it's put away with *"Done"* or the admin leaves the profiles; it has no time limit, and a retry after a failed Undo carries on where it stopped.

### 4.10 Members & invites (admins only)
Tabs: **Requests (n)** · **Invite someone** · **Everyone (n)**.
- **Requests:** name with the nickname in quotes, *"Born March 14, 1990 · email"* (requests from before 2026-12-06 have no birthday), a chip (*Pluviose family* or *Married into the family*; an older Monestime-side request shows as family), source chip ("Asked on the sign-in page" / "Suggested by Stanley Jean-Louis"), **Related to** lines with a badge **✓ In the tree** or **Not found — check spelling**, their note, when. **Approve & invite** → Invite tab with that person preselected. **Not now** → quietly set aside (they're never told), with Undo for 90 days (declined requests are deleted after that).
- **Invite someone:** 1) pick the person **in the tree first** ("Not in the tree yet? Add them first") · 2) email + role (Member / Admin, each with a one-line description) · 3) **Who is the invitation from?** (defaults to the member who suggested them, otherwise you; other admins selectable) · 4) live email preview. **Send invitation** → *"Invitation sent to Kervens, from Stanley Jean-Louis."*
- **Email copy:** subject *"<From first name> invited you to the family hub"*; body *"Bonjou Kervens, <From full name> invited you to the Pluviose Family Hub — a private place for our family's tree, photos and stories."*; if the sender isn't the admin who approved it, add *"Approved by <admin>, admin."*; button **Set up my account**; small print about the 7 days and admins seeing everything.
- **Everyone:** table (scrolls sideways on small screens): name, sign-in email (admins only), role, status (Active · Invited · expires in N days · Invited · expired · Disabled), and one action (**Send password reset** / **Resend invitation**).

Wording rule everywhere: say **"admin"**, not "family admin".

---

## 5. Product rules settled during design

1. Sending invitations is **admin-only**. Members can **suggest** a relative; suggestions land in Requests.
2. Admins build the tree ahead of time; an invitation is always **linked to an existing person**, so new members land in the right place.
3. The invitation shows who it's **from** (the suggesting member if there is one); the record also keeps who **sent** it.
4. Request access exists (this reverses plan §16.4), always answers the same way, and never creates an account.
5. No surnames in welcoming copy (inclusive of in-laws and name changes).
6. Contact details, social accounts included, default to "Only me". Phone numbers, WhatsApp and addresses are never shown in lists; they are shared person-to-person on request.

---

## 6. Trees (illustration and motion)

Everything here is decorative; with reduced motion, show the final frame without animation.

### 6.1 Sign-in tree (retired)
Removed with the green cover on 2026-12-05 (§3); kept here for the drawing trick the tree page reuses.
Generated once (seeded, deterministic) and embedded as inline SVG:
- **Shape:** trunk 235 units from the ground, recursive branching to 6 levels (2 splits, sometimes 3 near the trunk), spread 23°→19° per level, each branch 70–80% of its parent, slight random bend, angles pulled 22% toward vertical so the crown is taller than wide. Stroke widths 7.5 → 1.4; round caps. ~136 branches.
- **Leaves (~116):** at most forks, part-way along some branches, and every tip; radius 7–16; palette in §1.1.
- **Scene:** two faint mountain ridges (back peaks about halfway up the trunk, front ridge lower), a ground line, a few grass marks, 8 light roots below ground. **These never move.**
- **Growth timeline:** mountains draw 0.05–1.2s · ground 0.05s · roots 0.15–0.6s · trunk from 0.75s · every branch starts when its parent is 82% drawn, drawing at 195 units/s · leaves pop (0.4s scale-in) the moment their branch reaches them · fully grown ≈ 4.7s. **The app plays this whole timeline 2.35× faster (owner's choice, 2026-11-14), so the tree is fully grown in about 2s;** the leaf colour cycle and the sway keep their pace.
- **Drawing trick:** `pathLength="100"`, `stroke-dasharray: 100`, animate `stroke-dashoffset` 100→0, and keep **opacity 0 until the stroke starts**, otherwise round caps show as dots before the line draws.
- **After growth:** each leaf fades to a second neutral color and back on a **3s** cycle, starting 0.6s after it appears, neighbours offset by 0.3s (stand-in for photos switching). Only the trunk/branches/leaves group sways, ±1.5° over 4.5s, pivoting at the base of the trunk.

### 6.2 Home tree (small)
- Same size as the original hero illustration: **320 × 260**.
- Shape: trunk + **two main branches** (Dad, Mom) + upper trunk (You) + two short outer branches (Fritz, Sabine). Six branches, six small leaves.
- Same scene (two faint ridges, ground, grass, four roots), same rules: grows from the ground quickly (ground and roots by ~0.4s, trunk 0.42s, main branches 0.75s, top and outer 0.8–1.1s; fully grown ≈ 1.45s), each person pops when their branch arrives, only the tree sways (±1.5°, 6s, starting at 1.8s).
- People circles: You 22, parents 18, siblings 15 (radius). After growth they take turns showing their photo (cross-fade inside the circle + accent ring) every **3s** starting at 2s, on a 15s loop; the caption under the tree changes to match ("Mom · Christmas 1987"). Real photos come from media tagged to each person; fall back to initials.

### 6.3 Other motion
- Page content fades up 14px (0.6–0.8s).
- Tree page: generations cascade in (80ms apart, 0.4s each), lines draw in after them (0.4s), and the chain to the focus person fades green (150ms).
- Menu hover 150ms.
- Dialogs spring open (§2.4a). Motion's animations (the `motion` package) follow reduced motion and Pause motion through one `MotionConfig` at the app root.
- No looping motion anywhere else.

### 6.4 Pausing the motion
The swaying, the leaf colour cycle, and the Home photo/caption cycle run longer than 5 seconds beside other content, so each tree gets a **Pause motion / Play motion** text button (a real `<button>` whose text says what it will do, so no `aria-pressed`, 13px `--muted` under the tree or its caption, 44px tall hit area). Pausing freezes everything as it is (portraits stay on their initials) and stops the photo cycle; it's one choice for the whole site, remembered for the session. With reduced motion there is nothing to pause, so the button is hidden. (WCAG 2.2.2.) **Owner's choice (2026-11-21):** neither has the family tree page, for more room; its portraits follow the choice made on Home, and reduced motion still stops them. **Owner's choice (2026-11-22):** nor does the Home tree, whose leaves now sway; it follows reduced motion and a choice already made elsewhere. The Members book has none either, as drawn: its sheen, cover lift, peeking corner and portrait fades follow the same choice (§4.3).

---

## 7. Sample family used in the mockups (made up)

Signed-in viewer **Maya Pluviose** (admin). Parents Jean-Robert & Nadège Pluviose (née Monestime) · husband Stanley Jean-Louis · children Naïka & Mackenson Jean-Louis · granddaughter Naomie Désir (Naïka & Ralph Désir) · brother Fritz & Fabienne Pluviose (Kervens, Esther, Jonas) · half-sister Sabine Pluviose (Jean-Robert & Guerline Saint-Fleur) · Pluviose grandparents Joseph & Marie-Claire · great-grandparents Jean-Baptiste & Anne-Marie · Monestime grandparents Lucien & Rose · aunt Marie-Thérèse Pluviose (son Peterson) · uncle Frantz & aunt Mirlande Monestime (daughter Darline). Use these (or the seed family) for the Playwright smoke test and Storybook-style fixtures; never real relatives in the repo.
