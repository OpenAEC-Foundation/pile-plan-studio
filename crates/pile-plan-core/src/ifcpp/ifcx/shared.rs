//! Recognize the pile plan in an IFCX project of any origin.
//!
//! A project file of this application is a strict tree of UUID nodes. Another application or
//! discipline puts the same shared attributes on its own nodes: other paths, other owners,
//! several layers for one node, and without the application document. This module composes
//! those nodes and gives them the tree that the rest of the codec reads. It adds only
//! structure and names. A load, resistance, position or assignment that the file does not
//! have is never filled in: the object is left out and the report names it.
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::{json, value::RawValue, Map, Value};
use uuid::Uuid;

use super::graph::*;
use super::{class, decimal, invalid, items, write_shape, Result};

const LABEL: &str = "openaec::label";
const ADVICE_ORIGIN: &str = "openaec::geotechniek::advice";
const OPPS: &str = "openaec::opps::";
const PLAN_SETTINGS: &str = "openaec::opps::planSettings";
const PLAN_VIEW: &str = "openaec::opps::planView";
/// Enough paths to find the objects, without a list as long as the model.
const REPORTED_PATHS: usize = 10;

/// What a shared project offered, and what it did not. It is not part of the project.
#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct ProjectOpenReport {
    pub load_points: usize,
    pub cpts: usize,
    pub pile_plans: usize,
    pub planned_piles: usize,
    pub advice_rows: usize,
    /// Piles of the building model that no pile plan assigns.
    pub model_piles: usize,
    pub skipped: Vec<SkippedObjects>,
    pub advice: Vec<SharedAdvice>,
    /// The file has several advices and does not say which one this pile plan uses.
    pub advice_choice_required: bool,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct SkippedObjects {
    pub reason: SkipReason,
    pub count: usize,
    pub paths: Vec<String>,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, Ord, PartialEq, PartialOrd, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum SkipReason {
    LoadPointWithoutLoad,
    LoadPointIncomplete,
    CptWithoutPosition,
    CptAlreadyInPlan,
    PileIncomplete,
    PileWithoutLoadPoint,
    PileWithoutPlan,
    SeveralPilesOnLoadPoint,
    AdviceRowWithoutCpt,
}

/// One foundation advice in the file, with what tells it apart from the others.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct SharedAdvice {
    pub path: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub calculation: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pile_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub standard: Option<String>,
    pub pile_sizes_mm: Vec<u32>,
    pub rows: usize,
    pub used: bool,
    /// Advices with a value for the same CPT, pile size, tip level and direction.
    pub overlaps: Vec<String>,
}

#[derive(Deserialize)]
pub(super) struct Source<'a> {
    header: Header,
    #[serde(borrow)]
    data: Vec<Layer<'a>>,
}

type Links = BTreeMap<String, Option<String>>;

/// One occurrence of a node. IFCX puts all occurrences of a path together.
#[derive(Deserialize)]
struct Layer<'a> {
    path: String,
    #[serde(default)]
    children: Option<Links>,
    #[serde(default)]
    inherits: Option<Links>,
    #[serde(borrow, default)]
    attributes: Option<BTreeMap<String, &'a RawValue>>,
}

#[derive(Clone, Default)]
struct Composed {
    children: BTreeMap<String, String>,
    inherits: BTreeMap<String, String>,
    attributes: Map<String, Value>,
    /// Attributes that this application does not know.
    foreign: bool,
    /// Attributes of this application, known or not.
    opps: bool,
}

fn put_links(into: &mut BTreeMap<String, String>, links: Option<Links>) {
    for (name, target) in links.into_iter().flatten() {
        match target {
            Some(target) => into.insert(name, target),
            None => into.remove(&name),
        };
    }
}

fn drop_nulls(value: &mut Value) {
    match value {
        Value::Object(fields) => {
            fields.retain(|_, value| !value.is_null());
            fields.values_mut().for_each(drop_nulls);
        }
        Value::Array(items) => items.iter_mut().for_each(drop_nulls),
        _ => {}
    }
}

/// All nodes of a file by path, in the order in which the file names them first.
struct Nodes {
    order: Vec<String>,
    by_path: HashMap<String, Composed>,
}

impl Nodes {
    fn compose(layers: Vec<Layer<'_>>) -> Result<Self> {
        let mut nodes = Self {
            order: Vec::new(),
            by_path: HashMap::new(),
        };
        for layer in layers {
            if layer.path.trim().is_empty() {
                return Err(invalid("empty IFCX path"));
            }
            if !nodes.by_path.contains_key(&layer.path) {
                nodes.order.push(layer.path.clone());
            }
            let node = nodes.by_path.entry(layer.path).or_default();
            put_links(&mut node.children, layer.children);
            put_links(&mut node.inherits, layer.inherits);
            for (name, raw) in layer.attributes.into_iter().flatten() {
                node.opps |= name.starts_with(OPPS);
                let known = known_attribute(&name);
                node.foreign |= !known;
                if !known && name != LABEL && name != ADVICE_ORIGIN {
                    continue;
                }
                let mut value = decimal::attributes::value(&name, raw)?;
                drop_nulls(&mut value);
                if value.is_null() {
                    node.attributes.remove(&name);
                } else {
                    project_attribute(&name, &mut value);
                    node.attributes.insert(name, value);
                }
            }
        }
        Ok(nodes)
    }

    /// Attributes and children of a type apply to its instances, unless those have their own.
    fn resolve_types(&mut self) -> Result<()> {
        fn resolve(nodes: &mut Nodes, path: &str, busy: &mut Vec<String>) -> Result<()> {
            let Some(node) = nodes.by_path.get_mut(path) else {
                return Ok(());
            };
            if busy.iter().any(|other| other == path) {
                return Err(invalid(format!("node {path} inherits from itself")));
            }
            let types = std::mem::take(&mut node.inherits);
            busy.push(path.to_owned());
            for target in types.into_values() {
                resolve(nodes, &target, busy)?;
                let Some(kind) = nodes.by_path.get(&target) else {
                    continue;
                };
                let (attributes, children) = (kind.attributes.clone(), kind.children.clone());
                let node = nodes.by_path.get_mut(path).unwrap();
                for (name, value) in attributes {
                    node.attributes.entry(name).or_insert(value);
                }
                for (name, child) in children {
                    node.children.entry(name).or_insert(child);
                }
            }
            busy.pop();
            Ok(())
        }
        let instances: Vec<String> = self
            .order
            .iter()
            .filter(|path| !self.by_path[*path].inherits.is_empty())
            .cloned()
            .collect();
        for path in instances {
            resolve(self, &path, &mut Vec::new())?;
        }
        Ok(())
    }

    fn get(&self, path: &str) -> Option<&Composed> {
        self.by_path.get(path)
    }
}

impl Composed {
    fn text(&self, attribute: &str) -> Option<&str> {
        self.attributes
            .get(attribute)?
            .as_str()
            .filter(|text| !text.trim().is_empty())
    }

    fn is(&self, role: &str) -> bool {
        self.attributes.contains_key(role)
    }
}

pub(super) struct Shared {
    pub envelope: Envelope,
    pub root: String,
    pub report: ProjectOpenReport,
}

#[derive(Default)]
struct Skipped(BTreeMap<SkipReason, (usize, Vec<String>)>);

impl Skipped {
    fn add(&mut self, reason: SkipReason, path: &str) {
        let (count, paths) = self.0.entry(reason).or_default();
        *count += 1;
        if paths.len() < REPORTED_PATHS && !paths.iter().any(|known| known == path) {
            paths.push(path.to_owned());
        }
    }

    fn report(self) -> Vec<SkippedObjects> {
        self.0
            .into_iter()
            .map(|(reason, (count, paths))| SkippedObjects {
                reason,
                count,
                paths,
            })
            .collect()
    }
}

/// Give every object an index: the one it has, and for the others the free ones in file order.
fn indexes(known: &[Option<u64>]) -> Vec<u64> {
    let mut used = HashSet::new();
    if !known.iter().flatten().all(|index| used.insert(*index)) {
        return (0..known.len() as u64).collect();
    }
    let mut free = (0u64..).filter(|index| !used.contains(index));
    known
        .iter()
        .map(|index| index.unwrap_or_else(|| free.next().unwrap()))
        .collect()
}

fn required(value: &Value, fields: &[&str]) -> bool {
    fields.iter().all(|field| value.get(field).is_some())
}

/// Every node of the file that has one of the roles of the pile plan, by role.
struct Roles<'a>(BTreeMap<&'static str, Vec<&'a str>>);

impl<'a> Roles<'a> {
    fn find(nodes: &'a Nodes, types: &HashSet<String>) -> Result<Self> {
        let mut found = BTreeMap::<_, Vec<_>>::new();
        for path in &nodes.order {
            if types.contains(path) {
                continue;
            }
            let node = &nodes.by_path[path];
            let mut roles = ROLES.into_iter().filter(|role| node.is(role));
            let Some(role) = roles.next() else { continue };
            if let Some(other) = roles.next() {
                return Err(invalid(format!(
                    "node {path} has multiple roles: {role} and {other}"
                )));
            }
            found.entry(role).or_default().push(path.as_str());
        }
        Ok(Self(found))
    }

    fn of(&self, role: &str) -> &[&'a str] {
        self.0.get(role).map_or(&[], Vec::as_slice)
    }
}

struct Reader<'a> {
    nodes: &'a Nodes,
    roles: Roles<'a>,
    skipped: Skipped,
}

type RowKey = (String, u64, i64, String, Option<u64>);

struct Advice<'a> {
    path: &'a str,
    rows: Vec<(RowKey, Value)>,
}

impl<'a> Reader<'a> {
    /// A reference to nothing is damage. A reference to an object that is there but was left
    /// out is reported by the caller.
    fn target(&self, owner: &str, reference: &Value, role: &str) -> Result<&'a str> {
        let path = reference
            .as_str()
            .ok_or_else(|| invalid(format!("{owner} has an invalid reference to {role}")))?;
        let (path, node) = self
            .nodes
            .by_path
            .get_key_value(path)
            .ok_or_else(|| invalid(format!("{owner} refers to missing node {path}")))?;
        if role != CPT && !node.is(role) {
            return Err(invalid(format!("{owner} refers to {path}, which is no {role}")));
        }
        Ok(path)
    }

    fn node(&self, path: &str, fallback: impl FnOnce(&Composed) -> String) -> Node {
        let source = &self.nodes.by_path[path];
        let name = source
            .text(NAME)
            .or_else(|| source.text(LABEL))
            .map_or_else(|| fallback(source), str::to_owned);
        let mut node = Node::new(path.to_owned(), &name);
        for (key, value) in &source.attributes {
            if known_attribute(key) && key != NAME {
                node.set(key, value.clone());
            }
        }
        node
    }

    fn load_points(&mut self) -> Vec<Node> {
        let mut kept = Vec::new();
        for path in self.roles.of(LOAD_POINT).to_vec() {
            let value = &self.nodes.by_path[path].attributes[LOAD_POINT];
            if !required(value, &["number", "x", "y"]) {
                self.skipped.add(SkipReason::LoadPointIncomplete, path);
            } else if !required(value, &["fed"]) {
                self.skipped.add(SkipReason::LoadPointWithoutLoad, path);
            } else {
                kept.push(self.node(path, |node| {
                    format!("L{}", node.attributes[LOAD_POINT]["number"])
                }));
            }
        }
        with_input_order(kept)
    }

    fn cpts(&mut self, linked: &HashSet<&str>) -> Vec<Node> {
        let mut complete = Vec::new();
        for path in self.roles.of(CPT).to_vec() {
            if required(&self.nodes.by_path[path].attributes[CPT], &["number", "x", "y"]) {
                complete.push(path);
            } else {
                self.skipped.add(SkipReason::CptWithoutPosition, path);
            }
        }
        // Another application can add its own node for a CPT that this plan already has.
        // The plan keeps its own; a conflict between equals stays an error for the reader.
        let identity = |path: &str, field: &str| {
            self.nodes.by_path[path].attributes[CPT].get(field).map(Value::to_string)
        };
        let own = |field: &str| -> HashSet<String> {
            complete
                .iter()
                .filter(|path| linked.contains(**path))
                .filter_map(|path| identity(path, field))
                .collect()
        };
        let (numbers, sources) = (own("number"), own("sourceId"));
        let (kept, double): (Vec<_>, Vec<_>) = complete.iter().copied().partition(|path| {
            linked.contains(path)
                || !(identity(path, "number").is_some_and(|value| numbers.contains(&value))
                    || identity(path, "sourceId").is_some_and(|value| sources.contains(&value)))
        });
        for path in double {
            self.skipped.add(SkipReason::CptAlreadyInPlan, path);
        }
        with_input_order(
            kept.into_iter()
                .map(|path| {
                    self.node(path, |node| {
                        let cpt = &node.attributes[CPT];
                        cpt["sourceId"]
                            .as_str()
                            .map_or_else(|| format!("CPT {}", cpt["number"]), str::to_owned)
                    })
                })
                .collect(),
        )
    }

    /// The plan of every pile, through its children and what only groups them.
    fn owners(&self) -> Result<HashMap<&'a str, &'a str>> {
        let mut owners = HashMap::new();
        for plan in self.roles.of(PLAN).to_vec() {
            let mut pending = vec![plan];
            let mut seen = HashSet::new();
            while let Some(path) = pending.pop() {
                if !seen.insert(path) {
                    continue;
                }
                let Some((path, node)) = self.nodes.by_path.get_key_value(path) else {
                    return Err(invalid(format!("missing node {path} in pile plan {plan}")));
                };
                if node.is(PILE) {
                    if let Some(other) = owners.insert(path.as_str(), plan) {
                        return Err(invalid(format!(
                            "pile {path} belongs to pile plans {other} and {plan}"
                        )));
                    }
                } else if path == plan || !ROLES.into_iter().any(|role| node.is(role)) {
                    pending.extend(node.children.values().map(String::as_str));
                }
            }
        }
        Ok(owners)
    }

    /// The piles of every plan. The empty key has the piles of a file without a plan.
    fn piles(&mut self, points: &HashSet<String>) -> Result<BTreeMap<String, Vec<Node>>> {
        let owners = self.owners()?;
        let plans = self.roles.of(PLAN).to_vec();
        let mut found = BTreeMap::<(String, String), Vec<&str>>::new();
        for path in self.roles.of(PILE).to_vec() {
            let value = &self.nodes.by_path[path].attributes[PILE];
            if !required(value, &["loadPoint", "pileSize", "tipLevel"]) {
                self.skipped.add(SkipReason::PileIncomplete, path);
                continue;
            }
            let point = self.target(path, &value["loadPoint"], LOAD_POINT)?;
            if !points.contains(point) {
                self.skipped.add(SkipReason::PileWithoutLoadPoint, path);
                continue;
            }
            let plan = match (owners.get(path), plans.as_slice()) {
                (Some(plan), _) => plan,
                (None, []) => "",
                (None, [plan]) => plan,
                (None, _) => {
                    self.skipped.add(SkipReason::PileWithoutPlan, path);
                    continue;
                }
            };
            found
                .entry((plan.to_owned(), point.to_owned()))
                .or_default()
                .push(path);
        }
        let mut piles = BTreeMap::<String, Vec<Node>>::new();
        for ((plan, _), paths) in found {
            if let [path] = paths[..] {
                let mut pile = self.node(path, |node| {
                    let number = node.attributes[PILE]["pileNumber"].as_str();
                    number.unwrap_or("Paal").to_owned()
                });
                // The pile plan writes piles only. What the model calls the element stays there.
                pile.set(CLASS, class("IfcPile"));
                piles.entry(plan).or_default().push(pile);
            } else {
                for path in paths {
                    self.skipped.add(SkipReason::SeveralPilesOnLoadPoint, path);
                }
            }
        }
        Ok(piles)
    }

    fn advice(&mut self, cpts: &HashSet<String>) -> Result<Vec<Advice<'a>>> {
        let mut found = Vec::new();
        for path in self.roles.of(ADVICE).to_vec() {
            let value = &self.nodes.by_path[path].attributes[ADVICE];
            let mut keys = HashSet::new();
            let mut rows = Vec::new();
            for row in items(&value["entries"]) {
                let cpt = match row.get("cpt") {
                    Some(reference) => {
                        let cpt = self.target(path, reference, CPT)?;
                        if !cpts.contains(cpt) {
                            self.skipped.add(SkipReason::AdviceRowWithoutCpt, cpt);
                            continue;
                        }
                        cpt.to_owned()
                    }
                    None => row["legacyCptNumber"].to_string(),
                };
                let key: RowKey = (
                    cpt,
                    row["pileSize"].as_u64().unwrap_or_default(),
                    decimal::read(&row["tipLevel"])?,
                    row["direction"].as_str().unwrap_or_default().to_owned(),
                    row["pileCount"].as_u64(),
                );
                if !keys.insert(key.clone()) {
                    return Err(invalid(format!(
                        "advice {path} has several values for CPT {}, pile size {} and tip level {}",
                        key.0,
                        key.1,
                        decimal::metres(key.2)
                    )));
                }
                rows.push((key, row.clone()));
            }
            found.push(Advice { path, rows });
        }
        Ok(found)
    }
}

fn with_input_order(mut nodes: Vec<Node>) -> Vec<Node> {
    let known: Vec<_> = nodes.iter().map(|node| node.get(ORDER).as_u64()).collect();
    for (node, index) in nodes.iter_mut().zip(indexes(&known)) {
        node.set(ORDER, json!(index));
    }
    nodes
}

fn links<'a>(nodes: impl IntoIterator<Item = &'a Node>) -> BTreeMap<String, String> {
    nodes
        .into_iter()
        .enumerate()
        .map(|(index, node)| (format!("n{index}"), node.path.clone()))
        .collect()
}

fn overlaps(advice: &[Advice<'_>]) -> Vec<BTreeSet<usize>> {
    let mut owners = BTreeMap::<&RowKey, Vec<usize>>::new();
    for (index, item) in advice.iter().enumerate() {
        for (key, _) in &item.rows {
            owners.entry(key).or_default().push(index);
        }
    }
    let mut found = vec![BTreeSet::new(); advice.len()];
    for owners in owners.values().filter(|owners| owners.len() > 1) {
        for index in owners {
            found[*index].extend(owners.iter().filter(|other| *other != index));
        }
    }
    found
}

impl<'a> Source<'a> {
    pub fn parse(input: &'a str) -> Result<Self> {
        Ok(serde_json::from_str(input.trim_start_matches('\u{feff}'))?)
    }

    pub fn header(&self) -> Header {
        self.header.clone()
    }

    /// Whether the file itself is a project of this application.
    pub fn is_own_project(&self) -> bool {
        self.data.iter().any(|node| {
            node.path == self.header.id
                && node
                    .attributes
                    .as_ref()
                    .is_some_and(|attributes| attributes.contains_key(DOCUMENT))
        })
    }
}

/// `None` when the file says nothing about a pile plan: that is a valid project too.
pub(super) fn read(source: Source, choice: Option<&BTreeSet<String>>) -> Result<Option<Shared>> {
    let header = source.header;
    if header.ifcx_version != IFCX_VERSION {
        return Err(invalid(format!(
            "unsupported IFCX version {:?}",
            header.ifcx_version
        )));
    }
    if header.id.trim().is_empty() {
        return Err(invalid("the IFCX header has no id"));
    }
    if source
        .data
        .iter()
        .all(|node| node.attributes.as_ref().is_none_or(BTreeMap::is_empty))
    {
        return Err(invalid("the IFCX file has no data"));
    }
    let mut nodes = Nodes::compose(source.data)?;
    let types: HashSet<String> = nodes
        .by_path
        .values()
        .flat_map(|node| node.inherits.values().cloned())
        .collect();
    nodes.resolve_types()?;
    let roles = Roles::find(&nodes, &types)?;

    let documents = roles.of(DOCUMENT);
    if documents.len() > 1 {
        return Err(invalid(format!(
            "the file has several pile plan projects: {}",
            documents.join(", ")
        )));
    }
    let document = documents.first().copied();
    if document.is_none() {
        // Settings without their project are a damaged pile plan, not a file of someone else.
        let stray = nodes.order.iter().find(|path| {
            let node = &nodes.by_path[*path];
            node.opps && !ROLES.into_iter().any(|role| node.is(role))
        });
        if let Some(path) = stray {
            return Err(invalid(format!("node {path} has pile plan settings without a pile plan")));
        }
    }
    if roles.0.is_empty() {
        return Ok(None);
    }
    if let Some(units) = nodes
        .order
        .iter()
        .filter_map(|path| nodes.by_path[path].attributes.get(UNITS))
        .find(|units| {
            [("coordinates", "mm"), ("force", "kN"), ("pileSize", "mm"), ("levels", "m")]
                .iter()
                .any(|(field, unit)| units.get(field).is_some_and(|value| value != unit))
        })
    {
        return Err(invalid(format!(
            "unsupported project units {units}: expected mm, kN, mm and m"
        )));
    }

    let root_path = match document {
        Some(path) if Uuid::parse_str(path).is_ok_and(|uuid| uuid.to_string() == path) => {
            path.to_owned()
        }
        Some(path) => return Err(invalid(format!("project path {path} is not a UUID"))),
        None => shared_root(&header.id).to_string(),
    };
    let designs = roles.of(DESIGN);
    let design = document
        .and_then(|path| {
            let children = &nodes.by_path[path].children;
            designs
                .iter()
                .copied()
                .find(|design| children.values().any(|child| child == design))
        })
        .or(match designs {
            [design] => Some(*design),
            _ => None,
        });
    let linked: HashSet<&str> = design
        .into_iter()
        .flat_map(|path| nodes.by_path[path].children.values())
        .map(String::as_str)
        .collect();

    let mut reader = Reader {
        nodes: &nodes,
        roles,
        skipped: Skipped::default(),
    };
    let points = reader.load_points();
    let cpts = reader.cpts(&linked);
    let paths = |nodes: &[Node]| nodes.iter().map(|node| node.path.clone()).collect();
    let point_paths: HashSet<String> = paths(&points);
    let cpt_paths: HashSet<String> = paths(&cpts);
    let mut piles = reader.piles(&point_paths)?;
    let advice = reader.advice(&cpt_paths)?;

    // The links of the foundation say which advice the plan uses. Without them every advice
    // counts that no other one contradicts; the user chooses between the rest.
    let conflicts = overlaps(&advice);
    let recorded = document.is_some() && advice.iter().any(|item| linked.contains(item.path));
    let used: Vec<bool> = advice
        .iter()
        .zip(&conflicts)
        .map(|(item, conflicts)| match choice {
            Some(choice) => choice.contains(item.path),
            None if recorded => linked.contains(item.path),
            None => conflicts.is_empty(),
        })
        .collect();
    let mut advice_nodes = Vec::new();
    let mut rows = Vec::new();
    for ((item, used), conflicts) in advice.iter().zip(&used).zip(&conflicts) {
        let node = &nodes.by_path[item.path];
        let origin = node.attributes.get(ADVICE_ORIGIN);
        let origin = |field: &str| Some(origin?.get(field)?.as_str()?.to_owned());
        let shape = reader.node(item.path, |_| "Funderingsadvies".into());
        rows.push(SharedAdvice {
            path: item.path.into(),
            name: shape.get(NAME).as_str().unwrap_or_default().into(),
            // The calculation is a node with a name of its own.
            calculation: origin("calculation").map(|path| {
                let calculation = nodes.get(&path);
                calculation
                    .and_then(|node| node.text(NAME).or_else(|| node.text(LABEL)))
                    .map_or(path.clone(), str::to_owned)
            }),
            pile_type: origin("pileType"),
            standard: origin("standard"),
            pile_sizes_mm: item
                .rows
                .iter()
                .filter_map(|(key, _)| u32::try_from(key.1).ok())
                .collect::<BTreeSet<_>>()
                .into_iter()
                .collect(),
            rows: item.rows.len(),
            used: *used,
            overlaps: conflicts.iter().map(|index| advice[*index].path.into()).collect(),
        });
        if *used {
            advice_nodes.push((shape, item.rows.clone()));
        }
    }
    let known: Vec<_> = advice_nodes
        .iter()
        .flat_map(|(_, rows)| rows.iter().map(|(_, row)| row["order"].as_u64()))
        .collect();
    let unique: HashSet<_> = known.iter().collect();
    if unique.len() != known.len() {
        // Every advice counts from zero: keep its order, one advice after the other.
        let mut next = 0u64..;
        for (_, rows) in &mut advice_nodes {
            rows.sort_by_key(|(_, row)| row["order"].as_u64());
            for (_, row) in rows {
                row["order"] = json!(next.next());
            }
        }
    }
    let advice_nodes: Vec<Node> = advice_nodes
        .into_iter()
        .map(|(mut node, rows)| {
            let rows: Vec<_> = rows.into_iter().map(|(_, row)| row).collect();
            node.attributes[ADVICE]["entries"] = json!(rows);
            node
        })
        .collect();

    let mut plans: Vec<Node> = reader
        .roles
        .of(PLAN)
        .iter()
        .map(|path| {
            let mut node = reader.node(path, |_| "Palenplan".into());
            if node.get(PLAN).get("variantId").is_none() {
                node.set(PLAN, json!({ "variantId": path }));
            }
            node
        })
        .collect();
    if plans.is_empty() {
        let root = Uuid::parse_str(&root_path).unwrap();
        let path = Uuid::new_v5(&root, b"plan:pile-plan-1").to_string();
        let mut plan = Node::new(path.clone(), "Pile plan 1");
        plan.set(PLAN, json!({"variantId": "pile-plan-1"}));
        plans.push(plan);
        if let Some(found) = piles.remove("") {
            piles.insert(path, found);
        }
    }
    let known: Vec<_> = plans
        .iter()
        .map(|plan| plan.get(PLAN_SETTINGS)["order"].as_u64())
        .collect();
    let mut pile_count = 0;
    for (plan, index) in plans.iter_mut().zip(indexes(&known)) {
        let piles = piles.get(&plan.path).map_or(&[][..], Vec::as_slice);
        pile_count += piles.len();
        plan.children = links(piles);
        if !plan.is(PLAN_SETTINGS) {
            let settings = plan_settings(index, piles, &advice_nodes)?;
            plan.set(PLAN_SETTINGS, settings);
        } else {
            plan.attributes[PLAN_SETTINGS]["order"] = json!(index);
        }
    }

    let mut foundation = match design {
        Some(path) => reader.node(path, |_| "Fundering".into()),
        None => {
            let root = Uuid::parse_str(&root_path).unwrap();
            let path = Uuid::new_v5(&root, b"foundation").to_string();
            let mut node = Node::new(path, "Fundering");
            node.set(DESIGN, json!({}));
            node
        }
    };
    let active = foundation.get(PLAN_VIEW)["plan"].as_str();
    if !plans.iter().any(|plan| active == Some(plan.path.as_str())) {
        let mut view = if foundation.is(PLAN_VIEW) {
            foundation.get(PLAN_VIEW).clone()
        } else {
            write_shape(serde_json::to_value(crate::project::ProjectViewerSettings::default())?)?
        };
        let first = plans
            .iter()
            .min_by_key(|plan| plan.get(PLAN_SETTINGS)["order"].as_u64())
            .unwrap();
        view["plan"] = json!(first.path);
        foundation.set(PLAN_VIEW, view);
    }

    let mut nodes_of_plan: Vec<Node> = Vec::new();
    nodes_of_plan.extend(cpts);
    nodes_of_plan.extend(points);
    nodes_of_plan.extend(advice_nodes);
    nodes_of_plan.extend(plans);
    let sources = {
        let mut wanted = BTreeSet::new();
        for node in nodes_of_plan.iter().chain([&foundation]) {
            node.attributes.values().for_each(|value| strings(value, &mut wanted));
        }
        reader
            .roles
            .of(SOURCE)
            .iter()
            .filter(|path| wanted.contains(**path) || linked.contains(**path))
            .map(|path| reader.node(path, |node| {
                node.attributes[SOURCE]["fileName"].as_str().unwrap_or("Bron").into()
            }))
            .collect::<Vec<_>>()
    };
    nodes_of_plan.extend(sources);
    foundation.children = links(&nodes_of_plan);
    let root = project_node(&nodes, document, &root_path, &header, &foundation);

    let report = ProjectOpenReport {
        load_points: point_paths.len(),
        cpts: cpt_paths.len(),
        pile_plans: reader.roles.of(PLAN).len(),
        planned_piles: pile_count,
        advice_rows: rows.iter().filter(|item| item.used).map(|item| item.rows).sum(),
        model_piles: nodes
            .order
            .iter()
            .filter(|path| !types.contains(*path))
            .map(|path| &nodes.by_path[path])
            .filter(|node| {
                !node.is(PILE)
                    && node.attributes.get(CLASS).is_some_and(|class| class["code"] == "IfcPile")
            })
            .count(),
        skipped: reader.skipped.report(),
        advice_choice_required: choice.is_none() && !recorded && rows.len() > 1,
        advice: rows,
    };
    let mut data = vec![root, foundation];
    data.extend(nodes_of_plan);
    data.extend(piles.into_values().flatten());
    let declares_schema = header.openaec_schema.is_some();
    Ok(Some(Shared {
        envelope: Envelope::new(header.id, header.author, header.timestamp, declares_schema, data),
        root: root_path,
        report,
    }))
}

fn strings(value: &Value, into: &mut BTreeSet<String>) {
    match value {
        Value::String(text) => {
            into.insert(text.clone());
        }
        Value::Array(items) => items.iter().for_each(|item| strings(item, into)),
        Value::Object(fields) => fields.values().for_each(|item| strings(item, into)),
        _ => {}
    }
}

/// The sizes and levels that the piles and the advice use are the ones a user can choose.
fn plan_settings(index: u64, piles: &[Node], advice: &[Node]) -> Result<Value> {
    let rows = advice.iter().flat_map(|node| items(&node.get(ADVICE)["entries"]));
    let mut sizes = BTreeSet::new();
    let mut levels = BTreeSet::new();
    for value in piles.iter().map(|pile| pile.get(PILE)).chain(rows) {
        sizes.extend(value["pileSize"].as_u64());
        levels.insert(decimal::read(&value["tipLevel"])?);
    }
    let levels: Vec<_> = levels.into_iter().rev().map(decimal::write).collect();
    Ok(json!({"order": index, "activePileSizes": sizes, "activeTipLevels": levels, "lockedLoadPoints": []}))
}

/// The project node of the file, or one that has only what the file says about the project.
fn project_node(
    nodes: &Nodes,
    document: Option<&str>,
    path: &str,
    header: &Header,
    foundation: &Node,
) -> Node {
    let everywhere = |key: &str| {
        nodes
            .order
            .iter()
            .find_map(|path| nodes.by_path[path].attributes.get(key))
            .cloned()
    };
    let project = document.and_then(|path| nodes.get(path)).or_else(|| {
        let all = || nodes.order.iter().map(|path| &nodes.by_path[path]);
        all()
            .find(|node| node.attributes.get(CLASS).is_some_and(|class| class["code"] == "IfcProject"))
            .or_else(|| all().find(|node| node.is(METADATA)))
    });
    let name = project
        .and_then(|node| node.text(NAME).or_else(|| node.text(LABEL)))
        .unwrap_or(&header.id);
    let mut root = Node::new(path.to_owned(), name);
    if let (Some(_), Some(project)) = (document, project) {
        for (key, value) in &project.attributes {
            if known_attribute(key) && key != NAME {
                root.set(key, value.clone());
            }
        }
    } else {
        root.set(CLASS, class("IfcProject"));
        root.set(DOCUMENT, json!({"format": "IFCPP"}));
        if let Some(metadata) = project.and_then(|node| node.attributes.get(METADATA)) {
            root.set(METADATA, metadata.clone());
        }
    }
    let costs = root.get(UNITS)["costs"]
        .as_str()
        .map(str::to_owned)
        .or_else(|| Some(everywhere(UNITS)?["costs"].as_str()?.to_owned()))
        .unwrap_or_else(|| "EUR".into());
    root.set(UNITS, json!({"coordinates":"mm","force":"kN","pileSize":"mm","levels":"m","costs":costs}));
    root.children = links([foundation]);
    root
}

/// What an opened file has for each path, to tell what this application would add to it.
#[derive(Default)]
pub(super) struct Outline(HashMap<String, OutlineNode>);

#[derive(Default)]
pub(super) struct OutlineNode {
    /// Where the path comes first in the file.
    pub place: usize,
    pub children: BTreeMap<String, String>,
    pub attributes: HashSet<String>,
    pub name: Option<String>,
    /// Something of another application would be left without this node.
    pub foreign: bool,
}

impl Outline {
    pub fn read(opened: &str) -> Result<Self> {
        let source = Source::parse(opened)?;
        let mut nodes = HashMap::<String, OutlineNode>::new();
        for (place, layer) in source.data.into_iter().enumerate() {
            let node = nodes.entry(layer.path).or_insert_with(|| OutlineNode {
                place,
                ..OutlineNode::default()
            });
            put_links(&mut node.children, layer.children);
            node.foreign |= layer.inherits.is_some();
            for (name, raw) in layer.attributes.into_iter().flatten() {
                node.foreign |= !known_attribute(&name);
                if name == NAME {
                    node.name = serde_json::from_str(raw.get()).unwrap_or_default();
                }
                if raw.get() == "null" {
                    node.attributes.remove(&name);
                } else {
                    node.attributes.insert(name);
                }
            }
        }
        let used: HashSet<String> = nodes
            .values()
            .filter(|node| !ROLES.into_iter().any(|role| node.attributes.contains(role)))
            .flat_map(|node| node.children.values().cloned())
            .collect();
        for path in used {
            if let Some(node) = nodes.get_mut(&path) {
                node.foreign = true;
            }
        }
        Ok(Self(nodes))
    }

    pub fn get(&self, path: &str) -> Option<&OutlineNode> {
        self.0.get(path)
    }
}
