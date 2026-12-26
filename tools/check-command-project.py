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


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as work:
        check(Path(sys.argv[1]).resolve(), Path(work))
        check_shared(Path(sys.argv[1]).resolve(), Path(work))
