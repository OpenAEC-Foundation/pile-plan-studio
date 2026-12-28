import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { previewPileNumberingCore } from "../../../core/exportRevisionCoreClient.ts";
import type { PileNumberingPreview } from "../../../core/pileNumbering.ts";
import type { NumberingScope } from "../../../domain/pile-plans/pileNumbering.ts";
import i18n from "../../../i18n/config.ts";
import PileNumberingDialog from "./PileNumberingDialog.tsx";

vi.mock("../../../core/exportRevisionCoreClient.ts", () => ({ previewPileNumberingCore: vi.fn() }));
const preview = vi.mocked(previewPileNumberingCore);
const t = (key: string) => i18n.t(key, { ns: "common" });
const scope: NumberingScope = {
  selection: [2],
  points: [1, 2].map(id => ({ id, name: String(id), x_mm: id, y_mm: 0, design_load_kn: 1 })),
  plan: {
    name: "Alpha", id: "a", activePileSizes: [], activePileTipLevelMms: [], lockedLoadPointIds: [],
    selectedPileConfigurationsByLoadPoint: new Map(), externalReferencesByLoadPoint: new Map(),
    optimizationUnassignedByLoadPoint: new Map(), revitMarksByLoadPoint: new Map([[1, "001"]]),
  },
};

test("starts with the opening selection and submits only the latest spatial preview", async () => {
  const onApply = vi.fn();
  const first = { changes: [{ id: 2, after: "002" }], skipped_numbers: 1 };
  const last = { changes: [{ id: 1, before: "001", after: "P-005-A" }], skipped_numbers: 0 };
  preview.mockResolvedValue(first);
  render(<PileNumberingDialog scope={scope} current onApply={onApply} onClose={vi.fn()} />);
  await screen.findByText("002");
  expect(preview).toHaveBeenLastCalledWith(expect.objectContaining({ selection: [2], mode: "fill" }));
  const assign = screen.getByRole("button", { name: t("pileNumbering.assign") }) as HTMLButtonElement;
  let resolve!: (p: PileNumberingPreview) => void;
  preview.mockImplementationOnce(() => new Promise(done => { resolve = done; })).mockResolvedValue(last);
  const change = (key: string, value: string) => fireEvent.change(screen.getByLabelText(t(key)), { target: { value } });
  change("pileNumbering.scope", "all");
  expect(assign.disabled).toBe(true);
  change("pileNumbering.mode", "renumber");
  change("exportTools.axis", "x");
  change("exportTools.firstMark", "005");
  change("pileNumbering.prefix", "P-");
  change("pileNumbering.suffix", "-A");
  change("exportTools.columnTolerance", "2,5");
  await screen.findByText("P-005-A");
  await act(async () => resolve(first));
  expect(preview).toHaveBeenLastCalledWith(expect.objectContaining({
    selection: null, mode: "renumber", start: "005", prefix: "P-", suffix: "-A", rule: expect.objectContaining({ axis: "x", tolerance_mm: 2.5 }),
  }));
  fireEvent.click(assign);
  expect(onApply).toHaveBeenCalledExactlyOnceWith(last.changes, preview.mock.lastCall![0]);
});

test("invalid inputs, an empty patch and a replaced plan cannot apply changes", async () => {
  const props = { scope: { ...scope, selection: [] }, current: true, onApply: vi.fn(), onClose: vi.fn() };
  preview.mockResolvedValue({ changes: [], skipped_numbers: 0 });
  const view = render(<PileNumberingDialog {...props} />);
  const button = () => screen.getByRole("button", { name: t("pileNumbering.assign") }) as HTMLButtonElement;
  await waitFor(() => expect(preview).toHaveBeenLastCalledWith(expect.objectContaining({ selection: null })));
  expect(button().disabled).toBe(true);
  fireEvent.change(screen.getByLabelText(t("exportTools.rowTolerance")), { target: { value: "-1" } });
  expect(screen.getByRole("status").textContent).toBe(t("exportTools.errors.invalid_numbering_tolerance"));
  expect(button().disabled).toBe(true);
  view.rerender(<PileNumberingDialog {...props} current={false} />);
  expect(screen.getByRole("status").textContent).toBe(t("projectEdit.projectChanged"));
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
  expect(props.onClose).toHaveBeenCalledOnce();
  expect(props.onApply).not.toHaveBeenCalled();
});
