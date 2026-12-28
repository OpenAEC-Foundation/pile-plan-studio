import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import i18n from "../../../i18n/config.ts";
import ProjectImportPanel from "./ProjectImportPanel.tsx";
import PilePlanImportPanel from "./PilePlanImportPanel.tsx";
import type { ImportSourceInput } from "../../../core/coreImportContract.ts";
import type { PilePlanImportRequest } from "../../../core/pilePlanImportContract.ts";

const core = vi.hoisted(() => ({ project: vi.fn(), plan: vi.fn(), joint: vi.fn() }));
vi.mock("../../../core/coreClient.ts", () => ({ previewImportSourceCore: core.project, previewPilePlanImportCore: core.plan, previewProjectImportCore: core.joint }));
const t = (key: string, ns = "common") => i18n.t(key, { ns });
function file(name: string) {
  const file = new File(["source data"], name);
  Object.defineProperty(file, "arrayBuffer", { value: async () => new TextEncoder().encode("source data").buffer });
  return file;
}
function projectPreview(input: ImportSourceInput) {
  if (input.role === "bearing-capacities") return { role: input.role, requestedProfile: input.profile, detectedProfile: "standard-table", resolvedProfile: "standard-table", availableProfiles: ["standard-table"], resolvedOptions: input.profileOptions, itemCount: 1, diagnostics: [], details: { kind: "foundation-advice", advice: { sourceId: input.sourceId, suggestedSelection: [], diagnostics: [], sheets: [{ sheetName: "", status: "ready", detectedProfile: "standard-table", resolvedProfile: "standard-table", diagnostics: [], summary: { itemCount: 1, cptCount: 1, pileSizesMm: [290], minTipLevelMm: -18000, maxTipLevelMm: -18000, missingCellCount: 0 } }] } } };
  return { role: input.role, requestedProfile: input.profile, detectedProfile: "standard-table",
    resolvedProfile: "standard-table", availableProfiles: ["standard-table"],
    resolvedOptions: input.profileOptions, itemCount: 1, diagnostics: [], details: null };
}
const planPreview = { requestedProfile: "automatic", detectedProfile: "standard-table", supportsCptSelections: true,
  canApply: true, summary: { sourceRows: 1, matchedRows: 1, skippedRows: 0, coordinateFallbacks: 0, conflicts: 0 },
  diagnostics: [], patch: { changes: [] } };
const shared = vi.hoisted(() => ({ read: vi.fn(), advice: vi.fn() }));
vi.mock("../../../app/import/sharedProjectSources.ts", async original => ({ ...await original<object>(),
  readSharedProjectSource: shared.read, sharedAdviceFile: shared.advice, sharedCptFile: () => file("werk.ifcgeo.csv") }));
beforeEach(() => {
  core.joint.mockReset().mockResolvedValue({ canApply: true, uniqueValueCount: 1, importedValueCount: 1, exactDuplicateCount: 0, orphanValueCount: 0, conflicts: [], diagnostics: [] });
  core.project.mockReset().mockImplementation(async input => projectPreview(input));
  core.plan.mockReset().mockResolvedValue(planPreview);
});

test("CPT refresh suggests the project's stored coordinate transform", async () => {
  const source = file("cpts.csv");
  const transform = { origin_x_mm:155000000, origin_y_mm:463000000, rotation_microdegrees:1500000 };
  const apply = vi.fn().mockResolvedValue(null);
  render(<ProjectImportPanel initialSource={{ role:"cpts", file:source }} storedCptTransform={transform} defaultCurrencyCode="EUR" onImportProject={apply}/>);
  await waitFor(() => expect(core.project).toHaveBeenCalledWith(expect.objectContaining({
    role:"cpts", profileOptions:expect.objectContaining({table:{cpt_transform:transform}}),
  })));
  const submit = await screen.findByRole("button", { name:t("importProject.refreshSubmit") });
  await waitFor(() => expect((submit as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(submit);
  await waitFor(() => expect(apply.mock.calls[0][2][0].profileOptions.table.cpt_transform).toEqual(transform));
});

test("a selected initial source enters refresh mode, previews, and submits only that source", async () => {
  const apply = vi.fn().mockResolvedValue(null), source = file("cpts.csv");
  render(<ProjectImportPanel initialSource={{ role: "cpts", file: source }} defaultCurrencyCode="EUR" onImportProject={apply} />);
  const submit = await screen.findByRole("button", { name: t("importProject.refreshSubmit") });
  await waitFor(() => expect((submit as HTMLButtonElement).disabled).toBe(false));
  expect(screen.queryByLabelText(t("importProject.projectName"))).toBeNull();
  expect(core.project).toHaveBeenCalledWith(expect.objectContaining({ role: "cpts", fileName: "cpts.csv" }));
  fireEvent.click(submit);
  await waitFor(() => expect(apply).toHaveBeenCalledOnce());
  expect(apply.mock.calls[0][0]).toBe("refresh");
  expect(apply.mock.calls[0][1]).toBeNull();
  expect(apply.mock.calls[0][2].map((s: ImportSourceInput) => s.role)).toEqual(["cpts"]);
  expect(apply.mock.calls[0][3]).toBeNull();
});

test("load-point refresh requires a reviewed mapping and passes the confirmed project context", async () => {
  const apply = vi.fn().mockResolvedValue(null);
  const prepare = vi.fn().mockResolvedValue({
    old_locations: [{id: 10, x_mm: 0, y_mm: 0}],
    new_locations: [{id: 20, x_mm: 0, y_mm: 0}],
    matching: {links: [{old_id: 10, new_id: 20, distance_mm: 0}], added: [], removed: [], unmatched_old: [], unmatched_new: [], proposals: [], complete: true},
  });
  render(<ProjectImportPanel initialSource={{role: "load-points", file: file("load-points.csv")}} defaultCurrencyCode="EUR" onImportProject={apply} onPrepareLoadPointRefresh={prepare} importPreviewContextKey="revision-1" />);
  const review = await screen.findByRole("button", {name: t("locationMatchingEntry.open")});
  expect((screen.getByRole("button", {name: t("importProject.refreshSubmit")}) as HTMLButtonElement).disabled).toBe(true);
  await waitFor(() => expect((review as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(review);
  await screen.findByRole("region", {name: t("exportTools.matchingTitle")});
  expect(apply).not.toHaveBeenCalled();
  expect(prepare).toHaveBeenCalledWith(expect.any(Array), 1);
  fireEvent.click(screen.getByRole("button", {name: t("exportTools.confirm")}));
  fireEvent.click(screen.getByRole("button", {name: t("importProject.refreshSubmit")}));
  await waitFor(() => expect(apply).toHaveBeenCalledOnce());
  expect(apply.mock.calls[0][4]).toEqual({contextKey: "revision-1", decisions: {links: [{old_id: 10, new_id: 20}], added: [], removed: []}});
});

test("new-project submission is blocked until the reference level is valid, and sends normalized properties", async () => {
  const apply = vi.fn().mockResolvedValue(null);
  const view = render(<ProjectImportPanel guided defaultCurrencyCode="GBP" onImportProject={apply} />);
  const inputs = view.container.querySelectorAll('input[type="file"]');
  for (const [index, name] of ["load-points.csv", "cpts.csv", "bearing-capacities.csv"].entries()) {
    fireEvent.change(inputs[index + 1], { target: { files: [file(name)] } });
  }
  fireEvent.click(screen.getByRole("button", { name: t("firstProject.review.title") }));
  const submit = screen.getByRole("button", { name: t("importProject.submit") });
  const level = view.container.querySelector('input[required]')!;
  await waitFor(() => expect(level.getAttribute("aria-invalid")).toBe("true"));
  expect((submit as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(submit); expect(apply).not.toHaveBeenCalled();
  fireEvent.click(screen.getAllByRole("button", { name: t("firstProject.properties.title") })[0]);
  fireEvent.change(level, { target: { value: "-1,25" } });
  fireEvent.change(screen.getByLabelText(t("importProject.projectName")), { target: { value: "  P  " } });
  fireEvent.click(screen.getByRole("button", { name: t("firstProject.review.title") }));
  fireEvent.click(screen.getByRole("button", { name: t("importProject.submit") }));
  await waitFor(() => expect(apply).toHaveBeenCalledOnce());
  expect(apply.mock.calls[0][1]).toBe("P");
  expect(apply.mock.calls[0][3]).toEqual({ pileHeadLevelM: -1.25, currencyCode: "GBP" });
});

test("pending previews and a failed final import block submission and surface the actual error", async () => {
  let resolve!: (value: ReturnType<typeof projectPreview>) => void;
  core.project.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  const apply = vi.fn().mockRejectedValue(new Error("import rejected"));
  render(<ProjectImportPanel initialSource={{ role: "cpts", file: file("cpts.csv") }} defaultCurrencyCode="EUR" onImportProject={apply} />);
  const submit = await screen.findByRole("button", { name: t("importProject.refreshSubmit") });
  await waitFor(() => expect(core.project).toHaveBeenCalledOnce());
  expect((submit as HTMLButtonElement).disabled).toBe(true);
  await act(async () => resolve(projectPreview(core.project.mock.calls[0][0])));
  await waitFor(() => expect((submit as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(submit);
  expect((submit as HTMLButtonElement).disabled).toBe(true);
  expect((await screen.findByRole("alert")).textContent).toBe("import rejected");
  expect((screen.getByRole("button", { name: t("importProject.refreshSubmit") }) as HTMLButtonElement).disabled).toBe(false);
});

test("pile-plan import delivers the eligible core patch with its filename and rejects an invalid preview", async () => {
  const apply = vi.fn();
  const view = render(<PilePlanImportPanel loadPoints={[]} cpts={[]} availablePileConfigurations={[]} onImportPilePlan={apply} />);
  const submit = screen.getByRole("button", { name: t("pilePlanImport.import", "backstage") });
  expect((submit as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(view.container.querySelector('input[type="file"]')!, { target: { files: [file("plan.csv")] } });
  await waitFor(() => expect((submit as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(submit); expect(apply).toHaveBeenCalledExactlyOnceWith(planPreview.patch, "plan.csv");
  core.plan.mockResolvedValueOnce({ ...planPreview, canApply: false, diagnostics: [{
    code: "invalid-row", severity: "error", location: { sheetName: null, row: 3, column: 2 },
  }] });
  fireEvent.change(view.container.querySelector('input[type="file"]')!, { target: { files: [file("invalid.csv")] } });
  await waitFor(() => expect(core.plan).toHaveBeenCalledTimes(2));
  await waitFor(() => expect((submit as HTMLButtonElement).disabled).toBe(true));
  expect(view.container.querySelector(".source-preview-errors")?.textContent).toContain(t("pilePlanImport.diagnostics.invalid-row", "backstage"));
  fireEvent.click(submit); expect(apply).toHaveBeenCalledTimes(1);
});

test("pile and CPT categories independently alter the next preview request; legacy disables CPT import", async () => {
  const view = render(<PilePlanImportPanel loadPoints={[]} cpts={[]} availablePileConfigurations={[]} onImportPilePlan={vi.fn()} />);
  fireEvent.change(view.container.querySelector('input[type="file"]')!, { target: { files: [file("plan.csv")] } });
  await waitFor(() => expect(core.plan).toHaveBeenCalledOnce());
  const boxes = screen.getAllByRole("checkbox");
  fireEvent.click(boxes[0]);
  await waitFor(() => expect(core.plan).toHaveBeenCalledTimes(2));
  expect((core.plan.mock.calls[1][0] as PilePlanImportRequest).options).toMatchObject({ importPileAssignments: false, importCptSelections: true });
  core.plan.mockResolvedValue({ ...planPreview, detectedProfile: "legacy", supportsCptSelections: false });
  fireEvent.change(view.container.querySelector('input[type="file"]')!, { target: { files: [file("legacy.csv")] } });
  await waitFor(() => expect((boxes[1] as HTMLInputElement).disabled).toBe(true));
});

test("successful refresh clears staged replacements so they cannot target a removed advice", async () => {
  const apply=vi.fn().mockResolvedValue({loadPointCount:1,cptCount:1,bearingCapacityCount:1,warnings:[]});
  core.joint.mockImplementation(async ({ sources }) => ({canApply:sources.length>0,existingSources:[],uniqueValueCount:1,importedValueCount:1,exactDuplicateCount:0,orphanValueCount:0,conflicts:[],diagnostics:[]}));
  render(<ProjectImportPanel initialSource={{role:"bearing-capacities",file:file("extra.csv")}} defaultCurrencyCode="EUR" onImportProject={apply} />);
  const submit=await screen.findByRole("button",{name:t("importProject.refreshSubmit")});
  await waitFor(()=>expect((submit as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(submit);
  await waitFor(()=>expect(apply).toHaveBeenCalledOnce());
  await waitFor(()=>expect(screen.queryByText("extra.csv")).toBeNull());
  expect((submit as HTMLButtonElement).disabled).toBe(true);
});

test("advice-only new-project selection explains missing files without reporting zero imported values", async()=>{
  const view=render(<ProjectImportPanel guided defaultCurrencyCode="EUR" onImportProject={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: t("firstProject.foundationAdvice.title") }));
  fireEvent.change(view.container.querySelectorAll('input[type="file"]')[3],{target:{files:[file("advice.csv")]}});
  await screen.findByText(i18n.t("importProject.status.validCount",{count:1}));
  expect(screen.getByText(t("importProject.advice.requiresLoadPointsAndCpts"))).toBeTruthy();
  expect(view.container.querySelector(".advice-import-diagnostics")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: t("firstProject.review.title") }));
  expect((screen.getByRole("button",{name:t("importProject.submit")}) as HTMLButtonElement).disabled).toBe(true);
});


test("pile import exposes location review directly, with tolerance outside collapsed settings",async()=>{
  core.plan.mockResolvedValue({...planPreview,matching:{links:[],added:[],removed:[],unmatched_new:[2],unmatched_old:[],proposals:[],complete:false}});
  const view=render(<PilePlanImportPanel loadPoints={[]} cpts={[]} availablePileConfigurations={[]} onImportPilePlan={()=>{}}/>);
  fireEvent.change(view.container.querySelector('input[type="file"]')!,{target:{files:[file("plan.csv")]}});
  const review=await screen.findByRole("button",{name:t("pilePlanMatching.reviewUnmatched")});
  expect(review.closest("details")).toBeNull();
  expect(screen.getByText(i18n.t("pilePlanMatching.unmatchedImpact",{count:1}))).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button",{name:i18n.t("pilePlanImport.import",{ns:"backstage"})}).disabled).toBe(true);
  expect(screen.getByRole("spinbutton",{name:t("exportTools.matchTolerance")})).toBeTruthy();
});

test("an explicitly skipped import row shows its impact while linked rows remain importable",async()=>{
  core.plan.mockResolvedValue({...planPreview,matching:{links:[{old_id:1,new_id:2,distance_mm:null}],added:[3],removed:[],unmatched_new:[],unmatched_old:[],proposals:[],complete:true}});
  const view=render(<PilePlanImportPanel loadPoints={[]} cpts={[]} availablePileConfigurations={[]} onImportPilePlan={()=>{}}/>);
  fireEvent.change(view.container.querySelector('input[type="file"]')!,{target:{files:[file("plan.csv")]}});
  expect(await screen.findByText(i18n.t("pilePlanMatching.skippedImpact",{count:1}))).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button",{name:i18n.t("pilePlanImport.import",{ns:"backstage"})}).disabled).toBe(false);
});


test("the general source picker stages and submits every advice in a mixed multi-file batch", async () => {
  const apply=vi.fn().mockResolvedValue(null);
  const view=render(<ProjectImportPanel guided defaultCurrencyCode="EUR" onImportProject={apply}/>);
  const names=["120488 Amsterdam prefab betonpalen 70 cm ophoging trek diep 2paalspoer.xlsx", "120488 Amsterdam prefab betonpalen 70 cm ophoging trek diep 4paalspoer.xlsx", "120488 Amsterdam prefab betonpalen 70 cm ophoging trek ondiep.xlsx"];
  const input=view.container.querySelector('input[type="file"][multiple]') as HTMLInputElement;
  fireEvent.change(input,{target:{files:[file("Export RFEM.xlsx"),file("Sonderingen.xlsx"),...names.map(file)]}});
  await waitFor(()=>{
    const adviceRequests=core.project.mock.calls.map(call=>call[0] as ImportSourceInput).filter(s=>s.role==="bearing-capacities");
    expect(adviceRequests.map(s=>s.fileName).sort()).toEqual([...names].sort());
  });
  for(const name of names)expect(screen.getByTitle(name)).toBeTruthy();
  fireEvent.change(screen.getByLabelText(t("importProject.pileHeadLevel"),{exact:false}),{target:{value:"0"}});
  fireEvent.click(screen.getByRole("button", { name: t("firstProject.review.title") }));
  const submit=screen.getByRole("button",{name:t("importProject.submit")});
  await waitFor(()=>expect((submit as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(submit);
  await waitFor(()=>expect(apply).toHaveBeenCalledOnce());
  const sources=apply.mock.calls[0][2] as ImportSourceInput[];
  expect(sources).toHaveLength(5);
  expect(sources.filter(s=>s.role==="bearing-capacities").map(s=>s.fileName).sort()).toEqual([...names].sort());
  expect(new Set(sources.filter(s=>s.role==="bearing-capacities").map(s=>s.sourceId)).size).toBe(3);
});

test("a project file gives its CPTs and asks which of several advices to use", async () => {
  const advice = (path: string, overlaps: string[]) => ({ path, name: path, pile_sizes_mm: [320], rows: 4, used: false, overlaps });
  const project = { fileName: "werk.ifcgeo", contents: "", cpts: [{ id: 1 }], advice: [advice("Hal", ["Loods"]), advice("Loods", ["Hal"])] };
  shared.read.mockResolvedValue(project);
  shared.advice.mockResolvedValue(file("werk.ifcgeo (Hal).csv"));
  render(<ProjectImportPanel defaultCurrencyCode="EUR" onImportProject={vi.fn()} />);
  const picker = screen.getByLabelText(t("importProject.chooseFiles")) as HTMLInputElement;
  expect(picker.accept).toContain(".ifcgeo");
  fireEvent.change(picker, { target: { files: [file("werk.ifcgeo")] } });
  const use = await screen.findByRole("button", { name: t("projectOpenReport.useAdvice") }) as HTMLButtonElement;
  expect(use.disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox", { name: "Hal" }));
  expect((screen.getByRole("checkbox", { name: "Loods" }) as HTMLInputElement).disabled).toBe(true);
  fireEvent.click(use);
  await waitFor(() => expect(core.project).toHaveBeenCalledWith(expect.objectContaining({ role: "bearing-capacities", fileName: "werk.ifcgeo (Hal).csv" })));
  expect(core.project).toHaveBeenCalledWith(expect.objectContaining({ role: "cpts", fileName: "werk.ifcgeo.csv" }));
  expect(shared.advice).toHaveBeenCalledWith(project, ["Hal"]);
});

test("a project file that cannot be read or has no advice says so and changes nothing", async () => {
  shared.read.mockRejectedValueOnce(new Error("kapot")).mockResolvedValue({ fileName: "leeg.ifcx", contents: "", cpts: [{ id: 1 }], advice: [] });
  render(<ProjectImportPanel defaultCurrencyCode="EUR" onImportProject={vi.fn()} />);
  const picker = screen.getByLabelText(t("importProject.chooseFiles"));
  fireEvent.change(picker, { target: { files: [file("kapot.ifcx")] } });
  await screen.findByText("kapot");
  expect(core.project).not.toHaveBeenCalled();
  fireEvent.change(picker, { target: { files: [file("leeg.ifcx")] } });
  await screen.findByText(i18n.t("importProject.shared.noAdvice", { ns: "common", file: "leeg.ifcx" }));
});
