"""Exercise the native pile kernel and files with no window, network or Node."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import zipfile


def run(cli, *steps, source=None, out=None):
    args = [cli, "run"]
    if source:
        args.extend(["--in", source])
    for name, params in steps:
        args.extend(["--cmd", name + "=" + json.dumps(params)])
    if out:
        args.extend(["--out", out])
    result = subprocess.run(args, stdout=subprocess.PIPE, text=True, check=True, timeout=90)
    replies = [json.loads(line) for line in result.stdout.splitlines()]
    assert len(replies) == len(steps) + int(bool(out))
    return replies


def check(cli, folder):
    project, saved = folder / "base.ifcx", folder / "variant.ifcx"
    _, overview, _ = run(cli,
        ("project.update", {"name": "Pier", "pile_head_level_m": -0.5, "currency_code": "EUR"}),
        ("project.overview", {}), out=project)
    plan = overview["active_plan_id"]
    result = run(cli,
        ("loadPoint.edit", {"actions": [
            {"action": "add", "item": {"id": i, "name": f"P{i}", "x_mm": x, "y_mm": y, "design_load_kn": 400}}
            for i, (x, y) in enumerate([(0, 0), (5000, 0), (0, 5000)], 1)]}),
        ("cpt.edit", {"actions": [{"action": "add", "item": {"id": 1, "name": "A", "x_mm": 50, "y_mm": 100}}]}),
        ("advice.edit", {"actions": [{"action": "add", "item": {
            "cpt_id": 1, "pile_size_mm": 350, "pile_tip_level_m": -12, "frd_kn": 700}}]}),
        ("cost.add", {"item": {"pile_size_mm": 350, "shape": "square", "cost_per_m3": 210}}),
        ("plan.configurations", {"plan_id": plan, "pile_sizes_mm": [350], "pile_tip_levels_mm": [-12000]}),
        ("pile.assignBatch", {"plan_id": plan, "changes": [
            {"load_point_id": i, "configuration": {"pile_size_mm": 350, "pile_tip_level_mm": -12000}}
            for i in [1, 2, 3]]}),
        ("pile.number", {"mode": "renumber", "start": "1", "prefix": "P"}),
        ("project.assess", {}), ("plan.costs", {}), ("document.preview", {}),
        source=project, out=saved)
    assert result[-2]["text"].startswith("<svg")
    assert run(cli, ("project.overview", {}), source=saved)[0]["load_point_count"] == 3
    run(cli,
        ("pile.assignBatch", {"plan_id": plan, "changes": [{"load_point_id": 1, "configuration": None}]}),
        ("cpt.selectBatch", {"changes": [{"load_point_id": 1, "cpt_ids": [1]}]}),
        ("cpt.selectBatch", {"changes": [{"load_point_id": 1, "cpt_ids": None}]}),
        source=saved, out=folder / "cleared.ifcx")
    print("Native project edits, assessment, numbering, preview and reopen passed.")
    formats = ["csv", "xlsx", "dxf", "dwg", "pdf", "ifcx"]
    files = [folder / f"drawing.{kind}" for kind in formats]
    replies = run(cli, *((f"export.{kind}", {"path": str(path)}) for kind, path in zip(formats, files)), source=saved)
    for path, reply in zip(files, replies):
        assert path.stat().st_size == reply["bytes"] > 0
        print(path.suffix, reply["bytes"], "bytes")
    assert zipfile.is_zipfile(files[1])
    assert files[4].read_bytes().startswith(b"%PDF")
    assert json.loads(files[5].read_text(encoding="utf-8-sig"))["data"]
    before = saved.read_bytes()
    for kind in ["csv", "ifcx"]:
        step = "export." + kind + "=" + json.dumps({"path": str(saved), "overwrite": True})
        refused = subprocess.run([cli, "run", "--in", saved, "--cmd", step], capture_output=True, timeout=30)
        assert refused.returncode != 0 and saved.read_bytes() == before
    print("Exports refused to overwrite the shared project.")
    solved, _ = run(cli, ("optimization.start", {"plan_id": plan, "time_limit_seconds": 5, "create_new_plan": True}),
                    source=saved, out=folder / "optimized.ifcx")
    assert solved["status"] == "solved", solved["status"]
    assert run(cli, ("project.overview", {}), source=folder / "optimized.ifcx")[0]["plan_count"] == 2
    print("Optimization saved and reopened as a second plan.")


def check_shared(cli, folder):
    checks = Path(__file__).resolve().parents[1] / "openaec" / "check"
    sys.path.insert(0, str(checks))
    from check_tool import Tool, Assistant, with_a_node

    tool = Tool(cli, folder)
    work = folder / "work"
    work.mkdir()
    for original in (checks / "shared.ifcx", checks.parent / "everything.ifcx"):
        project = work / original.name
        shutil.copy(original, project)
        code, _, error = tool.run("run", "--in", project, "--cmd", "file.save")
        assert code == 0 and project.read_bytes() == original.read_bytes(), error
        subprocess.run([sys.executable, checks / "check_ifcx_lossless.py", original, project], check=True)
        with Assistant(tool, "--headless", "--read-root", work, "--write-root", work) as session:
            def call(command, **params):
                return session.call("pile_command_run", commands=[{"command": command, "params": params}])

            assert call("file.open", path=str(project))[0]
            meanwhile = work / "meanwhile.ifcx"
            meanwhile.write_text(with_a_node(project.read_text(encoding="utf-8")), encoding="utf-8")
            shutil.copy(meanwhile, project)
            assert call("project.update", name="Quay", pile_head_level_m=-0.8, currency_code="EUR")[0]
            assert call("file.save")[0]
            subprocess.run([sys.executable, checks / "check_ifcx_lossless.py", original, meanwhile, project], check=True)
            assert call("file.open", path=str(project))[0]
            assert call("project.update", name="East", pile_head_level_m=-0.8, currency_code="EUR")[0]
            other = work / ("other-" + original.name)
            run(cli, ("project.update", {"name": "West", "pile_head_level_m": -0.8, "currency_code": "EUR"}),
                source=project, out=other)
            shutil.copy(other, project)
            saved, reason = call("file.save")
            assert not saved and "Someone else" in reason and project.read_bytes() == other.read_bytes(), reason
            print(original.name, "refused conflicting edits without altering the file.")


def check_legacy(cli, folder):
    checks = Path(__file__).resolve().parents[1] / "openaec" / "check"
    sys.path.insert(0, str(checks))
    from check_tool import Tool, Assistant

    original = checks.parents[1] / "schemas/ifcpp/fixtures/minimal.ifcpp"
    project = folder / "import.ifcpp"
    shutil.copy(original, project)
    change = {"name": "Pier", "pile_head_level_m": -0.5, "currency_code": "EUR"}
    tool = Tool(cli, folder)
    code, _, error = tool.run("run", "--in", project, "--cmd", "project.update=" + json.dumps(change),
                              "--cmd", "file.save")
    assert code != 0 and project.read_bytes() == original.read_bytes(), (code, error)
    with Assistant(tool, "--headless", "--read-root", folder, "--write-root", folder) as session:
        def call(command, **params):
            return session.call("pile_command_run", commands=[{"command": command, "params": params}])

        assert call("file.open", path=str(project))[0]
        assert call("project.update", **change)[0]
        assert not call("file.save")[0]
        assert not call("file.saveAs", path=str(project), overwrite=True)[0]
        copy = folder / "copy.ifcx"
        assert call("file.saveAs", path=str(copy))[0]
        assert run(cli, ("project.overview", {}), source=copy)[0]["name"] == "Pier"
        assert project.read_bytes() == original.read_bytes()
    print("IFCPP stays read-only across CLI and MCP. Save As creates an IFCX copy.")


def check_imports(cli, folder):
    checks = Path(__file__).resolve().parents[1] / "openaec" / "check"
    sys.path.insert(0, str(checks))
    from check_tool import Tool, Assistant

    tool = Tool(cli, folder)
    # The desktop store lives in the platform's AppData directory.
    base = {"darwin": "Library/Application Support", "win32": ""}.get(sys.platform, ".local/share")
    store = folder / base / "com.openaec.pile-plan-studio" / "preferences.json"
    store.parent.mkdir(parents=True)
    own = {"pile_size_mm": 320, "shape": "square", "cost_per_m3": 123}
    profile = {"name": "Pier", "value": {"schema_version": 2, "items": [own]}}
    store.write_text(json.dumps({"user-settings": {"schemaVersion": 1, "defaults": {
        "costProfiles": [profile], "costImportDefaultName": "Pier"}}}))
    with Assistant(tool, "--headless", "--read-root", folder, "--write-root", folder) as session:
        def call(command, **params):
            good, text = session.call("pile_command_run", commands=[{"command": command, "params": params}])
            assert good, (command, text)
            return json.loads(text)["results"][0]

        blank = folder / "blank.ifcx"
        call("file.saveAs", path=str(blank))
        original = blank.read_bytes()
        source = call("source.begin", mode="new_project", project_name="Jetty", pile_head_level_m=-0.5,
                      currency_code="EUR")["transaction_id"]
        for role in call("source.requirements")["roles"]:
            call("source.append", transaction_id=source, role=role["role"], file_name=role["role"] + ".csv",
                 chunk_index=0, final=True, text=role["example"])
        preview = call("source.validate", transaction_id=source)
        assert preview["status"] == "ready", preview
        validated = {"transaction_id": source, "validation_id": preview["validation_id"]}
        good, error = session.call("pile_command_run", commands=[{"command": "source.apply", "params": validated}])
        assert not good and "source.create" in error, error
        before = call("document.inspect")
        assert before["path"] == str(blank) and before["unsaved"] is False
        # A newDocument command has already called create() when validation fails.
        # Rollback must restore the file and its contents, including the original plan ID.
        invalid = {**validated, "validation_id": "expired"}
        good, error = session.call("pile_command_run", commands=[{"command": "source.create", "params": invalid}])
        assert not good and "import_not_validated" in error, error
        restored = call("document.inspect")
        for doc in (before, restored):
            doc.pop("project_instance_id")
            doc.pop("project_revision")
        assert restored == before, "Failed source.create changed the open document"
        assert blank.read_bytes() == original
        call("source.create", **validated)
        project = call("document.inspect")
        assert project["path"] is None and project["unsaved"] is True
        good, error = session.call("pile_command_run", commands=[{"command": "file.save", "params": {}}])
        assert blank.read_bytes() == original, "Save overwrote blank.ifcx"
        assert not good and "no file" in error, error
        assert call("project.overview")["load_point_count"] == 1
        item = next(i for i in project["settings"]["pile_costs"]["items"] if i["pile_size_mm"] == 320)
        assert item == own, (item, own)
        assert project["active_selected_piles"]["1"]["pile_size_mm"] == 320
        plan = call("planImport.begin", file_name="pier.csv", coordinate_tolerance_mm=0,
                    import_pile_assignments=True, import_cpt_selections=False)["transaction_id"]
        example = call("planImport.requirements")["example"].replace("1,1000,1500,80", "1,0,0,1200")
        call("planImport.append", transaction_id=plan, chunk_index=0, final=True, text=example)
        call("planImport.validate", transaction_id=plan)
        preview = call("planImport.status", transaction_id=plan)
        assert preview["status"] == "ready", preview
        call("planImport.apply", transaction_id=plan, validation_id=preview["validation_id"], allow_partial_import=False)
        path = folder / "imported.ifcx"
        call("file.saveAs", path=str(path))
        # Use the same mapped files as the wizard, without a second UI/import session.
        call("project.sample")
        assert call("project.overview")["load_point_count"] > 0
        sources = [dict(role=r["role"], fileName=r["role"] + ".csv", format="csv",
                        profile="standard-table", profileOptions={"coordinateSheet": None, "reactionSheet": None},
                        bytes=list(r["example"].encode())) for r in call("source.requirements")["roles"]]
        call("source.preview", sources=sources)
        call("source.create", sources=sources, project_name="Quay", pile_head_level_m=-0.5,
             currency_code="EUR", discard=True)
        points = [s for s in sources if s["role"] == "load-points"]
        matched = call("source.match", sources=points, tolerance_mm=1)
        assert matched["matching"]["complete"], matched
        call("source.apply", sources=points, decisions={"links": [{"old_id": 1, "new_id": 1}],
                                                      "added": [], "removed": []})
        call("cost.load", items=[own])
        file = dict(fileName="Pier.csv", format="csv", profile="standard-table", bytes=list(example.encode()),
                    options=dict(importPileAssignments=True, importCptSelections=False, coordinateToleranceMm=0))
        assert call("planImport.validate", file=file)["canApply"]
        call("planImport.apply", file=file, allow_partial_import=False)
        assert call("project.overview")["plan_count"] == 2
        options = dict(mark=dict(enabled=False, start=1, rule=dict(axis="y", x_direction="ascending",
                       y_direction="descending", tolerance_mm=1)), tip_code=dict(enabled=False, sequence="letters",
                       direction="descending"), columns=[dict(key="id", field="load_point_id", header="Point", enabled=True)])
        assert call("export.preview", options=options)["table"]["headers"] == ["Point"]
        output = folder / "configured.csv"
        call("export.csv", path=str(output), options=options)
        assert "Point" in output.read_text(encoding="utf-8-sig")
        call("driving.update", records={"files": [dict(id="log1", file_name="driver.csv",
             format="csv", data_base64="UGlsZSxCbG93cwoxLDIwCg==")], "shared_match_by": "location-id"})
        assert len(call("driving.preview")["files"]) == 1
        mapped = folder / "mapped.ifcx"
        call("file.saveAs", path=str(mapped))
        call("group.settings", automatic=True, max_edge_distance_m=3.25)
        assert call("document.inspect")["unsaved"]
        call("edit.undo")
        assert not call("document.inspect")["unsaved"]
        call("file.open", path=str(mapped))
        assert len(call("driving.preview")["files"]) == 1
    print("Sample, mapped imports, reviewed links, custom CSV, driving records and single-step undo passed.")
    assert run(cli, ("project.overview", {}), source=path)[0]["plan_count"] == 2
    print("Failed CSV import restored the open document. New import was unsaved without a path. blank.ifcx was unchanged.")
    print("Saved personal price 123 per m³ and automatic 320 mm assignment passed. Imported plan reopened.")


if __name__ == "__main__":
    for test in (check_legacy, check_imports):
        with tempfile.TemporaryDirectory() as work:
            test(Path(sys.argv[1]).resolve(), Path(work))
    with tempfile.TemporaryDirectory() as work:
        check(Path(sys.argv[1]).resolve(), Path(work))
        check_shared(Path(sys.argv[1]).resolve(), Path(work))
