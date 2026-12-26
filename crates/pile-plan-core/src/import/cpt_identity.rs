use std::collections::{HashMap, HashSet};

use crate::ProjectCpt;

use super::{roles::cpt_source_id, ImportError, SourceTable, TableCell};

/// Within an import all advice tables share one lookup. Unknown IDs get a
/// number outside the project so reconciliation can report them as orphans.
#[derive(Default)]
pub(super) struct AdviceCptIds {
    numbers: HashMap<String, u32>,
    used: HashSet<u32>,
    next: u32,
    project_context: bool,
}

impl AdviceCptIds {
    pub fn into_source_ids(self) -> HashMap<u32, String> {
        self.numbers
            .into_iter()
            .map(|(source_id, number)| (number, source_id))
            .collect()
    }

    pub fn for_project(cpts: &[ProjectCpt]) -> Result<Self, ImportError> {
        let mut ids = Self {
            project_context: true,
            ..Self::default()
        };
        for cpt in cpts {
            ids.used.insert(cpt.id);
            if let Some(key) = &cpt.source_id {
                if ids.numbers.insert(key.clone(), cpt.id).is_some() {
                    return Err(ImportError::Validation(format!(
                        "Duplicate CPT source ID: {key}"
                    )));
                }
            }
        }
        // Legacy numeric aliases may never take precedence over a recorded source ID.
        for cpt in cpts.iter().filter(|cpt| cpt.source_id.is_none()) {
            ids.numbers.entry(cpt.id.to_string()).or_insert(cpt.id);
        }
        Ok(ids)
    }

    pub fn number(&mut self, source_id: String) -> Result<u32, ImportError> {
        if let Some(number) = self.numbers.get(&source_id) {
            return Ok(*number);
        }
        let preferred = if self.project_context {
            None
        } else {
            source_id
                .parse::<u32>()
                .ok()
                .filter(|n| n.to_string() == source_id)
        };
        let number = if let Some(number) = preferred.filter(|number| !self.used.contains(number)) {
            number
        } else {
            loop {
                self.next = self
                    .next
                    .checked_add(1)
                    .ok_or_else(|| ImportError::Validation("Too many CPT source IDs".into()))?;
                if !self.used.contains(&self.next) {
                    break self.next;
                }
            }
        };
        self.numbers.insert(source_id, number);
        self.used.insert(number);
        Ok(number)
    }

    pub fn resolve_table(
        &mut self,
        table: &SourceTable,
        first_data_row: usize,
        id_column: usize,
    ) -> Result<SourceTable, ImportError> {
        let mut resolved = table.clone();
        for (original, row) in table.rows.iter().zip(&mut resolved.rows) {
            if row.number < first_data_row {
                continue;
            }
            let id = cpt_source_id(table, original, id_column)?;
            row.cells[id_column - 1] = TableCell::Number(f64::from(self.number(id)?));
        }
        Ok(resolved)
    }
}
