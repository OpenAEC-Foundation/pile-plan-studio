# Table export

Use **File > Export** to write an Excel (`.xlsx`) or CSV table. Choose the pile
plan to export. The initial choice is the plan shown in the viewer. You can
choose another plan without switching the viewer or changing the project.

## Assign pile numbers in the plan

1. Select the locations you want to number and open **Plan > Pile numbers**.
   Choose **All locations** to include the entire active plan. Each location
   can have a number, including locations without a pile configuration.
2. Keep **Fill missing numbers only** to preserve existing numbers, or choose
   **Renumber** to replace them within the chosen scope. Enter a positive first
   number such as `001` to keep leading zeros. Enter a prefix and/or suffix
   if needed. For example, `P-`, `001` and `-A` give `P-001-A`, `P-002-A` and so on.
   The preview skips occupied numbers. Digit-only numbers compare numerically,
   so `01` reserves `1`. With letters or punctuation, the complete text counts.
   For example, `A-001` and `B-001` can coexist.
3. Choose rows or columns, both directions and the tolerance in millimetres.
   Review the current and new values and choose **Assign numbers**. To remove
   numbers instead, select **Clear pile numbers** and review the same scope.
4. Undo or redo the operation in one step. Saving the project keeps the numbers
   with the active plan. Hover over a location or choose **Pile numbers** in
   the selection panel to see the full label.

The **Pile number** column in ordinary CSV and Excel exports reads the stored
numbers of the plan chosen for export. The preview and files keep the exact text,
including leading zeros and imported identifiers like `P-001-A`. Unnumbered
locations and new schematic proposal positions have blank cells. CSV readers
may infer numbers automatically, so import this column as text to keep zeros.

## Set up columns and tip-level codes

- **Column settings** controls the columns, their order, captions, and content.
  Drag the grips or focus one and use the arrow keys, Home, or End. Default
  captions follow the interface language. Custom captions and imported captions
  are kept. When an added column's caption already exists, the app adds a free
  numeric suffix.
- **Table preview** shows the first 12 rows. The export includes every row.
  Both sections start collapsed and keep their settings when closed.
- The standard export starts with seven columns. You can add **Pile number**,
  tip-level codes, fixed text, and other project fields. Choose the
  units for coordinates and levels and the size notation. Templates accept
  `{size}`, `{width}`, `{height}`, and `{diameter}`. Dimension notation displays
  square piles as `290x290` and round piles as `Ø290`.

Tip-level codes can be letters (`A` through `Z`,
then `AA`) or numbers, ordered by tip level from high to low or low to high.
Column choices and tip-level code settings are application preferences.

To export schematic pile positions instead of the original positions for a
proposed cap, select **Include pile-cap proposals**. Add **Export ID** and
**Original locations** to identify the exported piles and their source locations.
See [Pile-cap proposals](known-limitations.md#pile-cap-proposals) for how these
positions and loads are calculated.

## Create a change table

Change tables accept numeric and formatted pile numbers in both tables.
Keep each number unique within its source table.

Choose **Create change table** to compare a previous Excel or CSV pile list with
the selected, fully assigned plan or with a new pile-plan file. The previous
table can come from Pile Plan Studio, Revit, or another program.

1. Check the detected worksheet, header row, and column mapping. The previous
   table requires X and Y. Missing optional size, shape, and level values are
   reported and only available values are compared. A new file requires unique
   location IDs, X/Y coordinates, pile sizes and shapes, and tip levels. You can
   set source units, custom size templates, and a shape hint for numeric old
   sizes. Numeric new sizes can use the current project's known shapes.
2. Review and confirm links on the location-matching drawing. The automatic
   matching tolerance is 99 mm by default and can be changed. When including
   pile-cap proposals, the change table treats the replaced original piles as
   removed and the proposal piles as added.
3. By default, linked locations keep their previous pile numbers and use
   their new location IDs. Added piles and linked piles without a previous
   number use the number assigned in the new plan or file if it is free.
   Removed piles still reserve their numbers.
4. Open **Pile number** to set the order for any numbers still needed. If
   the previous table has one recognizable series, numbering continues above
   the highest reserved counter in that series. For example, `P-009-A` is
   followed by `P-010-A`. For mixed or ambiguous series, generated numbers
   default to digits only. Select **Custom number format** to specify a
   prefix, minimum digits and suffix. Check the preview before exporting.
5. **Renumber the entire new pile plan** numbers every active location from
   the chosen start. Removed locations keep their old numbers, which may
   also occur among the newly numbered locations.

### Read and customize change codes

The default output keeps the previous column order and additional cell values,
and includes a `Wijzigingscode` column with these codes.

| Code | Change |
| --- | --- |
| `M` | XY movement greater than 99 mm by default |
| `S` | Changed pile size or a change between known shapes |
| `L` | Changed numeric tip level |
| `A` | Added location |
| `R` | Removed location |

Customize the codes, their separator, and the movement threshold in the
change-code column settings. You can rename, move, or remove the column. Active
tip-level codes are regenerated from the new plan. The change codes use the
location, size, shape, and numeric tip level.

Removed rows stay in the table with their old IDs, pile numbers, and values, even when
the change-code column is hidden. Their IDs can also occur as active IDs in the
new plan. Added rows leave unavailable previous metadata blank. The export
carries over cell values only. Source mappings, link edits, and output changes
for the comparison are temporary.
