use std::collections::{BTreeSet, HashMap, HashSet};

use crate::{try_pile_tip_level_mm, ProjectBearingCapacity, ProjectCpt, ProjectLoadPoint};

use super::{
    parse_finite_number, parse_nonnegative_u32, ImportError, InvalidSourcePileTipLevel,
    NumericParseError, SourceLocation, SourceRow, SourceTable, TableCell,
};

#[derive(Clone, Copy)]
struct Column {
    number: usize,
    name: &'static str,
}

const ID: Column = Column {
    number: 1,
    name: "ID",
};
const X: Column = Column {
    number: 2,
    name: "X",
};
const Y: Column = Column {
    number: 3,
    name: "Y",
};
const FED: Column = Column {
    number: 4,
    name: "FED",
};
const CPT_ID: Column = Column {
    number: 1,
    name: "CPT ID",
};
const TIP: Column = Column {
    number: 2,
    name: "Tip",
};
const SIZE: Column = Column {
    number: 3,
    name: "Size",
};
const FRD: Column = Column {
    number: 4,
    name: "FRD",
};

pub(super) fn parse_load_points(table: &SourceTable) -> Result<Vec<ProjectLoadPoint>, ImportError> {
    let mut result = Vec::new();
    let mut seen = HashMap::new();
    for row in data_rows(table, 4, "load points")? {
        let id = cell_u32(table, row, ID)?;
        reject_duplicate_source_id(table, row, ID, id, "load point", &mut seen)?;
        result.push(ProjectLoadPoint {
            id,
            name: format!("Load point {id}"),
            x_mm: cell_f64(table, row, X)?,
            y_mm: cell_f64(table, row, Y)?,
            design_load_kn: cell_f64(table, row, FED)?,
            tension: Default::default(),
        });
    }
    Ok(result)
}

pub(super) fn parse_load_points_with_options(
    table: &SourceTable,
    options: &super::ImportProfileOptions,
) -> Result<Vec<ProjectLoadPoint>, ImportError> {
    let mut points = parse_load_points(table)?;
    if options.import_tension {
        let column = Column {
            number: options.tension_column.unwrap_or(5),
            name: "Tension FEd",
        };
        if column.number < 5 {
            return Err(ImportError::Validation(
                "Tension column must follow the four compression input columns".into(),
            ));
        }
        for (point, row) in points.iter_mut().zip(data_rows(table, 4, "load points")?) {
            point.tension = if row
                .cells
                .get(column.number - 1)
                .is_none_or(TableCell::is_empty)
            {
                crate::TensionDemand::Missing
            } else {
                let value_kn = cell_f64(table, row, column)?;
                if value_kn < 0. {
                    return Err(ImportError::InvalidConstraint {
                        location: cell_location(table, row, column),
                        message: "value must be nonnegative",
                    });
                }
                crate::TensionDemand::Known { value_kn }
            };
        }
    }
    Ok(points)
}

pub(super) fn parse_cpts(table: &SourceTable) -> Result<Vec<ProjectCpt>, ImportError> {
    let mut result = Vec::new();
    let mut seen = HashSet::new();
    let header = table.rows.first().is_some_and(|row| {
        row.number == 0 || [ID, X, Y].iter().zip(["id", "x", "y"]).all(|(column, field)| {
            row.cells.get(column.number - 1).is_some_and(|cell| {
                super::table_mapping::header_field(&cell.as_text(), super::ImportRole::Cpts) == Some(field)
            })
        })
    });
    for row in checked_rows(table, 3, "CPTs", header)? {
        let source_id = cpt_source_id(table, row, ID.number)?;
        if !seen.insert(source_id.clone()) {
            return Err(ImportError::InvalidValue {
                location: cell_location(table, row, ID),
                value: source_id,
                expected: "a unique CPT source ID",
            });
        }
        let id = u32::try_from(result.len() + 1)
            .map_err(|_| ImportError::Validation("Too many CPTs".into()))?;
        result.push(ProjectCpt {
            id,
            name: format!("CPT {id}"),
            x_mm: cell_f64(table, row, X)?,
            y_mm: cell_f64(table, row, Y)?,
            source_id: Some(source_id),
        });
    }
    Ok(result)
}

pub(super) fn cpt_source_id(
    table: &SourceTable,
    row: &SourceRow,
    column: usize,
) -> Result<String, ImportError> {
    let value = row.cells.get(column - 1).map(TableCell::as_text).unwrap_or_default();
    let id = value.trim();
    if id.is_empty() || matches!(row.cells.get(column - 1), Some(TableCell::Bool(_))) {
        return Err(ImportError::InvalidValue {
            location: table.location(Some(row.number), Some(column), Some("CPT ID")),
            value,
            expected: "a nonempty CPT source ID",
        });
    }
    Ok(id.to_owned())
}

#[cfg(test)]
pub(super) fn parse_bearing_capacities(
    table: &SourceTable,
) -> Result<Vec<ProjectBearingCapacity>, ImportError> {
    Ok(parse_bearing_capacities_with_diagnostics(table)?.bearing_capacities)
}

#[derive(Clone, Debug, PartialEq)]
pub struct BearingCapacityParseResult {
    pub bearing_capacities: Vec<ProjectBearingCapacity>,
    pub empty_frd_rows: Vec<usize>,
}

pub(super) fn parse_bearing_capacities_with_diagnostics(
    table: &SourceTable,
) -> Result<BearingCapacityParseResult, ImportError> {
    let mut result = Vec::new();
    let mut empty_frd_rows = Vec::new();
    let mut invalid_pile_tip_levels = Vec::new();
    for row in data_rows(table, 4, "bearing capacities")? {
        let cpt_id = cell_u32(table, row, CPT_ID)?;
        let pile_size_mm = cell_u32(table, row, SIZE)?;
        if pile_size_mm == 0 {
            return Err(ImportError::InvalidConstraint {
                location: cell_location(table, row, SIZE),
                message: "value must be greater than zero",
            });
        }
        let tip_location = cell_location(table, row, TIP);
        let tip_cell = cell(row, TIP, &tip_location)?;
        let pile_tip_level_m = cell_f64(table, row, TIP)?;
        if let Err(error) = try_pile_tip_level_mm(pile_tip_level_m) {
            invalid_pile_tip_levels.push(InvalidSourcePileTipLevel {
                location: tip_location,
                value: tip_cell.as_text(),
                reason: error.reason,
            });
            continue;
        }
        let frd_cell = cell(row, FRD, &cell_location(table, row, FRD))?;
        if frd_cell.is_empty() {
            empty_frd_rows.push(row.number);
            continue;
        }
        result.push(ProjectBearingCapacity {
                pile_count: None,
                missing: false,
            cpt_id,
            pile_tip_level_m,
            pile_size_mm,
            frd_kn: cell_f64(table, row, FRD)?,
            direction: Default::default(),
        });
    }
    if !invalid_pile_tip_levels.is_empty() {
        return Err(ImportError::InvalidPileTipLevels(invalid_pile_tip_levels));
    }
    Ok(BearingCapacityParseResult {
        bearing_capacities: result,
        empty_frd_rows,
    })
}

fn reject_duplicate_source_id(
    table: &SourceTable,
    row: &SourceRow,
    column: Column,
    id: u32,
    label: &'static str,
    seen: &mut HashMap<u32, SourceLocation>,
) -> Result<(), ImportError> {
    let location = cell_location(table, row, column);
    if let Some(first_location) = seen.get(&id) {
        return Err(ImportError::DuplicateId {
            location,
            first_location: first_location.clone(),
            label,
            id,
        });
    }
    seen.insert(id, location);
    Ok(())
}

fn validate_imported_inputs(
    load_points: &[ProjectLoadPoint],
    cpts: &[ProjectCpt],
    capacities: &[ProjectBearingCapacity],
) -> Result<(), ImportError> {
    reject_duplicate_ids(load_points.iter().map(|item| item.id), "load point")?;
    crate::validate_unique_load_point_positions(load_points)
        .map_err(ImportError::DuplicateLoadPointPositions)?;
    reject_duplicate_ids(cpts.iter().map(|item| item.id), "CPT")?;
    validate_capacity_values(capacities)?;
    Ok(())
}

#[derive(Clone, Debug, PartialEq)]
pub struct ImportReconciliation {
    pub bearing_capacities: Vec<ProjectBearingCapacity>,
    pub ignored_orphan_rows: usize,
    pub ignored_orphan_cpt_ids: Vec<u32>,
    pub deduplicated_rows: usize,
    pub conflicting_duplicate_keys: usize,
    pub cpt_ids_without_capacities: Vec<u32>,
}

pub(super) fn reconcile_imported_inputs(
    load_points: &[ProjectLoadPoint],
    cpts: &[ProjectCpt],
    capacities: Vec<ProjectBearingCapacity>,
) -> Result<ImportReconciliation, ImportError> {
    validate_imported_inputs(load_points, cpts, &capacities)?;
    let localized: Vec<_> = capacities
        .iter()
        .enumerate()
        .map(|(i, c)| super::advice_merge::SourcedCapacity {
            capacity: c.clone(),
            location: super::AdviceValueLocation {
                source_id: "project-inputs".into(),
                file_name: "project inputs".into(),
                sheet_name: None,
                row: Some(i + 1),
                column: Some(4),
            },
        })
        .collect();
    let merged = super::advice_merge::merge_advice_values(&localized)?;
    if !merged.conflicts.is_empty() {
        return Err(ImportError::Advice(super::SourceImportFailure {
            unique_value_count: merged.unique_values.len() + merged.conflicts.len(),
            exact_duplicate_count: merged.exact_duplicate_count,
            message: "Conflicting bearing capacities".into(),
            diagnostics: vec![],
            conflicts: merged.conflicts,
            overlapping_advice_source_ids: merged.overlapping_source_ids.into_iter().collect(),
        }));
    }
    let cpt_ids: HashSet<_> = cpts.iter().map(|item| item.id).collect();
    let mut orphan_ids = BTreeSet::new();
    let mut ignored_orphan_rows = 0;
    let mut deduplicated_rows = 0;
    let mut key_indexes: HashMap<(u32, u32, i64, crate::ResistanceDirection, Option<u32>), usize> =
        HashMap::new();
    let mut bearing_capacities: Vec<ProjectBearingCapacity> = Vec::new();

    for (source_index, capacity) in capacities.into_iter().enumerate() {
        if !cpt_ids.contains(&capacity.cpt_id) {
            ignored_orphan_rows += 1;
            orphan_ids.insert(capacity.cpt_id);
            continue;
        }
        let key = (
            capacity.cpt_id,
            capacity.pile_size_mm,
            try_pile_tip_level_mm(capacity.pile_tip_level_m).map_err(|error| {
                ImportError::InvalidPileTipLevels(vec![invalid_project_capacity(
                    &capacity,
                    source_index,
                    error,
                )])
            })?,
            capacity.direction,
            capacity.pile_count,
        );
        if key_indexes.contains_key(&key) {
            deduplicated_rows += 1;
        } else {
            key_indexes.insert(key, bearing_capacities.len());
            bearing_capacities.push(capacity);
        }
    }

    let cpts_with_capacities: HashSet<_> =
        bearing_capacities.iter().map(|item| item.cpt_id).collect();
    let mut cpt_ids_without_capacities: Vec<_> =
        cpt_ids.difference(&cpts_with_capacities).copied().collect();
    cpt_ids_without_capacities.sort_unstable();

    Ok(ImportReconciliation {
        bearing_capacities,
        ignored_orphan_rows,
        ignored_orphan_cpt_ids: orphan_ids.into_iter().collect(),
        deduplicated_rows,
        conflicting_duplicate_keys: 0,
        cpt_ids_without_capacities,
    })
}

fn validate_capacity_values(capacities: &[ProjectBearingCapacity]) -> Result<(), ImportError> {
    let mut invalid_pile_tip_levels = Vec::new();
    for (index, capacity) in capacities.iter().enumerate() {
        if capacity.pile_size_mm == 0 {
            return Err(ImportError::Validation(
                "Pile size must be greater than zero".to_string(),
            ));
        }
        if capacity.pile_count == Some(0) || (capacity.missing && capacity.frd_kn != 0.) {
            return Err(ImportError::Validation("Invalid advice applicability or missing value".into()));
        }
        if !capacity.frd_kn.is_finite() {
            return Err(ImportError::Validation(format!(
                "FRD must be a finite value for CPT {}",
                capacity.cpt_id
            )));
        }
        if let Err(error) = try_pile_tip_level_mm(capacity.pile_tip_level_m) {
            invalid_pile_tip_levels.push(invalid_project_capacity(capacity, index, error));
        }
    }
    if !invalid_pile_tip_levels.is_empty() {
        return Err(ImportError::InvalidPileTipLevels(invalid_pile_tip_levels));
    }
    Ok(())
}

fn invalid_project_capacity(
    capacity: &ProjectBearingCapacity,
    index: usize,
    error: crate::PileTipLevelPrecisionError,
) -> InvalidSourcePileTipLevel {
    InvalidSourcePileTipLevel {
        location: SourceLocation {
            file_name: format!("project inputs (CPT {})", capacity.cpt_id),
            sheet_name: None,
            row: Some(index + 1),
            column: None,
            column_name: Some("Tip"),
        },
        value: error.value,
        reason: error.reason,
    }
}

fn data_rows<'a>(
    table: &'a SourceTable,
    columns: usize,
    role: &'static str,
) -> Result<impl Iterator<Item = &'a SourceRow>, ImportError> {
    let first_data_index = usize::from(
        table
            .rows
            .first()
            .and_then(|row| row.cells.first())
            .is_some_and(|cell| cell.as_text().parse::<f64>().is_err()),
    );
    checked_rows(table, columns, role, first_data_index != 0)
}

fn checked_rows<'a>(
    table: &'a SourceTable,
    columns: usize,
    role: &'static str,
    has_header: bool,
) -> Result<impl Iterator<Item = &'a SourceRow>, ImportError> {
    let first_data_index = usize::from(has_header);
    for row in table.rows.iter().skip(first_data_index) {
        if row.cells.len() < columns {
            return Err(ImportError::InvalidRow {
                location: table.location(Some(row.number), None, None),
                role,
                actual_columns: row.cells.len(),
                expected_columns: columns,
            });
        }
    }
    Ok(table
        .rows
        .iter()
        .skip(first_data_index)
        .map(|row: &SourceRow| row))
}

fn cell_u32(table: &SourceTable, row: &SourceRow, column: Column) -> Result<u32, ImportError> {
    let location = cell_location(table, row, column);
    parse_u32(cell(row, column, &location)?, location)
}

fn cell_f64(table: &SourceTable, row: &SourceRow, column: Column) -> Result<f64, ImportError> {
    let location = cell_location(table, row, column);
    let value = cell(row, column, &location)?.as_text();
    parse_finite_number(&value).map_err(|error| ImportError::InvalidValue {
        location,
        value,
        expected: if error == NumericParseError::NonFinite {
            "a finite number"
        } else {
            "a number"
        },
    })
}

fn parse_u32(cell: &TableCell, location: SourceLocation) -> Result<u32, ImportError> {
    let value = cell.as_text();
    parse_nonnegative_u32(&value).map_err(|_| ImportError::InvalidValue {
        location,
        value,
        expected: "a positive integer",
    })
}

fn cell<'a>(
    row: &'a SourceRow,
    column: Column,
    location: &SourceLocation,
) -> Result<&'a TableCell, ImportError> {
    row.cells
        .get(column.number - 1)
        .ok_or_else(|| ImportError::MissingCell {
            location: location.clone(),
        })
}

fn cell_location(table: &SourceTable, row: &SourceRow, column: Column) -> SourceLocation {
    table.location(Some(row.number), Some(column.number), Some(column.name))
}

fn reject_duplicate_ids(
    ids: impl Iterator<Item = u32>,
    label: &'static str,
) -> Result<(), ImportError> {
    let mut seen = HashSet::new();
    for id in ids {
        if !seen.insert(id) {
            return Err(ImportError::Validation(format!(
                "Duplicate {label} ID {id}"
            )));
        }
    }
    Ok(())
}

#[cfg(test)]
mod numeric_characterization_tests {
    use super::*;

    #[test]
    fn source_numbers_preserve_values_and_diagnostic_locations() {
        for (text, integer, float_error) in [
            ("0", Some(0), None),
            ("-0", Some(0), None),
            ("42", Some(42), None),
            ("1e3", Some(1000), None),
            ("1.5", None, None),
            ("-1", None, None),
            ("4294967295", Some(u32::MAX), None),
            ("4294967296", None, None),
            ("1.0000000000000002", Some(1), None),
            ("1.0000000000000004", None, None),
            ("", None, Some("a number")),
            ("abc", None, Some("a number")),
            (" 42 ", None, Some("a number")),
            ("NaN", None, Some("a finite number")),
            ("inf", None, Some("a finite number")),
            ("-inf", None, Some("a finite number")),
        ] {
            let row = SourceRow {
                number: 7,
                cells: vec![TableCell::Text(text.into())],
            };
            let table = SourceTable {
                formula_cells: Default::default(),
                file_name: "numbers.csv".into(),
                sheet_name: Some("Sheet1".into()),
                rows: vec![row.clone()],
            };
            let expected_location = table.location(Some(7), Some(1), Some("ID"));
            match cell_u32(&table, &row, ID) {
                Ok(value) => assert_eq!(Some(value), integer, "{text}"),
                Err(ImportError::InvalidValue {
                    location,
                    value,
                    expected,
                }) => {
                    assert_eq!(integer, None, "{text}");
                    assert_eq!(location, expected_location);
                    assert_eq!(value, text);
                    assert_eq!(expected, "a positive integer");
                }
                other => panic!("{text}: {other:?}"),
            }
            match cell_f64(&table, &row, ID) {
                Ok(value) => {
                    assert_eq!(float_error, None);
                    assert_eq!(value.to_bits(), text.parse::<f64>().unwrap().to_bits());
                }
                Err(ImportError::InvalidValue {
                    location,
                    value,
                    expected,
                }) => {
                    assert_eq!(Some(expected), float_error, "{text}");
                    assert_eq!(location, expected_location);
                    assert_eq!(value, text);
                }
                other => panic!("{text}: {other:?}"),
            }
        }
    }
}
