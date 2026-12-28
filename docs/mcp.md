# Working with Pile Plan Studio from another program

## Desktop, CLI and assistants

In **Settings → General**, allow the assistant and choose its read and write
folders. Select what happens when the window is closed. If the launcher manages
the settings, make changes there. Copy the connection instructions into the
assistant, or run `pile-cli connect` from its environment. The MCP client starts
`pile-cli mcp` over standard input and output.

* `pile_command_search` lists commands. Give it `{"search":"pile assignments"}`
  for matching commands and parameter schemas.
* `pile_command_run` accepts `{"commands":[{"command":"project.overview"}]}`.
  A batch stops on the first failure. Earlier successful commands stay applied.

`pile-cli send`, MCP and the authenticated loopback API (`pile-cli serve`) work
on the same document. The API prints its address and key on startup. Keep
that key private. To isolate an integration, use `mcp --headless` or
`serve --headless` with `--in`, `--read-root` and `--write-root`.

```sh
pile-cli commands --search grouping
pile-cli send document.inspect
pile-cli send drawing.update '{"showGrid":true}'
pile-cli send edit.undo
pile-cli run --in site.ifcx --cmd 'project.update={"name":"Quay","pile_head_level_m":-0.8,"currency_code":"EUR"}' --out quay.ifcx
```

`run` works on a separate document. Use `file.open`, `file.save` and
`file.saveAs` with the shared document. Pass a path in an allowed folder.
`file.open` also accepts projects of other applications. `document.inspect` then
has `open_report`: what was found, what was skipped and why, and the foundation
advices in the file. With `advice_choice_required`, give the paths of the right
ones to `advice.choose`; those in each other's `overlaps` cannot be combined.
`file.open` refuses an IFCX section package. `project.openPackage` opens it as a
new project without a file, so save it with `file.saveAs` under another name.
IFCPP and `.ifcgeo` imports are read-only. In the app, Save asks for an IFCX copy. In scripts, use `file.saveAs` or `--out` with an IFCX path.
The export commands write CSV, XLSX, PDF, DXF, DWG and IFCX drawings.
File operations return when complete. Inspect the result before continuing.

## SuperCloud assistant

The SuperCloud build exposes the shared project session through
`window.__OPDS_APP__`. Its tool names start with `pileplan_`, and
`mcp-tools.json` contains the same definitions as the running bridge. Write tools
carry `bevestigen: true` so the host can ask for confirmation. Start with
`pileplan_project_overview`. Use the returned project instance and
revision for writes. To permit changes, enable **Allow editing through MCP**
in the app settings for the current session. Docs read-only projects
remain read-only for the assistant.

Open, Save, Save As and exports are user actions in the workplek. Calls to
their desktop-only MCP tools return `niet_in_browser`.

## Edits

For edits based on earlier reads, pass `expected_project_instance_id` and
`expected_project_revision` where listed. Get both from `project.overview`.
Omitted guards use the current document at execution time. The embedded
SuperCloud tools always require both fields for project edits.

The plan operations,
lock operation and assignment operations also require `plan_id`. Assignment
and lock calls require `load_point_id`; `pile.assign` requires
`pile_size_mm` and `pile_tip_level_mm`. Assignments apply to the current active
plan and the full effective load-point group. The Rust core enforces group
and lock rules. Unknown configurations, stale project revisions, and writes to
an inactive plan are rejected.

| New tool | Additional input | Effect |
| --- | --- | --- |
| `plan.activate` | `plan_id` | Switch to an existing plan. This changes the active plan saved with the document. |
| `plan.delete` | `plan_id` | Delete a plan, provided at least one other plan remains. |
| `pile.lock` | `plan_id`, `load_point_id`, `locked` (`true` or `false`) | Lock or unlock one load point in the active plan. |
| `cpt.select` | `load_point_id`, `cpt_ids` (unique CPT IDs) | Replace that load point's manual CPT selection. `[]` explicitly selects no CPTs. |
| `cpt.automatic` | `load_point_id` | Remove its manual override and use the project's automatic CPT selection. |
| `group.join` | `load_point_ids` (at least two unique IDs) | Ask the Rust core to join the selected effective groups. |
| `group.separate` | `load_point_id` | Remove a manual group containing the point, or record a separation of an automatic group. |

## Bulk edits

Four bulk tools apply up to 500 explicitly named load points in one project
change and one Undo step. Different rows may have different values. The entire
request is rejected if one row is invalid or blocked; no earlier rows are
applied. A request with no content change creates no Undo entry. There is no separate preview step.

Every example below uses project markers obtained from a recent read. Replace
`"current-instance"` and `7` with the current values before calling a tool.
Each successful write returns the new project revision for the next call.

```json
{
  "plan_id": "active-plan-id",
  "changes": [
    { "load_point_id": 101, "configuration": { "pile_size_mm": 300, "pile_tip_level_mm": -12000 } },
    { "load_point_id": 102, "configuration": null }
  ],
  "expected_project_instance_id": "current-instance",
  "expected_project_revision": 7
}
```

Pass that input to `pile.assignBatch`. `null` clears an assignment.
The active plan is required. Each named configuration must be a known pile
option for its load point. Because an effective group shares an assignment,
two members of one group cannot request different configurations in the same
batch. Rust checks the whole batch for group conflicts and locks.

```json
{
  "plan_id": "active-plan-id",
  "changes": [
    { "load_point_id": 101, "locked": true },
    { "load_point_id": 102, "locked": false }
  ],
  "expected_project_instance_id": "current-instance",
  "expected_project_revision": 7
}
```

Pass that input to `pile.lockBatch`. Locks apply separately
to each named load point in the active plan.

```json
{
  "changes": [
    { "load_point_id": 101, "cpt_ids": [11, 12] },
    { "load_point_id": 102, "cpt_ids": [] },
    { "load_point_id": 103, "cpt_ids": null }
  ],
  "expected_project_instance_id": "current-instance",
  "expected_project_revision": 7
}
```

Pass that input to `cpt.selectBatch`. `[]` explicitly selects
no CPTs; `null` removes the manual override and restores automatic selection.
The selection is shared by all plans. Changed locations request analysis
together, so the write response does not yet contain recalculated options.

```json
{
  "load_point_ids": [101, 205],
  "expected_project_instance_id": "current-instance",
  "expected_project_revision": 7
}
```

Pass that input to `group.separateBatch`. Each ID identifies its
original effective group. Naming several members of that same group separates
it once. A singleton or blocked group rejects the entire request. Existing
pile assignments are not silently changed.

Except for plan activation, successful content changes participate in
undo/redo and dirty-state tracking. A request that changes nothing returns
`changed: false` without adding an undo step. Lock edits affect one load
point; assignment edits still affect its entire effective group. A manual CPT
change requests fresh analysis. Its response does not mean that new pile
options have already been calculated. After grouping or separating, read
`group.list` and `project.assess` again when grouping is
current. Existing assignments are not silently reconciled if a new group
reveals a conflict. The Rust core can reject grouping, for example when the
selected points are disconnected in its topology; its reason is returned as
an MCP error and no project change is applied.

## Project settings edits

The desktop bridge also accepts settings changes. They use the same current
`expected_project_instance_id` and `expected_project_revision` fields as the
other write tools. Rust checks each
complete request before one project change is committed. A blocked row rejects
the whole batch; an unchanged request creates no Undo entry. There is no
separate preview.

| Tool | Purpose |
| --- | --- |
| `cpt.settings` | Patch projectwide automatic CPT rules. |
| `cpt.settingsBatch` | Patch distinct automatic CPT rules for up to 500 explicit load points. |
| `group.settings` | Set automatic grouping and/or maximum group distance. |
| `group.reset` | Clear all manual joins and explicit automatic-group separations. |
| `cost.add` | Add one project cost row for a pile size. |
| `cost.update` | Change the shape and/or unit cost of one row. |
| `cost.remove` | Remove one unused row. |
| `cost.edit` | Apply up to 500 mixed add, update, and remove actions in one Undo step. |

For CPT rules, a `settings` patch may contain `algorithm` (`quadrants` or
`maximum-angle`), `max_distance_m`, `monopoly_distance_m`, and
`max_angle_degrees`. Distances must be nonnegative; the maximum angle must be
between 1 and 360 degrees. A projectwide patch also updates the named fields
in existing per-location overrides, leaving their other fields intact. The
bulk tool takes `changes: [{ "load_point_id": 101, "settings": {
"max_distance_m": 18 }, "overwrite_manual_selections": true }]`. Each row may
carry different settings. Manual CPT choices remain by default; set
`overwrite_manual_selections: true` at the project level or for an individual
bulk row to remove those choices and use automatic selection. The resulting
analysis runs after the project change. `loadPoint.get` reports both its
override and effective CPT settings.

`group.settings` accepts `automatic` and/or
`max_edge_distance_m`. Changing the resulting groups does not change pile
assignments or locks. Read `group.list` and
`project.assess` again after the group assessment settles.
`group.reset` removes both kinds of manual override together.

Cost rows have a positive integer `pile_size_mm`, `shape` (`round` or
`square`), and nonnegative `cost_per_m3`. A single add uses `item`; a single
update or remove uses `pile_size_mm`, with an update supplying `shape` and/or
`cost_per_m3`. A mixed batch uses tagged actions, for example:

```json
{
  "actions": [
    { "action": "update", "pile_size_mm": 290, "cost_per_m3": 245 },
    { "action": "add", "item": { "pile_size_mm": 350, "shape": "round", "cost_per_m3": 200 } },
    { "action": "remove", "pile_size_mm": 999 }
  ],
  "expected_project_instance_id": "current-instance",
  "expected_project_revision": 7
}
```

The batch cannot repeat a pile size. A size used by foundation-advice source
rows cannot be removed. Existing sizes cannot be renamed through update; add
the new size and remove the old one when unused. Personal default prices and
the project's currency are outside the cost-catalog tools. Read `project.settings`
and `plan.costs` after a change to see the current catalog and Rust
cost estimates.

## More project edits

These operations use the same project instance ID, revision, Rust validation, and one Undo step as the other MCP writes. Read
`project.settings` and `plan.get` before editing. The former now
returns `project_properties`, the complete `legend.settings`, and optimization
settings. The latter returns the plan's active sizes and tip levels.

| Tool | Input | Effect |
| --- | --- | --- |
| `optimization.settings` | `settings` patch | Changes project-owned solver rules, including candidate source, limits, utilization, coherence budget, and transition weights. Omitted fields retain their values. |
| `plan.configurations` | `plan_id`, complete `pile_sizes_mm` and `pile_tip_levels_mm` arrays | Replaces one plan's active configurations. Values must occur in foundation advice. Existing pile assignments are retained. |
| `legend.update` | complete `legend` object; optional `show_tip_level_regions` | Replaces encoding mode, both color schemes, symbols, colors, and automatic-style flags. Can also toggle tip-level regions. The Rust core rejects invalid styles and missing values used by advice. |
| `project.update` | `name`, `pile_head_level_m`, `currency_code` | Changes the same three properties as the app's project-properties dialog. Costs are recalculated from the new pile-head level. |

`optimization.settings` changes the saved project defaults, not a
running solve or the personal time-limit preference. A `transition_weights`
patch may contain `tip_only_milli` and `size_only_milli`. Set a maximum to
`null` to remove that limit. `budget_basis_points` remains the percentage above
the cost-only reference solution. Custom candidate configurations use exact
`pile_size_mm` and `pile_tip_level_mm` keys. The complete legend object uses
IFCPP field names such as `encoding_mode`, `pile_sizes`, `symbol.base_shape`,
`color`, and `color_automatic`; copy the current shape from
`project.settings` before changing individual values.
For one MCP optimization run, `optimization.start` also accepts
`limit_scope` (`target` or `whole-plan`) and `include_boundary_transitions`.
Omitting them uses the corresponding controls currently shown in the app.

## Targeted source corrections

Use one of these tools for small, explicit source corrections without staging
whole files. Each call accepts 1 to 500 `actions` and applies them atomically
as one Undo step. An invalid action rejects the entire call. `add` and
`update` carry a complete `item`; `remove` carries the row key. Updates keep
the existing ID or advice key; to change a key, remove the old row and add the
new one in the same batch.

| Tool | Row fields | Remove key |
| --- | --- | --- |
| `loadPoint.edit` | `id`, `name`, `x_mm`, `y_mm`, `design_load_kn` | `id` |
| `cpt.edit` | `id`, `name`, `x_mm`, `y_mm` | `id` |
| `advice.edit` | `cpt_id`, `pile_size_mm`, `pile_tip_level_m`, `frd_kn` | `cpt_id`, `pile_size_mm`, `pile_tip_level_mm` |

Coordinates and sizes are in millimetres, load and resistance in kN, and
advice tip levels in metres. The removal key uses exact integer millimetres.
Read the current source rows with `loadPoint.list`, `cpt.list`,
and `cpt.advice` before forming an update. The Rust core checks IDs,
positions, tip precision, CPT references, and all resulting project state.
Removing a load point removes its plan assignments, locks, CPT settings, and
group references. Removing a CPT removes its advice rows and manual CPT
references; a manual choice that loses all CPTs returns to automatic selection.
Changed advice reconciles each plan's active sizes and tip levels:
newly introduced values become active, while values no longer in advice are
removed. Source changes invalidate saved optimization results and request
fresh technical analysis. The response reports the new source counts; read
technical assessments again once analysis is ready. New pile sizes may need
an explicit cost-catalog row before optimization can estimate their cost.

For example, an AI client can read `project.overview` and `plan.list`,
then duplicate a plan using the returned project markers. To assign a pile,
it can first read `pile.options` for the load point and pass the
configuration's exact millimetre values to `pile.assign`.
To choose a particular CPT for one load point, first read `cpt.list`
and `loadPoint.get`, then call `cpt.select` with its
`load_point_id` and the desired `cpt_ids`. Use the new revision from the write
response for the next edit, and reread the load point after analysis completes.

The tools read committed in-memory project changes, including changes that
have not yet been saved to IFCX. They do not use temporary pile-plan previews
or unfinished editing drafts. The current optimization status is explicitly
marked transient; a saved plan result is reported separately. Costs are
recalculated through the Rust core from the current project inputs. When
analysis or grouping is pending or has failed, the tool reports that state
instead of presenting an empty or retained result as current.

Lists use bounded pages. Every successful result includes a project-instance
ID and observed project revision. Clients can compare these markers across
reads and retry if the project changed. File paths and the access token are
never included in tool results.

## Optimization from MCP

With a window open, the following commands control the optimization panel.
Without a window, start waits for the final outcome. Stop and cancel require
the window, so set a time limit for unattended work.

| Tool | Purpose |
| --- | --- |
| `optimization.start` | Start the solver on the active plan. |
| `optimization.status` | Read progress and the terminal outcome. |
| `optimization.stop` | Stop a named run and keep its best valid solution, if one exists. |
| `optimization.cancel` | Stop a named run and discard its outcome. |

Read `project.overview` for the current project marker and `plan.list`
for the active `plan_id`. A start call requires that active plan.

```json
{
  "plan_id": "active-plan-id",
  "target_load_point_ids": [101, 102],
  "time_limit_seconds": 1800,
  "create_new_plan": true,
  "new_plan_name": "Optimization A",
  "expected_project_instance_id": "current-instance",
  "expected_project_revision": 7
}
```

Omit `target_load_point_ids` to optimize all load points; the app's current
selection is never used implicitly. Omit `time_limit_seconds` to use the
personal app preference (ten minutes by default), pass an integer from 1 to
7200 to override it for one run, or pass `null` for no time limit. The app's
optimization panel offers the same limit as a stored personal preference in
whole minutes, plus an explicit **No time limit** choice. This preference is
not IFCX project content. `local_only: true` selects the app's quick local
improvement mode. `create_new_plan` defaults to true; pass false to update the
active plan instead. The destination name is allowed only for a new plan.

Optimization has two stages. Rust first calculates a **cost reference** by
minimizing cost under the technical and configuration constraints, without
optimizing coherence between neighboring load points. When coherence
optimization is enabled, `optimization.settings.budget_basis_points` from
`project.settings` allows extra cost above that reference: `500`
means 5%, so the budget is `reference.cost × 1.05`. The percentage is **not**
relative to the current pile plan's cost. Read `solution.reference.cost` and
`solution.budget` in the optimization result to see the actual values. With a
finite time limit, the reference may be feasible without being proven
minimum-cost; inspect `solution.reference.proof` separately from the returned
plan's `proof`.

Starting optimization again starts a new search with the same rules. The
current plan's assignments can be used as a starting solution if they are
valid within the calculated budget, but they do not raise the budget. A second
run may improve an earlier time-limited result; it does not guarantee a better
plan. When the returned plan is proven optimal for the same inputs and limits,
another run cannot improve that objective under those same conditions.

Start returns `run_id` without waiting for the solver. Poll
`optimization.status` using that ID in the response to identify the
run, and continue until a terminal status appears. A solved status includes
`committed`; when it becomes true, `committed_destination_plan_id` identifies
the plan to read with `plan.result`. The result and its summary
are one undoable project change. A blocked, infeasible, cancelled, failed, or
no-solution run leaves the plan unchanged. A finite limit may return a valid
plan without proof of optimality; inspect the returned plan's proof and
termination fields. A run with no limit continues until it completes or is
stopped or cancelled.

Stop and Cancel require the exact `run_id`, but not a project revision because
they control a transient run. An old ID cannot affect a newer run. Both
return promptly; the `stopping` status remains until the solver acknowledges
the request. Project changes during a run invalidate its result and prevent a
stale plan from being saved.

## Source files and new projects through MCP

The command module accepts converted source data as **standard-table CSV
text**. Call `source.requirements` before conversion: its versioned
response comes from the Rust import module and describes column order, units,
examples, and constraints. The app cannot read a file merely because it was
attached to the AI chat. The AI client must read that file, convert it to the
specified CSV, and send the text to the MCP tools. The existing import screen
continues to accept CSV, XLSX, and RFEM exports directly.

Use the same textual CPT source ID in both source tables. `cpt.list`
returns the local project number as `id` and the imported source ID as
`source_id` where available. Tools that operate on project CPTs take the local
number from the current revision.

Start the import in the current session. A new project gets its own document when you apply the import.

1. Read `project.overview` and pass its instance ID and revision to
   `source.begin`. Use `mode: "refresh"` to update one or more of
   the three source roles in the open project; omit the three new-project
   metadata fields or pass `null`. Use `mode: "new_project"` with
   `project_name`, `pile_head_level_m`, and `currency_code` to create a project.
2. Send each role with `source.append`: `transaction_id`, `role`,
   `.csv` display basename, `chunk_index` starting at zero, CSV `text`, and
   `final: true` on its last chunk. Chunks must arrive in order and be at most
   128 KiB; each source is limited to 8 MiB and the transaction to 16 MiB.
   A role may be restaged from chunk zero after validation fails.
3. Call `source.validate`, then poll
   `source.status` with the transaction ID until `ready` or
   `failed`. The status includes Rust diagnostics, source counts, warnings,
   and for refresh, before/after, remapped, and lost counts for assignments,
   locks, and manual CPT selections. Validation does not change the project.
4. Pass the transaction ID and returned `validation_id` to `source.apply` for
   a refresh (one Undo step) or `source.create` for a new project. The latter
   uses the saved personal price catalogue for automatic pile selection, also
   without a window. The project is unsaved and has no path. Choose its file
   with `file.saveAs`. In a session without tabs, save outstanding work first
   or explicitly pass `discard: true` to discard it. Use `source.discard` to
   abandon the transaction.

All three roles (`load-points`, `cpts`, `bearing-capacities`) are required for
a new project. Refresh needs at least one completed role. Transactions are
temporary, local to the current session, and expire after 30
minutes. No arbitrary filesystem path or URL is accepted by these tools.
Changes to the project while validation is running invalidate the staged
result. A converted CSV may still contain invalid engineering data; only a
`ready` status means Rust accepted the complete import.

Bearing-capacity CSV validation rejects different resistance values for the
same CPT, pile size, and millimetre tip level before discarding unknown CPTs.
Identical values are deduplicated. Failed validation exposes the conflicting
values and source locations and cannot be applied. The CSV requirements remain
version 1. MCP retains one converted CSV per role; refreshing its advice role
replaces the advice collection. The interface additionally supports separate
Excel advice files, worksheet selection, and per-advice append/replace actions.

## Existing pile plans, files, and comparison

Use `planImport.requirements` for the Rust-defined standard-table
CSV header, units, and example. The AI client reads an attached file itself and
sends converted UTF-8 CSV text; an attachment does not automatically become a
file inside Pile Plan Studio. Pile sizes accept numeric values such as `290` or
equal square dimensions such as `290x290` (also `X` and `×`). Unequal dimensions
are rejected, and this notation does not change project pile-shape settings.
The interface additionally offers configurable file columns and the shared
location-review editor, including ID-only and coordinate-only files. The MCP
transaction below retains its standard CSV workflow and explicit partial-import
approval; it does not open the visual review workspace.
To add an existing plan:

1. Read `project.overview` and begin with `planImport.begin`,
   providing the project instance ID and revision, a `.csv` display filename,
   the coordinate tolerance, and whether to import pile assignments, manual
   CPT choices, or both. The optional plan name defaults to the filename.
2. Send ordered text chunks through `planImport.append`, starting
   with index zero and marking the last chunk `final: true`. Each chunk may be
   at most 128 KiB and the full CSV at most 8 MiB.
3. Call `planImport.validate` and poll
   `planImport.status` until it is `ready` or `failed`. Inspect
   matched, skipped, and conflicting rows and the paged diagnostics. Validation
   leaves the project unchanged. Restage from chunk zero to correct a CSV.
4. Apply the returned validation ID with `planImport.apply`. If
   there were skipped or conflicting rows, explicitly set
   `allow_partial_import: true`. The result is a new active plan and one Undo
   step. Manual CPT choices are project-wide, so importing them also changes
   the choices seen by other plans. `planImport.discard` abandons the
   temporary import.

The importer checks the CSV against the open project's load points, CPTs, and
available configurations. Before applying assignments, the existing Rust group
and lock rules check the batch. An import that would require unlisted group
assignments is rejected rather than silently expanding the CSV. Project
changes invalidate a staged import. Transactions expire after 30 minutes and
are cleared on document replacement.

Use `plan.compare` with two distinct plan IDs to get assignment, lock,
cost, and optimizer-result differences. The changed load points are paged.
Costs are calculated from the project cost catalog; if either plan has
assignments without a price, the response gives known subtotals and omits a
total cost difference. Comparison does not change either plan.

### Pile-cap counts in optimization

`optimization.settings` supports `allow_pile_count_changes` (boolean,
default false). Optimization includes existing cap proposals at fixed counts
when this is off. When on, unlocked effective groups and singletons may use
checked `allowed_pile_counts` (unique integers 1–20) up to `max_piles_per_cap`
(integer 1–20, default 6). Missing allowed counts default to all 1–20; at least
one selected count must fall within the maximum. Existing source/proposal counts
above the maximum remain preservation options, including original groups above 20.
Locked caps retain their count even when excluded from new choices. The run uses the same captured
project validation, CPT union and equal-force model as the interface. Results
carry per-plan proposal definitions; original source locations and assignments
are retained for changed counts. Dedicated manual proposal editing is not yet
exposed through MCP.

`transition_weights.pile_count_milli` controls neighboring cap-count differences
in the same optimization settings edit. Values are nonnegative integers in
thousandths (1000 means weight 1; zero disables the term). Every mismatching
neighbor pair contributes once, independently of the difference magnitude and
the tip/size terms. Solved result metadata exposes `transitions.pile_count`.


Compression/tension source edits use the same Rust model as the interface.
Load-point reads include the three-state `tension` value; advice rows include
`direction` (compression by default). Bulk advice removal accepts optional
`direction`, defaulting to compression. `include_tension` is a project optimizer
setting, independent of the application view. For staged standard CSV imports,
the first chunk may set `import_tension`, `tension_column` (one-based, >=5),
`resistance_direction`, and `clear_tension`. The optional `table` object supports
`has_headers`, `header_row`, `first_data_row`, `delimiter` and `columns` mappings
with one-based `column`, `field`, optional `unit` (`m`/`mm`) and `pile_size_mm`.
Mapped column order is free; completely empty mapped columns are invalid.
For a CPT source, `table.cpt_transform` can specify the source coordinates of drawing
(0, 0) as `origin_x_mm` and `origin_y_mm`, and the counterclockwise direction
of the drawing X-axis from the source X-axis as `rotation_microdegrees` (default zero).
The transformation follows the selected X/Y source units.
These mappings are part of the
validation digest and cannot be changed on later chunks. Existing permission,
project-instance/revision and atomic-apply guards remain in force.

Advice rows and bulk removal accept optional `pile_count` (`null`/omitted = all
cap counts; positive integer = that exact count). Source identity includes this
field, so edits to 4-pile advice do not target universal or 2-pile data. An explicit
`missing: true` resistance row uses `frd_kn: 0` as a storage placeholder, displays
as missing, and blocks universal fallback; it is never evaluated as zero
resistance. Staged CSV `table` settings also accept `pile_count` and
`fixed_pile_size_mm`. These pass through the same core import/validation and
transaction guards. New project writes use the [IFCX alpha profile](../schemas/ifcpp/README.md).
Legacy schemas 1-9 remain readable, with universal advice where older files
lack a pile count.
