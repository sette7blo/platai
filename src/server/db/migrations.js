import { foodCoreName, guessCategory } from '../ingredients/food-names.js'

// Ordered, append-only list. Never edit a released migration: add a new one.
// Each runs once inside a transaction and is recorded in schema_migrations.
export const MIGRATIONS = [
  {
    version: 1,
    name: 'foundation',
    up(db) {
      db.exec(`
        CREATE TABLE settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE api_keys (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          prefix TEXT NOT NULL,
          key_hash TEXT NOT NULL UNIQUE,
          scope TEXT NOT NULL DEFAULT 'admin',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          last_used_at TEXT,
          CHECK (scope IN ('admin'))
        );
      `)
    }
  },
  {
    version: 2,
    name: 'foods',
    up(db) {
      db.exec(`
        CREATE TABLE foods (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE COLLATE NOCASE,
          category TEXT NOT NULL DEFAULT 'other',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE INDEX foods_category ON foods (category);
      `)
    }
  },
  {
    version: 3,
    name: 'recipes',
    up(db) {
      db.exec(`
        CREATE TABLE recipes (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          slug TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          description TEXT,
          servings REAL NOT NULL DEFAULT 4,
          yield_text TEXT,
          prep_minutes INTEGER,
          cook_minutes INTEGER,
          total_minutes INTEGER,
          steps TEXT NOT NULL DEFAULT '[]',
          category TEXT NOT NULL DEFAULT 'other',
          cuisine TEXT,
          image TEXT,
          source_url TEXT,
          source_name TEXT,
          notes TEXT,
          favourite INTEGER NOT NULL DEFAULT 0,
          rating INTEGER,
          archived_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
          CHECK (favourite IN (0, 1))
        );

        CREATE INDEX recipes_name ON recipes (name COLLATE NOCASE);
        CREATE INDEX recipes_category ON recipes (category);
        CREATE INDEX recipes_created ON recipes (created_at);

        CREATE TABLE recipe_ingredients (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          recipe_id INTEGER NOT NULL REFERENCES recipes (id) ON DELETE CASCADE,
          position INTEGER NOT NULL,
          group_name TEXT,
          quantity REAL,
          quantity_max REAL,
          unit TEXT,
          food_id INTEGER REFERENCES foods (id),
          note TEXT,
          optional INTEGER NOT NULL DEFAULT 0,
          original TEXT
        );

        CREATE INDEX recipe_ingredients_recipe ON recipe_ingredients (recipe_id, position);
        CREATE INDEX recipe_ingredients_food ON recipe_ingredients (food_id);

        CREATE TABLE recipe_tags (
          recipe_id INTEGER NOT NULL REFERENCES recipes (id) ON DELETE CASCADE,
          tag TEXT NOT NULL,
          PRIMARY KEY (recipe_id, tag)
        );

        CREATE INDEX recipe_tags_tag ON recipe_tags (tag);
      `)
    }
  },
  {
    version: 4,
    name: 'inbox',
    up(db) {
      db.exec(`
        CREATE TABLE inbox (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          source_type TEXT NOT NULL,
          source_url TEXT,
          name TEXT NOT NULL,
          draft TEXT NOT NULL,
          warnings TEXT NOT NULL DEFAULT '[]',
          image TEXT,
          status TEXT NOT NULL DEFAULT 'pending',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          discarded_at TEXT,
          CHECK (status IN ('pending', 'discarded'))
        );

        CREATE INDEX inbox_status ON inbox (status, created_at);
        CREATE INDEX inbox_source_url ON inbox (source_url);
      `)
    }
  },
  {
    version: 5,
    name: 'meal plan entries',
    up(db) {
      db.exec(`
        CREATE TABLE plan_entries (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          date TEXT NOT NULL,
          slot TEXT NOT NULL,
          position INTEGER NOT NULL,
          recipe_id INTEGER REFERENCES recipes (id) ON DELETE RESTRICT,
          servings REAL,
          note TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          CHECK (recipe_id IS NOT NULL OR note IS NOT NULL),
          CHECK (recipe_id IS NULL OR servings IS NOT NULL)
        );

        CREATE INDEX plan_entries_date ON plan_entries (date, slot, position);
        CREATE INDEX plan_entries_recipe ON plan_entries (recipe_id);
      `)
    }
  },
  {
    version: 6,
    name: 'meal plan templates',
    up(db) {
      db.exec(`
        CREATE TABLE plan_templates (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE UNIQUE INDEX plan_templates_name ON plan_templates (name COLLATE NOCASE);

        CREATE TABLE plan_template_entries (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          template_id INTEGER NOT NULL REFERENCES plan_templates (id) ON DELETE CASCADE,
          day INTEGER NOT NULL CHECK (day BETWEEN 0 AND 6),
          slot TEXT NOT NULL,
          position INTEGER NOT NULL,
          recipe_id INTEGER REFERENCES recipes (id) ON DELETE CASCADE,
          servings REAL,
          note TEXT,
          CHECK (recipe_id IS NOT NULL OR note IS NOT NULL)
        );

        CREATE INDEX plan_template_entries_template ON plan_template_entries (template_id, day, position);
        CREATE INDEX plan_template_entries_recipe ON plan_template_entries (recipe_id);
      `)
    }
  },
  {
    version: 7,
    name: 'cook log',
    up(db) {
      db.exec(`
        CREATE TABLE cook_log (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          recipe_id INTEGER NOT NULL REFERENCES recipes (id) ON DELETE RESTRICT,
          date TEXT NOT NULL,
          servings REAL NOT NULL,
          note TEXT,
          rating INTEGER CHECK (rating BETWEEN 1 AND 5),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE INDEX cook_log_recipe ON cook_log (recipe_id, date);
        CREATE INDEX cook_log_date ON cook_log (date);

        ALTER TABLE plan_entries ADD COLUMN cook_log_id INTEGER REFERENCES cook_log (id) ON DELETE SET NULL;
      `)
    }
  },
  {
    version: 8,
    name: 'ingredient food as written',
    up(db) {
      db.exec('ALTER TABLE recipe_ingredients ADD COLUMN food_text TEXT')
      // Existing lines: the catalog name as it appears in the original line,
      // with a plural ending if it had one ("red pepper flakes").
      const rows = db.prepare(`
        SELECT recipe_ingredients.id, recipe_ingredients.original, foods.name
        FROM recipe_ingredients JOIN foods ON foods.id = recipe_ingredients.food_id
        WHERE recipe_ingredients.original IS NOT NULL
      `).all()
      const update = db.prepare('UPDATE recipe_ingredients SET food_text = ? WHERE id = ?')
      for (const row of rows) {
        const name = row.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const match = new RegExp(`(?<![\\p{L}\\p{N}])${name}(?:es|s)?(?![\\p{L}\\p{N}])`, 'iu').exec(row.original)
        if (match) update.run(match[0], row.id)
      }
    }
  },
  {
    version: 9,
    name: 'foods without preparation words',
    up(db) {
      // "minced garlic" becomes "garlic": lines move to the core food and keep
      // the old name as written, so recipes read the same. Uses the current
      // descriptor list on purpose: it only changes foods that list names.
      const findByName = db.prepare('SELECT id FROM foods WHERE name = ?')
      const insert = db.prepare('INSERT INTO foods (name, category) VALUES (?, ?)')
      const relink = db.prepare('UPDATE recipe_ingredients SET food_text = COALESCE(food_text, ?), food_id = ? WHERE food_id = ?')
      const remove = db.prepare('DELETE FROM foods WHERE id = ?')
      for (const food of db.prepare('SELECT id, name, category FROM foods ORDER BY id').all()) {
        const core = foodCoreName(food.name)
        if (core.toLowerCase() === food.name.toLowerCase()) continue
        const target = findByName.get(core)?.id ?? insert.run(core, food.category === 'other' ? guessCategory(core) : food.category).lastInsertRowid
        relink.run(food.name, target, food.id)
        remove.run(food.id)
      }
    }
  },
  {
    version: 10,
    name: 'pantry items',
    up(db) {
      // One item per food. A quantity without a unit is a count ("6 eggs");
      // no quantity means "have some".
      db.exec(`
        CREATE TABLE pantry_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          food_id INTEGER NOT NULL UNIQUE REFERENCES foods (id) ON DELETE RESTRICT,
          quantity REAL,
          unit TEXT,
          note TEXT,
          staple INTEGER NOT NULL DEFAULT 0 CHECK (staple IN (0, 1)),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          CHECK (quantity IS NOT NULL OR unit IS NULL)
        )
      `)
    }
  },
  {
    version: 11,
    name: 'grocery list',
    up(db) {
      // One current list. merge_key is the food and how its amounts combine
      // (dimension, count unit or "some"); generated lines never share one.
      // grocery_list holds the single row with the range last generated.
      db.exec(`
        CREATE TABLE grocery_lines (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          food_id INTEGER REFERENCES foods (id) ON DELETE RESTRICT,
          quantity REAL,
          unit TEXT,
          text TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'other',
          checked INTEGER NOT NULL DEFAULT 0 CHECK (checked IN (0, 1)),
          manual INTEGER NOT NULL DEFAULT 0 CHECK (manual IN (0, 1)),
          merge_key TEXT,
          sources TEXT NOT NULL DEFAULT '[]',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          CHECK (quantity IS NOT NULL OR unit IS NULL)
        );

        CREATE UNIQUE INDEX grocery_lines_generated_key ON grocery_lines (merge_key) WHERE manual = 0;

        CREATE TABLE grocery_list (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          range_from TEXT NOT NULL,
          range_to TEXT NOT NULL,
          generated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `)
    }
  },
  {
    version: 12,
    name: 'recipe calories',
    up(db) {
      // Calories per serving (ADR 008); estimated when the AI worked it out.
      db.exec(`
        ALTER TABLE recipes ADD COLUMN calories INTEGER CHECK (calories IS NULL OR calories BETWEEN 1 AND 5000);
        ALTER TABLE recipes ADD COLUMN calories_estimated INTEGER NOT NULL DEFAULT 0 CHECK (calories_estimated IN (0, 1));
      `)
    }
  },
  {
    version: 13,
    name: 'no inbox',
    up(db) {
      // Imports open in the recipe editor instead; images left without a
      // recipe go with the next media sweep.
      db.exec('DROP TABLE inbox')
    }
  },
  {
    version: 14,
    name: 'no cook deductions',
    up(db) {
      // Cooking no longer takes amounts from the pantry; its setting goes.
      db.prepare('DELETE FROM settings WHERE key = ?').run('profile.removeUsedFromPantry')
    }
  },
  {
    version: 15,
    name: 'grocery lines from the pantry',
    up(db) {
      // A generated line the pantry covers stays on the list, to be checked
      // before shopping: pantry_item_id is the item assumed to cover it (no
      // foreign key: the item may go first). pantry_quantity is what the
      // pantry has of a partly covered line, in the line's unit.
      db.exec(`
        ALTER TABLE grocery_lines ADD COLUMN pantry_item_id INTEGER;
        ALTER TABLE grocery_lines ADD COLUMN pantry_quantity REAL;
      `)
    }
  }
]

function ensureMigrationTable(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `)
}

function appliedVersions(db) {
  const rows = db.prepare('SELECT version FROM schema_migrations').all()
  return new Set(rows.map((row) => Number(row.version)))
}

function applyMigration(db, migration) {
  console.log(`Applying database migration ${migration.version}: ${migration.name}`)
  db.exec('BEGIN IMMEDIATE')
  try {
    migration.up(db)
    db.prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)')
      .run(migration.version, migration.name)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function runMigrations(db, migrations = MIGRATIONS) {
  ensureMigrationTable(db)
  const applied = appliedVersions(db)
  const known = new Set(migrations.map((migration) => migration.version))

  // A database written by a newer Platai must not be opened by an older one.
  for (const version of applied) {
    if (!known.has(version)) {
      throw new Error(`Database has migration ${version}, which this version of Platai does not know. Upgrade Platai.`)
    }
  }

  for (const migration of migrations) {
    if (!applied.has(migration.version)) applyMigration(db, migration)
  }
}
