use crate::{order_numbering_locations, ExportError, NumberingPoint, PileNumberingRule};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NumberingMode {
    Fill,
    Renumber,
    Clear,
}

#[derive(Deserialize)]
pub struct PileNumberingRequest {
    pub points: Vec<NumberingPoint>,
    pub marks: BTreeMap<u32, String>,
    pub selection: Option<Vec<u32>>,
    pub mode: NumberingMode,
    pub start: String,
    #[serde(default)]
    pub prefix: String,
    #[serde(default)]
    pub suffix: String,
    pub rule: PileNumberingRule,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct PileNumberChange {
    pub id: u32,
    pub before: Option<String>,
    pub after: Option<String>,
}

#[derive(Serialize, Debug)]
pub struct PileNumberingPreview {
    pub changes: Vec<PileNumberChange>,
    pub skipped_numbers: usize,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct PileNumberFormat {
    pub prefix: String,
    pub suffix: String,
    pub width: u8,
}

impl PileNumberFormat {
    pub(crate) fn render(&self, n: u32) -> String {
        let digits = format!("{n:0width$}", width = self.width as usize);
        format!(
            "{}{}{}",
            self.prefix.trim_start(),
            digits,
            self.suffix.trim_end()
        )
    }

    pub(crate) fn digits<'a>(&self, mark: &'a str) -> Option<&'a str> {
        let digits = mark
            .strip_prefix(self.prefix.trim_start())?
            .strip_suffix(self.suffix.trim_end())?;
        (!digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit())).then_some(digits)
    }
}

// Driving records compare digit-only labels numerically and other labels as text.
pub(crate) fn mark_key(mark: &str) -> &str {
    let mark = mark.trim();
    if mark.bytes().all(|b| b.is_ascii_digit()) {
        let key = mark.trim_start_matches('0');
        if key.is_empty() && !mark.is_empty() {
            "0"
        } else {
            key
        }
    } else {
        mark
    }
}

fn numeric_mark(mark: &str) -> Option<u32> {
    let mark = mark.trim();
    mark.bytes()
        .all(|b| b.is_ascii_digit())
        .then(|| mark.parse().ok())
        .flatten()
}

pub fn preview_pile_numbering(
    request: PileNumberingRequest,
) -> Result<PileNumberingPreview, ExportError> {
    let PileNumberingRequest {
        points,
        marks,
        selection,
        mode,
        start,
        prefix,
        suffix,
        rule,
    } = request;
    let mut ids = HashSet::new();
    if points.iter().any(|p| !ids.insert(p.id)) {
        return Err(ExportError("invalid_numbering_location".into()));
    }
    if let Some(selected) = selection {
        let valid = ids;
        ids = HashSet::new();
        if selected
            .iter()
            .any(|id| !valid.contains(id) || !ids.insert(*id))
        {
            return Err(ExportError("invalid_numbering_location".into()));
        }
    }
    let mut taken = HashSet::new();
    for (&id, mark) in &marks {
        if matches!(mode, NumberingMode::Fill) && !mark.trim().is_empty() {
            ids.remove(&id);
        }
        if !ids.contains(&id) {
            taken.insert(mark_key(mark));
        }
    }
    let targets: Vec<_> = points.into_iter().filter(|p| ids.contains(&p.id)).collect();
    let clearing = matches!(mode, NumberingMode::Clear);
    let start = start.trim();
    let mut next = if clearing {
        None
    } else {
        Some(
            numeric_mark(start)
                .filter(|&n| n > 0 && start.len() <= 10)
                .ok_or_else(|| ExportError("invalid_mark_start".into()))?,
        )
    };
    let format = PileNumberFormat {
        prefix,
        suffix,
        width: start.len() as u8,
    };
    let mut changes = Vec::new();
    let mut skipped_numbers = 0;
    for index in order_numbering_locations(&targets, &rule)? {
        let id = targets[index].id;
        let before = marks.get(&id).cloned();
        let after = if clearing {
            None
        } else {
            loop {
                let number = next.ok_or_else(|| ExportError("mark_overflow".into()))?;
                next = number.checked_add(1);
                let label = format.render(number);
                if !taken.contains(mark_key(&label)) {
                    break Some(label);
                }
                skipped_numbers += 1;
            }
        };
        if before != after {
            changes.push(PileNumberChange { id, before, after });
        }
    }
    Ok(PileNumberingPreview {
        changes,
        skipped_numbers,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(mode: NumberingMode) -> PileNumberingRequest {
        PileNumberingRequest {
            points: [(1, 10., 20.), (2, 0., 19.5), (3, 0., 0.), (4, 10., 0.)]
                .into_iter()
                .map(|(id, x_mm, y_mm)| NumberingPoint { id, x_mm, y_mm })
                .collect(),
            marks: BTreeMap::from([(1, "P-9".into()), (3, "01".into())]),
            selection: None,
            mode,
            start: "001".into(),
            prefix: String::new(),
            suffix: String::new(),
            rule: PileNumberingRule::default(),
        }
    }

    #[test]
    fn formatted_numbers_only_skip_occupied_labels_in_the_same_series() {
        let mut r = request(NumberingMode::Fill);
        r.marks.insert(1, "P-002-A".into());
        r.prefix = "P-".into();
        r.suffix = "-A".into();
        let preview = preview_pile_numbering(r).unwrap();
        assert_eq!(preview.skipped_numbers, 1);
        assert_eq!(preview.changes[0].after.as_deref(), Some("P-001-A"));
        assert_eq!(preview.changes[1].after.as_deref(), Some("P-003-A"));
    }

    #[test]
    fn fills_gaps_preserving_imports_and_skipping_numeric_aliases() {
        let preview = preview_pile_numbering(request(NumberingMode::Fill)).unwrap();
        assert_eq!(preview.skipped_numbers, 1);
        assert_eq!(
            preview.changes,
            [
                PileNumberChange {
                    id: 2,
                    before: None,
                    after: Some("002".into())
                },
                PileNumberChange {
                    id: 4,
                    before: None,
                    after: Some("003".into())
                },
            ]
        );
    }

    #[test]
    fn selection_is_spatial_and_only_releases_its_own_numbers() {
        let mut r = request(NumberingMode::Renumber);
        r.selection = Some(vec![1, 2]);
        let preview = preview_pile_numbering(r).unwrap();
        assert_eq!(
            preview.changes,
            [
                PileNumberChange {
                    id: 2,
                    before: None,
                    after: Some("002".into())
                },
                PileNumberChange {
                    id: 1,
                    before: Some("P-9".into()),
                    after: Some("003".into())
                },
            ]
        );
        let mut r = request(NumberingMode::Renumber);
        r.selection = Some(vec![3]);
        r.start = "01".into();
        assert!(preview_pile_numbering(r).unwrap().changes.is_empty());
    }

    #[test]
    fn clear_only_reports_existing_numbers_in_scope() {
        let mut r = request(NumberingMode::Clear);
        r.selection = Some(vec![1, 2]);
        r.start.clear();
        assert_eq!(
            preview_pile_numbering(r).unwrap().changes,
            [PileNumberChange {
                id: 1,
                before: Some("P-9".into()),
                after: None
            },]
        );
    }

    #[test]
    fn rejects_bad_scope_invalid_start_and_overflow_as_a_whole() {
        for ids in [vec![2, 2], vec![99]] {
            let mut r = request(NumberingMode::Fill);
            r.selection = Some(ids);
            assert!(preview_pile_numbering(r).is_err());
        }
        for start in ["0", "1.5", "4294967295"] {
            let mut r = request(NumberingMode::Renumber);
            r.start = start.into();
            assert!(preview_pile_numbering(r).is_err());
        }
    }
}
