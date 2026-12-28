import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import type { ProjectOpenReport } from "../../../core/projectDocumentContract.ts";
import i18n from "../../../i18n/config.ts";
import ProjectOpenReportDialog, { needsOpenReport } from "./ProjectOpenReportDialog.tsx";

const t = (key: string, options = {}) => i18n.t(key, { ns: "common", ...options });
const advice = (path: string, overlaps: string[]) => ({
  path, name: path, calculation: `Calculation ${path}`, pile_type: "Prefab", pile_sizes_mm: [290], rows: 4, used: false, overlaps,
});
const report: ProjectOpenReport = {
  load_points: 0, cpts: 2, pile_plans: 0, planned_piles: 0, advice_rows: 0, model_piles: 0,
  skipped: [{ reason: "load-point-without-load", count: 12, paths: ["/load-1"] }],
  advice: [advice("a", ["b"]), advice("b", ["a"]), advice("c", [])], advice_choice_required: true,
};
const schema = { version: null, conflictingVersion: null, sharedWithoutPlan: true, report };

test.each(["en", "nl"])("tells what a shared file misses and asks for the advice in %s", async language => {
  await i18n.changeLanguage(language);
  const onClose = vi.fn(), onChooseAdvice = vi.fn().mockResolvedValue(true);
  render(<ProjectOpenReportDialog schema={schema} onClose={onClose} onChooseAdvice={onChooseAdvice} />);
  expect(screen.getByText(t("projectOpenReport.noLoadPoints"))).toBeTruthy();
  expect(screen.getByText(t("projectOpenReport.skipped.load-point-without-load", { count: 12 }))).toBeTruthy();
  const use = screen.getByRole("button", { name: t("projectOpenReport.useAdvice") }) as HTMLButtonElement;
  expect(use.disabled).toBe(true);
  const box = (name: string) => screen.getByRole("checkbox", { name: `Calculation ${name}` }) as HTMLInputElement;
  fireEvent.click(box("a"));
  expect(box("b").disabled).toBe(true);
  fireEvent.click(box("c"));
  fireEvent.click(use);
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(onChooseAdvice).toHaveBeenCalledWith(["a", "c"]);
});

test("every reason and count has a text, and a complete file needs no dialog", async () => {
  for (const language of ["en", "nl"]) {
    await i18n.changeLanguage(language);
    for (const reason of ["load-point-without-load", "load-point-incomplete", "cpt-without-position", "cpt-already-in-plan",
      "pile-incomplete", "pile-without-load-point", "pile-without-plan", "several-piles-on-load-point", "advice-row-without-cpt"]) {
      expect(t(`projectOpenReport.skipped.${reason}`, { count: 1 })).toMatch(/^1 /);
      expect(t(`projectOpenReport.skipped.${reason}`, { count: 2 })).toMatch(/^2 /);
    }
  }
  const complete = { ...report, load_points: 1, advice_rows: 1, skipped: [], advice_choice_required: false };
  expect(needsOpenReport(undefined)).toBe(false);
  expect(needsOpenReport({ ...schema, report: complete })).toBe(false);
  expect(needsOpenReport({ ...schema, report: { ...complete, cpts: 0 } })).toBe(true);
  expect(needsOpenReport({ version: null, conflictingVersion: null, package: { path: null, layers: ["base"] } })).toBe(true);
});
