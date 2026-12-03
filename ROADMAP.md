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
templates, cook log, cook mode, Plan and Today pages) and `v0.2.1` (cook mode
as a keep-screen-on switch, amounts as written), as GitHub Releases only: no
Docker Hub image is pushed until the repository has the Docker Hub secrets.

**On `main`, unreleased:** food names shown as each recipe wrote them.

**Next:** `v0.3.0` (pantry and groceries), all `ready`, in this order: #19
pantry API, #20 grocery list API, #22 Pantry and Groceries pages, #21 merge
foods (it moves pantry and grocery rows, so it comes last). Removing pantry
amounts when cooking and the "can make now" filter need a dependency decision
and are not in `v0.3.0`.

## Sequence

| Milestone | Scope | Status |
|---|---|---|
| `v0.1.0` | Profile, ingredients (units, parser, foods), recipes and images, inbox with URL and JSON import, export, backup and restore, web app pages for all of it | released |
| `v0.2.0` | Meal plan, templates, cook log, Today | released |
| `v0.2.1` | Cook mode as a switch, amounts as written, iPhone screen wake fixes | released |
| `v0.3.0` | Pantry, grocery generation and check-off | next |
| `v0.4.0` | Optional AI: text and photo import, ingredient suggestions, plan suggestions | planned |
| `v0.5.0` | Feedme importer; Platai replaces Feedme | planned |
| `v0.6.0` | Agent skills, then the `platai-omarchy` plugin (separate repo) | planned |

## Standing constraints

- Every web app action is a REST endpoint; the plugin and agents use only those.
- Every feature works with AI disabled.
- SQLite is the source of truth; schema.org JSON is the exchange format.
- Feedme keeps running until the `v0.5.0` importer has moved its data.
