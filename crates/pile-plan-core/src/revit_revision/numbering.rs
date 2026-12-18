use super::{error, point, RevisionLocation};
use crate::pile_numbering::mark_key;
use crate::{
    order_numbering_locations, ExportError, LocationMatchingResult, NumberingPoint,
    PileMarkOptions, PileNumberFormat, PileNumberingRule, RevisionMarkMode,
};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

// Keep the original Excel number type for plain integers. Formatting is data.
pub(super) fn cell(label: Option<&str>) -> Value {
    if let Some(text) = label {
        if let Ok(number) = text.parse::<u32>() {
            if number.to_string() == text {
                return json!(number);
            }
        }
    }
    json!(label)
}

// Only infer a series if a single run of digits can explain every label.
// This also handles affixes with fixed digits, e.g. B2-001-A3, B2-002-A3.
fn infer(labels: &[&str]) -> Option<PileNumberFormat> {
    let first = *labels.first()?;
    let mut candidates = first
        .match_indices(|c: char| c.is_ascii_digit())
        .filter(|(i, _)| *i == 0 || !first.as_bytes()[i - 1].is_ascii_digit())
        .filter_map(|(start, _)| {
            let end = start
                + first[start..]
                    .bytes()
                    .take_while(u8::is_ascii_digit)
                    .count();
            let mut format = PileNumberFormat {
                prefix: first[..start].to_owned(),
                suffix: first[end..].to_owned(),
                width: 0,
            };
            for label in labels {
                let digits = format.digits(label)?;
                digits.parse::<u32>().ok()?;
                if digits.starts_with('0') {
                    format.width = format.width.max(u8::try_from(digits.len()).ok()?);
                }
            }
            Some(format)
        });
    let candidate = candidates.next()?;
    candidates.next().is_none().then_some(candidate)
}

pub(super) fn series(locations: &[RevisionLocation]) -> (PileNumberFormat, Vec<NumberingPoint>) {
    let labels: Vec<_> = locations.iter().filter_map(|p| p.mark.as_deref()).collect();
    let format = infer(&labels).unwrap_or_default();
    // Rule detection sorts by numeric ID. Use the counter, never the temporary
    // matching key (which can reflect source row order for text labels).
    let mut seen = HashSet::new();
    let mut points = Vec::new();
    for p in locations {
        if let Some(n) = p
            .mark
            .as_deref()
            .and_then(|s| format.digits(s))
            .and_then(|s| s.parse().ok())
        {
            if !seen.insert(n) {
                points.clear();
                break;
            }
            points.push(NumberingPoint { id: n, ..point(p) });
        }
    }
    (format, points)
}

pub(super) struct RevisionNumbers {
    pub previous: HashMap<u32, String>,
    pub active: HashMap<u32, String>,
    pub first_new: String,
    pub generated: usize,
}

pub(super) fn assign(
    old: &[RevisionLocation],
    new: &[RevisionLocation],
    matching: &LocationMatchingResult,
    options: &PileMarkOptions,
    rule: &PileNumberingRule,
    detected: PileNumberFormat,
) -> Result<RevisionNumbers, ExportError> {
    let renumber = options.revision_mode == RevisionMarkMode::Renumber;
    let mut previous: HashMap<_, _> = old
        .iter()
        .filter_map(|p| Some((p.id, p.mark.clone()?)))
        .collect();
    let mut active = HashMap::new();
    let added: HashSet<_> = matching.added.iter().copied().collect();
    let links: HashMap<_, _> = matching
        .links
        .iter()
        .map(|l| (l.new_id, l.old_id))
        .collect();
    let mut used = HashSet::new();
    if !renumber {
        used.extend(previous.values().map(|s| mark_key(s).to_owned()));
        // Preserve linked old labels first. Use free assigned labels for added
        // piles and for linked locations without a previous number.
        for p in new {
            let old_id = links.get(&p.id);
            if old_id.is_some_and(|id| previous.contains_key(id)) {
                continue;
            }
            if let Some(label) = p.mark.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                if (old_id.is_some() || added.contains(&p.id))
                    && used.insert(mark_key(label).to_owned())
                {
                    if let Some(&id) = old_id {
                        previous.insert(id, label.to_owned());
                    } else {
                        active.insert(p.id, label.to_owned());
                    }
                }
            }
        }
    }
    let format = options.revision_format.as_ref().unwrap_or(&detected);
    let mut counter = if renumber {
        Some(options.start)
    } else {
        previous
            .values()
            .chain(active.values())
            .filter_map(|s| format.digits(s)?.parse::<u32>().ok())
            .max()
            .map_or(Some(options.start), |n| n.checked_add(1))
    };
    let mut next = || loop {
        let n = counter.ok_or_else(|| error("mark_overflow"))?;
        counter = n.checked_add(1);
        let label = format.render(n);
        if used.insert(mark_key(&label).to_owned()) {
            return Ok::<_, ExportError>(label);
        }
    };
    let mut generated = 0;
    if !renumber {
        let missing: Vec<_> = old
            .iter()
            .filter(|p| !previous.contains_key(&p.id))
            .map(point)
            .collect();
        for index in order_numbering_locations(&missing, rule)? {
            previous.insert(missing[index].id, next()?);
            generated += 1;
        }
        for link in &matching.links {
            active.insert(link.new_id, previous[&link.old_id].clone());
        }
    }
    let targets: Vec<_> = new
        .iter()
        .filter(|p| renumber || added.contains(&p.id))
        .map(point)
        .collect();
    let mut first_new = None;
    for index in order_numbering_locations(&targets, rule)? {
        let id = targets[index].id;
        let label = match active.entry(id) {
            std::collections::hash_map::Entry::Occupied(e) => e.into_mut(),
            std::collections::hash_map::Entry::Vacant(e) => e.insert(next()?),
        };
        if added.contains(&id) && first_new.is_none() {
            first_new = Some(label.clone());
        }
    }
    Ok(RevisionNumbers {
        previous,
        active,
        generated,
        first_new: first_new
            .unwrap_or_else(|| counter.map(|n| format.render(n)).unwrap_or_default()),
    })
}
