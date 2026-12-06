# ADR 007: The chef may read the kitchen

## Status

Accepted

## Context

Chef is a chat about cooking with the AI (instruction.md 14.1). To answer
"what can I make tonight?" it needs to know the pantry, the recipe library
and the week's plan. Until now only the pasted text or the photo of an import
was ever sent to the AI (instruction.md 14).

Options considered:

- Send nothing from the kitchen. The chef would be a general cooking chat and
  could not suggest the user's own recipes or use the pantry.
- Let the AI call tools to fetch what it needs. More calls, more code, and
  harder to say what left the server.
- Send a short plain-text summary with each question, under a switch the user
  can turn off.

## Decision

A new server feature, `chef`, may depend on `ai`, `recipes`, `pantry` and
`meal-plan`, read only. When "Use my kitchen" is on (the default), each
question carries a summary: pantry foods and amounts, recipe names with
category, time and favourite, and the current week's plan; on a recipe page,
also that recipe's ingredients and steps. Notes, images, API keys and the
cook log are never sent. With the switch off, only the conversation is sent.

The chef writes nothing. A recipe it proposes is saved by the user through
the existing JSON import, so it lands in the inbox for review. (Since v0.6.0
there is no inbox: Save recipe adds it to the library directly, still only
when the user asks.)

The conversation is kept in the browser, not in the database.

Later addition: "What can I cook now?" always sends the summary, since that is
the question; it is unavailable while the switch is off. A picture request
sends only the recipe's name, description and ingredients.

## Consequences

- The chef can suggest what the pantry can make and the user's own recipes.
- The kitchen summary leaves the server on every question while the switch is
  on; the switch and the Settings text say so.
- The summary grows with the library; it is capped at 200 recipes.
