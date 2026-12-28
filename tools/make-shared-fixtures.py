"""Make the small shared projects that the tests open: one building by several disciplines,
as one JSON document and as an experimental section package of the same layers.

    python tools/make-shared-fixtures.py
"""
import hashlib
import io
import json
import pathlib
import zipfile

OUT = pathlib.Path(__file__).parents[1] / "schemas/ifcpp/fixtures"
CLASS = "https://identifier.buildingsmart.org/uri/buildingsmart/ifc/4.3/class/"
SCHEMA = "urn:example:schema"
UNITS = {"coordinates": "mm", "force": "kN", "pileSize": "mm", "levels": "m", "costs": "EUR"}


def node(path, attributes=None, children=None, inherits=None):
    out = {"path": path}
    if children:
        out["children"] = children
    if inherits:
        out["inherits"] = inherits
    if attributes:
        out["attributes"] = attributes
    return out


def element(code, name, **more):
    attributes = {"bsi::ifc::class": {"code": code, "uri": CLASS + code}, "bsi::ifc::prop::Name": name}
    return {**attributes, **{key.replace("__", "::"): value for key, value in more.items()}}


def mesh(x):
    return {"faceVertexIndices": [0, 1, 2], "points": [[x, 0, 0], [x + 0.125, 0, 0], [x, 0.125, -12.123456789012345]]}


POINTS = [(1, 0, 0, 612.5), (2, 3000, 0, 540), (3, 6000, 0, 488.25), (4, 9000, 0, 300)]
project = [
    node("/project", element("IfcProject", "Voorbeeldgebouw"),
         {"elements": "/elements", "pile-plan": "/pile-plan", "planning": "/planning"}),
]
structure = [
    node("/elements", None, {**{f"pile-{n}": f"/elements/pile-{n}" for n in range(1, 6)}, "wall": "/elements/wall"}),
    node("/types/pile-320", element("IfcPileType", "Prefab 320", example__material="C45/55")),
    # Three of these piles are in the pile plan. The model draws two more next to it.
    *[node(f"/elements/pile-{n}",
           element("IfcPile", f"Betonpaal 320 : {1000 + n}", usd__usdgeom__mesh=mesh(3.0 * (n - 1))),
           None, {"type": "/types/pile-320"}) for n in range(1, 6)],
    node("/elements/wall", element("IfcWall", "Gevel", usd__usdgeom__mesh=mesh(20.0))),
]
plan = [
    node("/pile-plan", {"openaec::label": "Palenplan gebouw", "openaec::foundation::pilePlan": {"variantId": "building"},
                        "openaec::project::units": UNITS},
         {**{f"load-{n}": f"/pile-plan/load-{n}" for n, *_ in POINTS},
          **{f"pile-{n}": f"/elements/pile-{n}" for n in range(1, 4)},
          "cpt-1": "/pile-plan/cpt-1", "cpt-2": "/pile-plan/cpt-2"}),
    *[node(f"/pile-plan/load-{n}", {"openaec::label": f"Oplegging {n}", "openaec::foundation::loadPoint":
                                    {"number": n, "x": x, "y": y, "fed": fed, "tension": {"state": "not_imported"}}})
      for n, x, y, fed in POINTS],
    *[node(f"/elements/pile-{n}", {"openaec::foundation::pile":
                                   {"loadPoint": f"/pile-plan/load-{n}", "pileNumber": f"P{230 + n}",
                                    "pileSize": 320, "tipLevel": -12.5 - 0.5 * (n % 2)}}) for n in range(1, 4)],
    *[node(f"/pile-plan/cpt-{n}", {"openaec::label": f"DKM {n:02}", "openaec::cpt":
                                   {"number": n, "sourceId": f"{n:03}", "x": 2500 * n, "y": 1500}}) for n in (1, 2)],
]
planning = [
    node("/planning", element("IfcWorkSchedule", "Uitvoering"), {"piling": "/planning/piling"}),
    node("/planning/piling", {**element("IfcTask", "Heiwerk"), "example::task": {
        "start": "2027-02-01", "elements": [f"/elements/pile-{n}" for n in range(1, 6)], "budget": 48250.10}}),
]
LAYERS = {"project": project, "structure": structure, "pile-plan": plan, "planning": planning}


def header(name):
    return {"id": f"urn:example:building:{name}", "ifcxVersion": "ifcx_alpha", "dataVersion": "1",
            "author": f"Example {name}", "timestamp": "2026-12-01T10:00:00Z"}


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def opinions(values, attribute=None):
    return [{"name": name, "opinion": "VALUE", "value": attribute(name, value) if attribute else value}
            for name, value in values.items()]


def package():
    tables, sections, stack = {}, [], []

    def cell(name, value):
        rows = tables.setdefault("tables/" + name.replace("::", "-"), [])
        rows.append(compact(value))
        return {"typeID": "tables/" + name.replace("::", "-"), "componentIndex": len(rows) - 1}

    names = {name for nodes in LAYERS.values() for item in nodes for name in item.get("attributes", {})}
    schema = compact({"header": {"id": SCHEMA, "ifcxVersion": "ifcx_alpha"}, "imports": [], "data": [], "schemas": {
        name: {"value": {"dataType": "Object"}} for name in sorted(names | {"example::unused"})}})
    for index, (name, nodes) in enumerate(LAYERS.items()):
        imports = [{"uri": SCHEMA}]
        document = compact({"header": header(name), "imports": imports, "schemas": {}, "data": nodes})
        sections.append({"header": header(name), "nodes": [
            {key: value if key == "path" else opinions(value, cell if key == "attributes" else None)
             for key, value in item.items()} for item in nodes]})
        stack.append({"layerId": header(name)["id"], "sourcePath": f"{name}.ifcx",
                      "sourceSha256": hashlib.sha256(document.encode()).hexdigest(), "sectionIndices": [index],
                      "imports": imports, "sourceHeader": header(name),
                      "keyOrder": ["header", "imports", "schemas", "data"], "jsonStyle": "compact"})
    files = {
        "index.json": compact({"header": {"ifcxVersion": "post-alpha"}, "imports": [{"uri": SCHEMA}],
                               "attributeTables": [{"filename": f"{name}.ndjson", "type": "NDJSON", "schema": {}} for name in tables],
                               "sections": sections}),
        "openaec-layers.json": compact({"experiment": "OpenAEC sections 0.1", "entrypoint": header("project")["id"],
                                        "schemaSources": [{"uri": SCHEMA, "path": "schema.ifcx",
                                                           "sha256": hashlib.sha256(schema.encode()).hexdigest()}],
                                        "layerStack": stack}),
        "schema.ifcx": schema,
        **{f"{name}.ndjson": "\n".join(rows) + "\n" for name, rows in tables.items()},
    }
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, text in files.items():
            info = zipfile.ZipInfo(name, (2026, 12, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(info, text.encode())
    return buffer.getvalue()


def document():
    lines = ",\n".join("    " + json.dumps(item, ensure_ascii=False) for nodes in LAYERS.values() for item in nodes)
    return (f'{{\n  "header": {json.dumps(header("project"))},\n  "imports": [{{ "uri": "{SCHEMA}", "integrity": "x" }}],\n'
            f'  "schemas": {{}},\n  "data": [\n{lines}\n  ]\n}}\n')


(OUT / "shared-building.ifcx").write_text(document(), encoding="utf-8", newline="\n")
(OUT / "shared-building-package.ifcx").write_bytes(package())
