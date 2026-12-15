# Platai — Product Instructions

This is the authoritative product specification. Code follows it; when a change
alters product behavior, this file changes in the same pull request.

Section numbers are stable references for issues ("instruction.md section 7").

---

# 1. Product objective

Platai is a self-hosted app for one household's food: the recipes it cooks,
what it plans to eat this week, what is already in the kitchen, and what to buy.

The product loop:

```text
source -> recipe -> meal plan -> grocery list (minus pantry) -> cooked
```

Platai replaces Feedme. It keeps Feedme's ideas (staged imports, pantry-aware
grocery lists, optional AI) and rebuilds them on Setrai's foundation: a
documented API for everything, structured data, small feature modules, and a
codebase an agent can work on one feature at a time.

---

# 2. Product identity

- Name: Platai. Written with a capital P in prose, `platai` in code, images and
  URLs.
- Tagline: "Recipes, plans and groceries, on your own server."
- Tone: calm, precise, kitchen-practical. No exclamation marks, no emojis.
- Accent color: terracotta (see `src/client/app/styles/tokens.css`). Light and
  dark themes follow the device.
- Platai is a sibling of Setrai and shares its conventions, but has its own
  identity; it does not reuse Setrai's name, colors or icons.

---

# 3. Product principles

1. **Works without AI.** Every core flow (adding, importing from a URL, planning,
   shopping) works with AI disabled. AI only speeds up input.
2. **API first.** Every action in the web app is a documented REST endpoint.
   The web app, the Omarchy plugin and agents are all clients of the same API.
3. **Structured data.** Ingredients are quantity, unit, food and note, not
   free text, so they can be scaled, merged and compared with the pantry.
4. **SQLite is the source of truth.** One database file under the data
   directory. schema.org Recipe JSON is the portable import and export format.
5. **Nothing is added behind the user's back.** A recipe enters the library
   only when the user saves it: an import opens in the editor first, and
   Chef saves only on request.
6. **One household, trusted network.** No accounts, no public multi-user mode.
   API keys identify other apps; see `docs/security.md`.
7. **Time zone aware.** "Today" and "this week" follow the profile time zone
   everywhere: web app, API, plugin and agents.
8. **Small, boring, durable.** Few dependencies, no frontend framework, no ORM,
   migrations for every schema change.

---

# 4. Core navigation

Primary destinations, in order:

| Destination | Path | Purpose |
|---|---|---|
| Today | `/today` | Today's planned meals, what to cook next |
| Recipes | `/recipes` | The library: search, filter, open, edit |
| Plan | `/plan` | The week grid of meals |
| Groceries | `/groceries` | The current shopping list |
| Pantry | `/pantry` | What is in the kitchen |
| Settings | `/settings` | Profile, units, API keys, AI status, backup |

The **+** on Recipes opens Add a recipe (`/recipes/add`): a link, a photo or
pasted text (with AI), JSON, or writing it by hand. A link, photo or text
import opens in the recipe editor (`/recipes/add/import`) to check and save.
Pages shared from other apps open Add a recipe with the link filled in.

On narrow screens the navigation is a bottom bar; on wide screens a top bar.

---

# 5. Recipes

## 5.1 Fields

| Field | Notes |
|---|---|
| `name` | Required, at most 200 characters |
| `slug` | Derived from the name, unique, stable once created |
| `description` | Optional, plain text |
| `servings` | Positive number; the base for scaling. Default 4 |
| `yieldText` | Optional free text ("1 loaf", "24 cookies") |
| `prepMinutes`, `cookMinutes`, `totalMinutes` | Optional integers. Total defaults to prep + cook |
| `calories`, `caloriesEstimated` | Optional whole kcal per serving (ADR 008), from the source, typed in, or estimated by the AI (then marked and shown as "about") |
| `ingredients` | Ordered list; see section 6. Groups allowed ("For the sauce") |
| `steps` | Ordered list of plain-text steps. Groups allowed |
| `tags` | Free tags, lowercase, used for filtering |
| `category` | One of: breakfast, main, side, soup, salad, dessert, snack, drink, sauce, baking, other |
| `cuisine` | Optional free text |
| `image` | Optional, stored under the data directory |
| `sourceUrl`, `sourceName` | Where the recipe came from, if anywhere |
| `notes` | Personal notes, never exported to other sites |
| `favourite` | Boolean |
| `rating` | Optional 1-5 |
| `createdAt`, `updatedAt` | Server-set |

## 5.2 Library

- Search matches name, tags, cuisine and ingredient foods.
- Filters: category, tag, favourite, total time (under 20, 40, 60 minutes),
  "can make now" (every required food is in the pantry; see section 10).
- Sorts: name, recently added, recently cooked, most cooked.
- A recipe can be archived (hidden from the library and from planning, kept for
  history) or deleted. Deleting a recipe that appears in the meal plan or cook
  log is refused (`409`) until it is archived instead or removed from the plan.

## 5.3 Recipe page

- Shows ingredients scaled to a chosen number of servings. Scaling is display
  only and never changes the stored recipe.
- Cook mode: large text, the screen stays awake, steps one at a time, ingredient
  amounts visible.
- Actions: add to plan, add ingredients to groceries, mark cooked, edit,
  duplicate, share, export as JSON.
- Share sends the recipe through the device's share menu, made in the
  browser with no link and no server route. As text: name, servings shown,
  ingredients scaled to them under their groups, numbered steps and the source
  link; personal notes are never included. Without a share menu the text is
  copied, or shown to copy on plain HTTP. As a card: a 1080x1350 picture in
  the light palette with the dish photo, name, time, servings and ingredients
  (without notes); lines that do not fit end with "and N more". It is shown
  as a preview first and shared on a second tap; without file sharing (plain
  HTTP) it downloads.

## 5.4 Images

- Uploaded images are checked by content (JPEG, PNG, WebP), size-limited and
  stored under server-generated names in `<data>/media/recipes/`. Resizing and
  metadata stripping need an image library and wait for a decision record.
- An image failure never blocks saving a recipe.
- Images no longer referenced by any recipe (such as the picture of an import
  that was never saved) are swept after a grace period.

---

# 6. Ingredients

## 6.1 Structure

Each ingredient line has:

| Field | Example | Notes |
|---|---|---|
| `quantity` | `1.5` | Optional number. Ranges keep `quantityMax` ("2-3 cloves") |
| `unit` | `cup` | Optional, a known unit key or free text |
| `food` | `flour` | Required for anything that should reach a grocery list |
| `note` | `sifted` | Preparation or qualifier, not shopped |
| `optional` | `false` | Optional lines are not added to groceries by default |
| `original` | `1 1/2 cups flour, sifted` | The text as imported, kept for review |

A line with no food is a heading or a free note and is never shopped.

## 6.2 Parsing

- Text lines are parsed into the structure above on import and when typed.
  The parser handles fractions (`1/2`, `½`), mixed numbers, ranges, metric and
  US units, and common abbreviations.
- Parsing is deterministic and never uses AI. Preparation after the food
  becomes the note with or without a comma ("garlic, minced", "garlic minced",
  "carrots peeled and diced", "olive oil plus extra for frying"), unless the word
  is part of the food ("steel cut oats", "crushed tomatoes"). "Juice of 1 lemon"
  is 1 lemon with the note "juice"; "half a lemon" is 0.5; a package size before
  a can, jar or package ("1 15-ounce can") is a note.
- The editor shows the parsed fields next to the original text so mistakes can
  be fixed before saving.

## 6.3 Foods

- A food is a normalized name ("flour", "red onion") with an optional shopping
  category (produce, dairy, meat, bakery, pantry, frozen, spices, drinks,
  household, other).
- Foods are created on first use and can be renamed or merged ("scallion" into
  "green onion"); merging updates every recipe, pantry item and grocery line.
- Leading preparation and size words are not part of a food: "minced garlic",
  "2 large eggs" and "finely chopped fresh parsley" link to garlic, egg and
  parsley. Words that make a different product stay ("ground beef", "frozen
  peas", "dried oregano", "unsalted butter"). Foods that still differ but mean
  the same are merged by hand.
- A recipe line keeps the food as the recipe wrote it ("red pepper flakes") next
  to its link to the food ("red pepper flake"), and shows it that way while it
  still names that food; a renamed or merged food shows its new name. Counted
  lines ("2 onions") show the food name made plural by their count.
- Foods carry no nutrition data in v1.

## 6.4 Units

- Units belong to a dimension: mass, volume, count, or none (pinch, to taste).
- Within a dimension, quantities convert exactly (g, kg, oz, lb; ml, l, tsp,
  tbsp, cup, fl oz). Across dimensions they never convert silently.
- The profile unit system decides how amounts are displayed: as written (the
  default: each amount in the unit the recipe gives, only scaled), metric or
  US. Stored values keep the unit they were entered in.

---

# 7. Imports

Every import is the user's own action; nothing arrives by itself.

## 7.1 From import to recipe

- A link, pasted text or a photo becomes a draft that opens in the recipe
  editor with its picture, its source and any warnings ("3 ingredient lines
  could not be parsed"). Saving adds it to the library with the same
  validation as a recipe typed by hand; leaving asks first, and nothing but
  the picture was stored.
- JSON (one recipe, a list or a Platai export) is added at once, being
  structured already. One that fails validation is skipped and named with
  the reason; the others are added. A single recipe opens its page.
- Duplicate detection: an import whose source URL or normalized name matches
  an existing recipe is flagged, not blocked.

## 7.2 Sources

| Source | AI needed | Notes |
|---|---|---|
| URL | No | Reads schema.org Recipe JSON-LD from the page. If a page has none and AI is enabled, the page text may be sent to the AI |
| schema.org JSON | No | Pasted or uploaded; one recipe or a list |
| Platai export | No | The export format of section 13; restores everything except personal notes if the user chooses |
| Text | Yes | Pasted recipe text, structured by the AI |
| Photo | Yes, with vision | A photo of a recipe card or page |

A recipe that gives no cook time and no total time gets the times named in its
steps added up as its cook time (the upper end of a range, "3 minutes per side"
twice, plus about 10 minutes to come up to pressure for a pressure cooker). One
read by the AI (text or photo) without a prep time gets the AI's estimate of
the hands-on preparation. Either is flagged on the import; the total follows.

URL fetching follows the remote content rules in `docs/security.md` (timeouts,
size limits, no private network addresses unless allowed).

---

# 8. Meal plan

## 8.1 Entries

- A plan entry has a date, a slot, and either a recipe (with servings) or a
  free-text note ("leftovers", "eating out").
- Default slots: breakfast, lunch, dinner, snack. Slots are configurable in the
  profile (rename, reorder, hide), stored as keys so renaming does not break
  history.
- Several entries may share a date and slot.

## 8.2 Week view

- The week starts on the profile's week start day (Monday by default).
- Entries can be moved between days and slots, and copied.
- A week can be saved as a template and applied to another week.
- "Clear week" removes a week's entries after confirmation.
- The page shows the week's dates between previous and next (tapping the dates
  goes back to this week), the two ways of filling it (Suggest meals, Plan
  with Chef), and keeps templates and Clear week behind a More button.

## 8.3 Cooked

- Marking an entry cooked records a cook log entry (recipe, date, servings,
  optional note and rating). It never changes the pantry: amounts there are
  too rough to subtract from, so the grocery list asks instead (section 11).
- A recipe can also be marked cooked without a plan entry.

## 8.4 Suggestions

"Suggest meals" proposes recipes from the library for the empty slots of the
shown week, from today on (dinner by default; other slots can be chosen). It is
rules, not AI, so it works with AI off. Nothing is added until the user accepts;
each proposal can be swapped or removed first.

- A slot takes recipes of its kind: breakfast and snack their own categories,
  lunch, dinner and other slots Main, Soup or Salad.
- Ranking: recipes the pantry can make come first, then fewer missing foods;
  favourites rise; a recipe cooked or planned within 14 days sinks; on
  weekdays long recipes (over 45 minutes) sink and quick ones (30 or less)
  rise; the same main meat or fish is avoided on consecutive days.
- A recipe is proposed once per suggestion. Slots left over are reported.
- The same request gives the same proposal; "Try again" changes the seed.

---

# 9. Today

Today shows, for the current date in the profile time zone:

- the day's plan entries by slot, each with "open", "cook mode" and "cooked";
- the next planned day if today is empty;
- when today is empty, "What can I cook now?" (with AI, opening Chef's ideas)
  and Plan the week, and up to four recipes to cook again: favourites first,
  those cooked longest ago first, none cooked in the last 7 days;
- unchecked grocery count, if any.

---

# 10. Pantry

- A pantry item is a food with an optional quantity and unit, an optional note,
  and an optional "staple" flag.
- Staples (salt, oil, flour) count as always in stock: they are never added to a
  grocery list automatically, but can be added by hand.
- Items without a quantity mean "have some". They cover a recipe's need for that
  food regardless of amount.
- Items with a quantity are compared by amount when units share a dimension;
  otherwise they count as "have some".
- An item covers a recipe's food under another name for the same thing:
  a trailing piece word is ignored ("garlic clove" covers garlic) and so is
  "ground" before a dried spice ("turmeric" covers ground turmeric; not
  ginger, coriander, mustard or chili). This holds for the grocery list,
  cooking from the pantry and "can make now". Stock added for such a food
  (by hand, from a photo or by checking off a grocery item) goes to that item
  instead of a second one. No food is renamed or merged.
- On the grocery list, an ingredient whose note offers another food ("tomato
  sauce (or passata)") is covered when the pantry has that food.
- Checking off a grocery item can add it to the pantry (a profile setting,
  on by default).
- Several items can be removed at once, and the pantry can be cleared, with
  or without its staples. Both ask first.
- With AI vision, "Add from a photo" reads a photo of a cupboard, fridge or
  freezer into lines like "3 cans chickpeas", "500 g frozen broccoli" or
  "olive oil". An amount is given only when it is printed on the label (net
  weight or volume in g, kg, ml or l) or can be counted (loose items, cans,
  jars, packages); otherwise the line means "have some". The user ticks and corrects the lines,
  more photos can be added, and nothing is written until they choose Add.
  Foods already in the pantry start unticked, so their amount is kept.

---

# 11. Groceries

## 11.1 Generating

- A list is generated from a date range of the meal plan (default: the rest of
  the current week).
- Each planned recipe's ingredients are scaled to the planned servings, then
  merged by food. Amounts in the same dimension are summed and shown in the
  profile unit system; amounts that cannot be combined stay as separate lines
  under the same food.
- Pantry coverage is applied (section 10). A line the pantry covers is not
  dropped: it goes to "From the pantry" (11.2), since the pantry is often
  out of date. A line covered in part is the rest to buy and says what the
  pantry has ("Pantry has 200 g"). Lines a staple covers are left out.
  Optional ingredients are left out.
- Each line remembers which recipes and dates it came from.

## 11.2 The list

- Lines are grouped by shopping category, then sorted by food name.
- Lines can be checked, edited, deleted, or added by hand (free text is parsed
  like an ingredient line).
- Regenerating keeps manual lines and checked state for lines that still apply,
  and never duplicates.
- "Clear checked" removes checked lines.
- "From the pantry", folded above the categories with the count still to
  check, lists what the pantry should have. Ticking a line means "have it";
  "Need it" puts the line on the list to buy and removes the pantry item, so
  the check keeps the pantry honest; "All good" ticks them all. Ticking a
  line here never adds to the pantry.
- There is one current list. A list can be exported as plain text for
  sharing; the export holds only what is to buy.

---

# 12. Profile and settings

| Setting | Default |
|---|---|
| Display name | empty |
| Time zone | set from the browser on first visit; treated as UTC until then |
| Unit system | as written |
| Week start | Monday |
| Default servings for new plan entries | 2 |
| Meal slots | breakfast, lunch, dinner, snack |
| Add checked groceries to pantry | on |

Settings also shows: API keys (create, name, revoke; the key is shown once), AI
status (enabled or not, and which capabilities), backup and restore, and the
running version.

---

# 13. Export, backup and restore

- **Recipe export**: one recipe or the whole library as schema.org Recipe JSON,
  extended with Platai fields under a `platai` key (structured ingredients,
  tags, notes). Importing it back is lossless.
- **Backup**: one archive containing the database and media, streamed, made
  from a consistent snapshot. Restore replaces the current data after taking an
  automatic safety backup; the newest 5 safety backups are kept.
- Backups contain API key hashes, never plain keys, and never `.env` values.

---

# 14. AI

AI is off by default and configured with any OpenAI-compatible endpoint
(`docs/configuration.md`). Requirements are described by capability, never by
model name:

- **Text**: chat completions. Enables text import, URL fallback and Chef.
- **Vision**: image input. Enables photo import.
- **Image**: image generation. Enables Chef's pictures of dishes.

AI features:

| Feature | Output |
|---|---|
| Text import | A draft for the recipe editor |
| Photo import | A draft for the recipe editor |
| Chef (14.1) | Recipes to save, ideas and answers; pictures of dishes |

Rules:

- AI output is validated like user input and always reviewed before it changes
  the library, the plan or the pantry.
- Only the data a feature needs is sent: the pasted text or the photo for an
  import; for Chef, the conversation and, while "Use my kitchen" is on, a
  summary of the kitchen (14.1). Notes and keys are never sent.
- Ingredient parsing and meal suggestions are rules, not AI, so they work the
  same with AI off.
- An AI failure shows a clear message and leaves everything as it was.
- `/api/capabilities` reports `ai` and `aiVision`; the client hides AI actions
  that are unavailable.

## 14.1 Chef

A round chef button (a chef hat and a whisk) floats in the corner of every
page while AI is available. It opens Chef on five choices:

- **Create a recipe**: what you would like, servings (the household's by
  default), a time limit (15, 30 or 45 minutes, 1 or 2 hours, or any), a way
  of cooking (slow cooker, where the limit is the hands-on time, or make
  ahead), how much to use the pantry (only, mostly, anything) and what to
  avoid. The result is a full recipe card; "Try another" asks for
  something different, "Change something" reworks it.
- **What can I cook now?**: three ideas from the pantry and the library, the
  user's own recipes first, each with what is missing. A library idea opens
  the recipe; a new one can be created. It always reads the kitchen, so it is
  off while "Use my kitchen" is off.
- **Plan my meals** (also "Plan with Chef" on the Plan page): days (the rest
  of this week, or next week when two days or fewer are left), meals (the
  shown meal slots, Dinner by default), Use what I have, Quick on weeknights
  (45 minutes Monday to Thursday), Include 1 new recipe to try, and wishes
  ("pizza on Friday"). Chef plans only meals that are empty, from library
  recipes whose category fits the meal, avoiding repeats and what was cooked
  in the last two weeks; a lunch can be leftovers of the dinner the day
  before. Each meal shows why, with Swap and Remove; a meal Chef left empty
  has "Fill it". "Add to plan" adds the library recipes and leftovers (as a
  note). A new dish is not added: "Write it" opens it as a recipe; saving it
  brings Chef back to the plan with the dish ready to add. The plan is kept for the browser tab ("Continue your meal
  plan"; "New plan" starts again). It always reads the kitchen.
- **Change a recipe**: one of the user's recipes (the open one on a recipe
  page) made vegetarian, vegan, lighter, dairy- or gluten-free,
  kid-friendly, halved, doubled, for the Instant Pot or slow cooker, with
  missing ingredients swapped for what the pantry has, or a change in the
  user's words. The result lists what changed; saving makes a new recipe and
  the original stays.
- **Ask a question**: a chat for everything else. "Ask about this" on any
  card opens it about that recipe.

Every recipe card shows ingredients and steps with "Save recipe" (it is added
to the library, then "Open recipe"), "Change something", "Ask about this"
and, when an image model is set, "Make a picture".

- "Use my kitchen", on by default, sends a summary with each request: pantry
  foods and amounts, recipe names (category, time, favourite) and the current
  week's plan, plus the open recipe on a recipe page. Off, only the request
  or conversation is sent (ADR 007).
- Pictures (`AI_IMAGE_MODEL`) are made only on request, from the recipe's
  name, description and ingredients: a photo of the finished dish with no
  text or people. A picture saved with a recipe becomes its image. "Make a
  picture" is also in the editor's Image section (it replaces the photo when
  the recipe is saved, also for an import) and on a recipe page without a
  photo; nothing changes until "Use this picture".
  Unused pictures are deleted after a day.
- Chef never changes the library, plan or pantry by itself.
- The conversation lives in the browser until "New chat" or the app is
  closed; it is not stored on the server.
- API: `POST /api/chef` (chat), `/api/chef/create`, `/api/chef/ideas`,
  `/api/chef/change`, `/api/chef/picture` and `/api/chef/save`
  (docs/modules.md).

---

# 15. API and integrations

## 15.1 REST API

- JSON over HTTP under `/api/`. Errors are `{ "error": "message" }` with a
  meaningful status (`400` invalid input, `404` missing, `409` conflict, `413`
  too large, `415` wrong content type).
- Dates are `YYYY-MM-DD` in the profile time zone; timestamps are ISO 8601 UTC.
- List endpoints accept the filters the web app uses, so other clients never
  need to filter on their side.
- Every endpoint is listed in `docs/modules.md` under its owning feature.

## 15.2 API keys

- Created in Settings with a name; shown once; stored only as a hash.
- A request with `Authorization: Bearer <key>` must present a valid key (`401`
  otherwise). Requests without a key are allowed from the trusted network, as in
  Setrai.
- `GET /api/api-keys/current` lets a client check its key.

## 15.3 Omarchy plugin

On standby: built only if wanted. A separate repository, `platai-omarchy`. It uses
only the public REST API with an API key. Expected views: today's meals, the
grocery list with check-off, and "mark cooked". It adds nothing to the Omarchy
menu.

---

# 16. Units, numbers and time

- Quantities are stored as numbers (not fractions) and displayed as friendly
  fractions for US units (`1/3 cup`) and decimals for metric (`250 g`).
- Scaled amounts are rounded sensibly per unit (no "0.333 tsp").
- Stored timestamps are UTC. Calendar dates are computed in the profile time
  zone.

---

# 17. Mobile-first usability

- Every flow works one-handed on a phone: planning, checking groceries in a
  shop, cook mode in the kitchen.
- Touch targets at least 44 px. No hover-only actions.
- The app is installable as a home-screen web app.
- Grocery check-off works on a flaky connection: a failed request is retried and
  the checkbox shows when it is not yet saved.

---

# 18. Failure isolation

- A failed image, URL fetch or AI call never corrupts or blocks a recipe.
- A bad import line produces a warning on the import, not a failed import.
- A failed migration stops startup with a clear message and leaves the database
  unchanged (each migration is one transaction).

---

# 19. Scope and milestones

Each milestone is a release. Detail lives in GitHub issues; this is the order.

| Version | Scope |
|---|---|
| v0.1.0 | Foundation, recipes, structured ingredients, foods and units, URL and JSON import, recipe export, profile, backup and restore |
| v0.2.0 | Meal plan, templates, cook log, Today |
| v0.3.0 | Pantry, grocery list generation and check-off |
| v0.4.0 | Optional AI text and photo import; a better ingredient parser and meal suggestions without AI |
| v0.5.0 | Chef, pantry from a photo, calories |
| v0.6.0 | Imports open in the recipe editor; no inbox |

---

# 20. Explicit non-goals

- Multiple users, households, or public sign-up.
- Nutrition tracking or calorie counting. A recipe shows its calories per
  serving (ADR 008); totals, goals and other nutrients stay out.
- Online grocery ordering or price tracking.
- Social features, sharing to public sites, comments.
- A frontend framework, an ORM, or an external database.
- Hard-coded AI providers or model names.

A feature on this list needs an explicit decision recorded in
`docs/decisions/` before any work starts.
