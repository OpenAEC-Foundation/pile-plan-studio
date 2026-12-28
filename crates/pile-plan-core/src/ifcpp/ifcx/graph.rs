use std::collections::{BTreeMap, BTreeSet};
use std::sync::OnceLock;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use uuid::Uuid;

use super::{invalid, Result};

pub(super) const NAME: &str = "bsi::ifc::prop::Name";
pub(super) const CLASS: &str = "bsi::ifc::class";
pub(super) const DOCUMENT: &str = "openaec::opps::document";
pub(super) const DESIGN: &str = "openaec::foundation::design";
pub(super) const LOAD_POINT: &str = "openaec::foundation::loadPoint";
pub(super) const CPT: &str = "openaec::cpt";
pub(super) const PLAN: &str = "openaec::foundation::pilePlan";
pub(super) const PILE: &str = "openaec::foundation::pile";
pub(super) const ADVICE: &str = "openaec::foundation::bearingAdvice";
pub(super) const SOURCE: &str = "openaec::source::document";
pub(super) const EMBEDDED: &str = "openaec::source::embeddedFile";
pub(super) const EXTERNAL: &str = "openaec::source::externalReferences";
pub(super) const UNITS: &str = "openaec::project::units";
pub(super) const METADATA: &str = "openaec::project::metadata";
pub(super) const SELECTION: &str = "openaec::foundation::cptSelection";
pub(super) const ORDER: &str = "openaec::opps::inputOrder";

/// A node is one of these for the pile plan.
pub(super) const ROLES: [&str; 8] = [
    DOCUMENT, DESIGN, LOAD_POINT, CPT, PLAN, PILE, ADVICE, SOURCE,
];

const PROFILE: &str = include_str!("../../../../../schemas/ifcpp/ifcpp-profile-1.0.0.ifcx");
pub(super) const IFCX_VERSION: &str = "ifcx_alpha";
/// Release of the shared OpenAEC schema that a saved project imports.
const SCHEMA_VERSION: &str =
    include_str!("../../../../../schemas/ifcpp/openaec-schema-version.txt");
const SCHEMA_RELEASES: &str =
    "https://github.com/OpenAEC-Foundation/ifcx-schema/releases/download/v";
const SCHEMA_FILE: &str = "/openaec.ifcx";

#[derive(Deserialize, Serialize)]
pub(super) struct Envelope {
    pub header: Header,
    pub imports: Vec<Import>,
    pub schemas: Map<String, Value>,
    pub data: Vec<Node>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Header {
    pub id: String,
    pub ifcx_version: String,
    /// The version of the data belongs to whoever made the file. Only our own is checked.
    #[serde(default)]
    pub data_version: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub timestamp: String,
    /// Older place for the schema version. The import takes precedence.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub openaec_schema: Option<Value>,
}

#[derive(Deserialize, Serialize)]
pub(super) struct Import {
    pub uri: String,
}

#[derive(Clone, Deserialize, Serialize)]
pub(super) struct Node {
    pub path: String,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub children: BTreeMap<String, String>,
    #[serde(default, with = "super::decimal::attributes")]
    pub attributes: Map<String, Value>,
}

impl Node {
    pub fn new(path: String, name: &str) -> Self {
        let mut node = Self {
            path,
            children: BTreeMap::new(),
            attributes: Map::new(),
        };
        node.set(NAME, Value::from(name));
        node
    }

    pub fn set(&mut self, key: &str, value: Value) {
        if !value.is_null() {
            self.attributes.insert(key.to_owned(), value);
        }
    }

    pub fn set_opps(&mut self, key: &str, value: Value) {
        self.set(&format!("openaec::opps::{key}"), value);
    }

    pub fn get(&self, key: &str) -> &Value {
        self.attributes.get(key).unwrap_or(&Value::Null)
    }

    pub fn is(&self, key: &str) -> bool {
        self.attributes.contains_key(key)
    }

    pub fn opps(&self, key: &str) -> &Value {
        self.get(&format!("openaec::opps::{key}"))
    }

    pub fn add_child(&mut self, name: &str, child: &Self) {
        let key: String = name
            .chars()
            .map(|c| {
                if c.is_alphanumeric() || c == '-' {
                    c
                } else {
                    '_'
                }
            })
            .collect();
        let key = if key.is_empty() {
            "Item".to_owned()
        } else {
            key
        };
        let unique = if self.children.contains_key(&key) {
            (2..)
                .map(|suffix| format!("{key}_{suffix}"))
                .find(|candidate| !self.children.contains_key(candidate))
                .unwrap()
        } else {
            key
        };
        self.children.insert(unique, child.path.clone());
    }

    fn roles(&self) -> impl Iterator<Item = &'static str> + '_ {
        ROLES.into_iter().filter(|key| self.attributes.contains_key(*key))
    }

    pub fn role(&self) -> Result<&'static str> {
        let mut roles = self.roles();
        let role = roles
            .next()
            .ok_or_else(|| invalid(format!("node {} has no role", self.path)))?;
        if roles.next().is_some() {
            return Err(invalid(format!("node {} has multiple roles", self.path)));
        }
        Ok(role)
    }
}

#[derive(Deserialize)]
struct Profile {
    header: Header,
    schemas: BTreeMap<String, AttributeSchema>,
}

#[derive(Deserialize)]
struct AttributeSchema {
    value: Schema,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Schema {
    data_type: String,
    #[serde(default)]
    optional: bool,
    object_restrictions: Option<ObjectRestrictions>,
    array_restrictions: Option<ArrayRestrictions>,
    enum_restrictions: Option<EnumRestrictions>,
}

#[derive(Deserialize)]
struct ObjectRestrictions {
    values: BTreeMap<String, Schema>,
}

#[derive(Deserialize)]
struct ArrayRestrictions {
    value: Box<Schema>,
}

#[derive(Deserialize)]
struct EnumRestrictions {
    options: Vec<String>,
}

impl Schema {
    // Unknown fields belong to the source text. Never feed them through the
    // camelCase -> snake_case conversion, where they could shadow a known key.
    fn project(&self, value: &mut Value) {
        if let (Some(fields), Some(object)) = (&self.object_restrictions, value.as_object_mut()) {
            object.retain(|key, child| {
                if let Some(schema) = fields.values.get(key) {
                    schema.project(child);
                    true
                } else {
                    false
                }
            });
        }
        if let (Some(items), Some(array)) = (&self.array_restrictions, value.as_array_mut()) {
            for item in array {
                items.value.project(item);
            }
        }
    }

    fn validate(&self, value: &Value, path: &str, graph: &Graph<'_>) -> Result<()> {
        let valid = match self.data_type.as_str() {
            "Object" => {
                let object = value
                    .as_object()
                    .ok_or_else(|| invalid(format!("{path} must be an object")))?;
                let fields = &self.object_restrictions.as_ref().unwrap().values;
                for (key, schema) in fields {
                    match object.get(key) {
                        Some(value) => schema.validate(value, &format!("{path}.{key}"), graph)?,
                        None if !schema.optional => {
                            return Err(invalid(format!("{path}.{key} is required")))
                        }
                        None => {}
                    }
                }
                object.keys().all(|key| fields.contains_key(key))
            }
            "Array" => {
                let items = value
                    .as_array()
                    .ok_or_else(|| invalid(format!("{path} must be an array")))?;
                let schema = &self.array_restrictions.as_ref().unwrap().value;
                for (index, item) in items.iter().enumerate() {
                    schema.validate(item, &format!("{path}[{index}]"), graph)?;
                }
                true
            }
            "Reference" => value
                .as_str()
                .is_some_and(|reference| graph.nodes.contains_key(reference)),
            "Enum" => value.as_str().is_some_and(|s| {
                self.enum_restrictions
                    .as_ref()
                    .unwrap()
                    .options
                    .iter()
                    .any(|option| s == option)
            }),
            "Integer" => value.is_i64() || value.is_u64(),
            // Decimal tip levels must reach the mapper as their original token.
            // Other reals are checked by their typed project fields.
            "Real" => value.is_number() || super::decimal::token(value).is_some(),
            "String" => value.is_string(),
            "Boolean" => value.is_boolean(),
            _ => false,
        };
        if valid {
            Ok(())
        } else {
            Err(invalid(format!("invalid {} at {path}", self.data_type)))
        }
    }
}

fn profile() -> &'static Profile {
    static PROFILE_SCHEMA: OnceLock<Profile> = OnceLock::new();
    PROFILE_SCHEMA
        .get_or_init(|| serde_json::from_str(PROFILE).expect("the bundled IFCX profile is valid"))
}

pub(super) fn known_attribute(name: &str) -> bool {
    profile().schemas.contains_key(name)
}

/// Leave only the fields that the profile knows. The others stay in the text of the file.
pub(super) fn project_attribute(name: &str, value: &mut Value) {
    if let Some(schema) = profile().schemas.get(name) {
        schema.value.project(value);
    }
}

impl Envelope {
    /// Whether another application put objects for a pile plan next to the tree of this one,
    /// or a layer of its own over them.
    pub fn has_loose_objects(&self) -> bool {
        let nodes: BTreeMap<&str, &Node> =
            self.data.iter().map(|node| (node.path.as_str(), node)).collect();
        let mut seen = BTreeSet::new();
        let mut pending = vec![self.header.id.as_str()];
        while let Some(path) = pending.pop() {
            if seen.insert(path) {
                let children = nodes.get(path).into_iter().flat_map(|node| node.children.values());
                pending.extend(children.map(String::as_str));
            }
        }
        nodes.len() != self.data.len()
            || nodes.keys().any(|path| !seen.contains(path) || Uuid::parse_str(path).is_err())
    }

    pub fn check_version(&self) -> Result<()> {
        if self.header.ifcx_version != IFCX_VERSION
            || self.header.data_version != profile().header.data_version
            || self.imports.len() != 1
            || !supported_import(&self.imports[0].uri)
            || !self.schemas.is_empty()
        {
            return Err(invalid("unsupported IFCX envelope or IFCPP profile"));
        }
        Ok(())
    }

    // Validate only the pile-plan tree. Other contributions, including repeated
    // paths, stay in the original document passed to ifcx-save.
    pub fn project(&mut self) -> Result<()> {
        let mut foreign = BTreeSet::new();
        let mut owned = BTreeSet::new();
        for node in &mut self.data {
            if node.path.trim().is_empty() {
                return Err(invalid("empty IFCX path"));
            }
            if node.roles().next().is_none() {
                foreign.insert(node.path.clone());
                continue;
            }
            node.role()?;
            owned.insert(node.path.clone());
            node.attributes.retain(|key, value| {
                if let Some(schema) = profile().schemas.get(key) {
                    schema.value.project(value);
                    true
                } else {
                    false
                }
            });
        }
        self.data.retain(|node| node.roles().next().is_some());
        for node in &mut self.data {
            node.children.retain(|_, path| owned.contains(path) || !foreign.contains(path));
        }
        self.imports.retain(|import| supported_import(&import.uri));
        self.schemas.clear();
        Ok(())
    }

    pub fn new(
        id: String,
        author: String,
        timestamp: String,
        declares_schema: bool,
        data: Vec<Node>,
    ) -> Self {
        let version = SCHEMA_VERSION.trim();
        Self {
            header: Header {
                id,
                ifcx_version: IFCX_VERSION.into(),
                data_version: profile().header.data_version.clone(),
                author,
                timestamp,
                openaec_schema: declares_schema.then(|| version.into()),
            },
            imports: vec![Import {
                uri: format!("{SCHEMA_RELEASES}{version}{SCHEMA_FILE}"),
            }],
            schemas: Map::new(),
            data,
        }
    }
}

/// Older projects import the bundled profile, later ones a release of the shared schema.
/// Validation against the bundled profile applies to both.
pub(super) fn supported_import(uri: &str) -> bool {
    uri == profile().header.id
        || uri
            .strip_prefix(SCHEMA_RELEASES)
            .and_then(|rest| rest.strip_suffix(SCHEMA_FILE))
            .is_some_and(|version| {
                version.split('.').count() == 3
                    && version.split('.').all(|part| part.parse::<u32>().is_ok())
            })
}

// A shared file already has an identity. Derive a stable document path
// without taking an existing path or replacing the file's header.
pub(super) fn shared_root(file_id: &str) -> Uuid {
    Uuid::new_v5(
        &Uuid::NAMESPACE_URL,
        format!("openaec::opps::document:{file_id}").as_bytes(),
    )
}

pub(super) struct Graph<'a> {
    nodes: BTreeMap<&'a str, &'a Node>,
    pub root: &'a Node,
    pub foundation: &'a Node,
}

impl<'a> Graph<'a> {
    /// `shared` is the project node in a file that also belongs to others. Paths there are
    /// those of the application that made the object.
    pub fn new(envelope: &'a Envelope, shared: Option<&str>) -> Result<Self> {
        let profile = profile();
        envelope.check_version()?;

        let mut nodes = BTreeMap::new();
        for node in &envelope.data {
            let valid_uuid =
                Uuid::parse_str(&node.path).is_ok_and(|uuid| uuid.to_string() == node.path);
            if !(valid_uuid || shared.is_some()) || nodes.insert(node.path.as_str(), node).is_some() {
                return Err(invalid(format!(
                    "invalid or duplicate node path {}",
                    node.path
                )));
            }
        }
        let lookup = |path: &str| {
            nodes
                .get(path)
                .copied()
                .ok_or_else(|| invalid(format!("missing node {path}")))
        };
        let root = lookup(shared.unwrap_or(&envelope.header.id))?;
        if root.role()? != DOCUMENT || root.children.len() != 1 {
            return Err(invalid("expected a project with one foundation"));
        }
        let foundation = lookup(root.children.values().next().unwrap())?;
        if foundation.role()? != DESIGN {
            return Err(invalid("expected a foundation under the project"));
        }
        let graph = Self {
            nodes,
            root,
            foundation,
        };

        // Structural ownership is a tree. Other relationships are validated as references.
        let mut pending = vec![root];
        let mut visited = BTreeSet::new();
        while let Some(node) = pending.pop() {
            if !visited.insert(node.path.as_str()) {
                return Err(invalid(format!(
                    "multiple structural owners for {}",
                    node.path
                )));
            }
            let role = node.role()?;
            let allowed: &[_] = match role {
                DOCUMENT => &[DESIGN],
                DESIGN => &[LOAD_POINT, CPT, PLAN, ADVICE, SOURCE],
                PLAN => &[PILE],
                _ => &[],
            };
            for child in node.children.values() {
                let target = graph.lookup(child)?;
                if !allowed.contains(&target.role()?) {
                    return Err(invalid(format!("invalid child {child} of {}", node.path)));
                }
                pending.push(target);
            }
            for (key, value) in &node.attributes {
                let schema = profile
                    .schemas
                    .get(key)
                    .ok_or_else(|| invalid(format!("unknown attribute {key}")))?;
                schema.value.validate(value, key, &graph)?;
            }
        }
        if visited.len() != graph.nodes.len() {
            return Err(invalid("unreachable IFCX nodes"));
        }
        Ok(graph)
    }

    fn lookup(&self, path: &str) -> Result<&'a Node> {
        self.nodes
            .get(path)
            .copied()
            .ok_or_else(|| invalid(format!("missing node {path}")))
    }

    pub fn target(&self, reference: &Value, role: &str) -> Result<&'a Node> {
        let path = reference
            .as_str()
            .ok_or_else(|| invalid(format!("expected reference to {role}")))?;
        let node = self.lookup(path)?;
        if node.role()? != role {
            return Err(invalid(format!("{path} must refer to {role}")));
        }
        Ok(node)
    }

    pub fn children<'b>(
        &'b self,
        node: &'b Node,
        role: &'b str,
    ) -> impl Iterator<Item = &'a Node> + 'b {
        node.children
            .values()
            .filter_map(|path| self.nodes.get(path.as_str()).copied())
            .filter(move |node| node.attributes.contains_key(role))
    }
}
