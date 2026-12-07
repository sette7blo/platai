# Platai Roadmap

Direction and sequence only. **Detail lives in GitHub Issues**:
[open issues](https://github.com/sette7blo/platai/issues).

- This file answers *what order, and where are we?*
- An issue answers *what exactly, in which files, and how do we know it works?*

Neither duplicates the other. If a line here needs a paragraph, it needs an issue.

Product spec: [`docs/instruction.md`](docs/instruction.md). Where code lives:
[`docs/modules.md`](docs/modules.md). Read [`AGENTS.md`](AGENTS.md) first.

## Working agreement

Work is tracked as issues using the **Agent task** template:

| Label | Meaning |
|---|---|
| `needs-spec` | Captured, not yet actionable. Needs a brief before anyone codes. |
| `ready` | Spec'd well enough to start with no other context. |
| `priority: high` / `medium` / `low` | Ordering within `ready`. |
| `idea` | Not committed to. May never be built. |

Start a session with `gh issue list --repo sette7blo/platai --label ready`. One
issue, one PR, squash-merged with `Closes #N`. Milestones are releases, so
`[Unreleased]` in `CHANGELOG.md` is whatever is closed in the open milestone.

## Where we are

**Released:** `v0.1.0` (recipes, imports, backup), `v0.2.0` (meal plan,
templates, cook log, cook mode, Plan and Today pages), `v0.2.1` (cook mode
as a keep-screen-on switch, amounts as written) `v0.3.0` (pantry, grocery
list, merging foods, food names as written), `v0.3.1` (grocery checks
that stay, clearing an old list), `v0.3.2` (cooking takes from the
pantry, can make now), `v0.4.0` (optional AI text and photo import, a
better ingredient reader, meal suggestions, Add a recipe on the +),
`v0.5.0` (Chef, meal planning with Chef, pantry from a photo, calories,
cook times from the steps, a tidier Plan, Today and recipe editor),
`v0.6.0` (no inbox: imports open in the recipe editor) and `v0.7.0`
(reasoning effort and timeout settings for Chef), as GitHub Releases only: no
Docker Hub image is pushed until the repository has the Docker Hub secrets.

**Next:** nothing scheduled. Agent skills were dropped (#26: Chef covers
them); the `platai-omarchy` plugin (#27) is on standby.
The Feedme recipes worth keeping were moved by hand, so there is no Feedme
importer.

## Sequence

| Milestone | Scope | Status |
|---|---|---|
| `v0.1.0` | Profile, ingredients (units, parser, foods), recipes and images, inbox with URL and JSON import, export, backup and restore, web app pages for all of it | released |
| `v0.2.0` | Meal plan, templates, cook log, Today | released |
| `v0.2.1` | Cook mode as a switch, amounts as written, iPhone screen wake fixes | released |
| `v0.3.0` | Pantry, grocery generation and check-off, merging foods | released |
| `v0.3.1` | Grocery checks that stay, stale lines flagged, Clear list | released |
| `v0.3.2` | Cooking takes from the pantry, can make now filter | released |
| `v0.4.0` | Optional AI text and photo import; a better ingredient reader and meal suggestions without AI | released |
| `v0.5.0` | Pantry clean-up, Chef, pantry from a photo, calories, polish | released |
| `v0.6.0` | No inbox: imports open in the recipe editor | released |
| `v0.7.0` | `AI_REASONING_EFFORT` and `AI_TIMEOUT_SECONDS` for Chef | released |

## Standing constraints

- Every web app action is a REST endpoint; other apps use only those.
- Every feature works with AI disabled.
- SQLite is the source of truth; schema.org JSON is the exchange format.
