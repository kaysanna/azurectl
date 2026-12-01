# Import optimizer loadouts

Connect to Azurepro, choose your account, then click **Import loadout** in the
sidebar. Choose the optimizer's `azur-loadout/1` JSON export. Expand **Equipment
and Natures** to inspect the details, then click **Apply loadout** after server
validation succeeds. Import support must also be installed in Azurepro.

The import updates character level, ascension and duplicate rank; all five gear
slots; Anima level/ascension/fusion; Kibo level, bond, Innate, fruit Natures and
character binding. Kibo Potential defaults to S in all six stats and Star Soul to
the highest authored node allowed at the imported level. Overall Kibo grades are
preserved; newly created copies start at the normal base grade. Party order stays
unchanged. Unspecified skills stay within the imported progression limits.

Preview never saves. Apply is one server transaction: invalid entries reject the
whole file. Matching assigned or unused copies are reused; other characters'
equipment and Kibos are kept. No per-edit backup is created, and the app never
writes `active.bin` directly. If an operation's result is unknown, inspect the
current loadout before trying again.

The browser development preview uses mock data and never edits a game save.

## Name reference

Catalog names were compared by configuration ID on 2026-12-01 against the public
[Azur Analytics wiki](https://azur.analytics.moe/wiki/hero/): 23 hero entries,
215 Kibos, 77 Anima and 147 equipment entries (including weapons). Their public
indexes are `data/hero/index.json`, `data/kibo/index.json`,
`data/soulessence/index.json` and `data/equipment/index.json`.

All overlapping names matched except the protagonist labels, now **Starborn (F)**
and **Starborn (M)**. App-only IDs keep their existing names. This is a display-name
alignment, without changing IDs, gameplay tables or the maintained English patch.

Nature and Innate names remain sourced from the maintained English patch, as
requested. The site uses different tier wording in places; its Nature names and
effects are not substituted into the app.
