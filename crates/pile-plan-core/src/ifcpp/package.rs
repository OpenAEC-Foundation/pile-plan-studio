//! Read an experimental IFCX section package as one JSON project.
//!
//! The package has no writer that keeps its layers, tables and checksums, so the result is
//! a new document: the application never saves over the package itself.
use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write;

use serde::{Deserialize, Serialize};
use serde_json::{value::RawValue, Value};

use super::{IfcppError, ProjectDocumentError};

/// The project of a package, and the layers that one JSON document no longer tells apart.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct ProjectPackage {
    pub text: String,
    pub layers: Vec<String>,
}

#[derive(Deserialize)]
struct Document<'a> {
    #[serde(borrow)]
    header: &'a RawValue,
    #[serde(default)]
    imports: Vec<Value>,
    #[serde(borrow, default)]
    schemas: BTreeMap<String, &'a RawValue>,
    #[serde(borrow, default)]
    data: Vec<&'a RawValue>,
}

#[derive(Deserialize)]
struct NodeAttributes {
    #[serde(default)]
    attributes: BTreeMap<String, serde::de::IgnoredAny>,
}

/// A package is a ZIP file. The extension does not tell it apart from a JSON project.
pub fn is_project_package(input: &[u8]) -> bool {
    input.starts_with(b"PK\x03\x04")
}

pub fn read_project_package(input: &[u8]) -> Result<ProjectPackage, ProjectDocumentError> {
    let package = ifcx_storage::open(input).map_err(|error| {
        ProjectDocumentError::InvalidPackage {
            message: error.to_string(),
        }
    })?;
    join(&package).map_err(|error| ProjectDocumentError::from(IfcppError::Json(error)))
}

/// The layers go from weak to strong, and in one document the last value of a path counts:
/// the same composition. The text of every node stays as the package has it.
fn join(package: &ifcx_storage::Package) -> serde_json::Result<ProjectPackage> {
    let documents = package
        .layers
        .iter()
        .map(|layer| Ok((layer.id.as_str(), serde_json::from_str(&layer.document)?)))
        .collect::<serde_json::Result<Vec<(&str, Document)>>>()?;
    let embedded = package
        .schemas
        .iter()
        .map(|schema| {
            // A schema document has no data, and its header is of no use here.
            Ok(serde_json::from_str::<Document>(&schema.document)?.schemas)
        })
        .collect::<serde_json::Result<Vec<_>>>()?;

    let mut used = BTreeSet::new();
    for node in documents.iter().flat_map(|(_, document)| &document.data) {
        used.extend(serde_json::from_str::<NodeAttributes>(node.get())?.attributes.into_keys());
    }
    // A schema inside the package cannot be found from outside it: its definitions move along.
    let mut schemas = BTreeMap::new();
    for definitions in &embedded {
        for (name, definition) in definitions {
            if used.contains(name) {
                schemas.entry(name.as_str()).or_insert(*definition);
            }
        }
    }
    let mut imports: Vec<&Value> = Vec::new();
    for import in documents.iter().flat_map(|(_, document)| &document.imports) {
        let inside = package.schemas.iter().any(|schema| import["uri"] == schema.id.as_str());
        if !inside && !imports.contains(&import) {
            imports.push(import);
        }
    }
    let header = documents
        .iter()
        .find(|(id, _)| *id == package.entrypoint)
        .map_or("{}", |(_, document)| document.header.get());

    let mut text = String::new();
    let _ = write!(
        text,
        "{{\n\"header\": {header},\n\"imports\": {},\n\"schemas\": {},\n\"data\": [",
        serde_json::to_string(&imports)?,
        serde_json::to_string(&schemas)?
    );
    let nodes = documents.iter().flat_map(|(_, document)| &document.data);
    for (index, node) in nodes.enumerate() {
        text.push_str(if index == 0 { "\n" } else { ",\n" });
        text.push_str(node.get());
    }
    text.push_str("\n]\n}\n");
    Ok(ProjectPackage {
        text,
        layers: package.layers.iter().map(|layer| layer.id.clone()).collect(),
    })
}
