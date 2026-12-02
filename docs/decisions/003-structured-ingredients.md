# ADR 003: Structured ingredients and a food catalog

## Status

Accepted

## Context

Grocery lists, pantry subtraction and scaling all fail on free-text ingredient
lines: "2 cups flour" and "250 g flour" cannot be summed, and "flour" in the
pantry cannot be matched to "1 cup all-purpose flour, sifted". Mealie solves
this with parsed ingredients and a food catalog; Feedme did not.

## Decision

- Each ingredient line stores quantity, optional quantity range, unit, food,
  note, an optional flag and the original text.
- Foods are a catalog (name, shopping category) shared by recipes, pantry and
  groceries; they can be renamed and merged.
- Units have a dimension (mass, volume, count, none). Conversion happens only
  within a dimension.
- A deterministic parser converts text lines on import. AI may suggest fixes for
  lines the parser cannot resolve, and the user reviews them.

## Consequences

- The ingredient editor shows parsed fields and the original text.
- The parser is a pure, well-tested module (`src/server/ingredients/parse.js`).
- Imports keep the original line so nothing is lost when parsing is imperfect.
