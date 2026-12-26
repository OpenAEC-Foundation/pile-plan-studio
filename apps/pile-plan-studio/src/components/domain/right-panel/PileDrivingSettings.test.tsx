import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import type { PileDrivingCheckSettings } from "../../../core/pileDrivingCoreClient.ts";
import i18n from "../../../i18n/config.ts";
import { PileDrivingSettings } from "./PileDrivingChecks.tsx";

const settings: PileDrivingCheckSettings = {
  minimum_end_blows: 0, end_window_increments: 2, energy_window_increments: 4,
  neighborhood_window_increments: 6, neighborhood_minimum_peers: 3,
  neighborhood_cpt_matching: "allow-one-missing", maximum_end_drop: 0,
  length_tolerance_mm: 0, level_tolerance_mm: 0, neighborhood_tolerance_pct: 10,
  peer_energy_spread_kj: 0, target_energy_tolerance_kj: 0,
  expected_energy: [{ pile_size_mm: 290, energy_kj: 35.5 }],
};

function renderSettings(readOnly = false) {
  const apply = vi.fn();
  render(<PileDrivingSettings settings={settings} pileSizes={[290]} readOnly={readOnly} onApply={apply} />);
  fireEvent.click(screen.getByText(/Check settings|Controle-instellingen/, { selector: "summary" }));
  const input = screen.getByRole<HTMLInputElement>("spinbutton", { name: /(?:Target energy for|Doelenergie voor) 290 mm/ });
  return { input, apply, submit: () => fireEvent.submit(input.form!) };
}

test("target energy arrows round to the native whole-number grid with zero as minimum", () => {
  const { input, apply, submit } = renderSettings();
  expect(input.min).toBe("0");
  fireEvent.keyDown(input, { key: "ArrowUp" });
  expect(input.value).toBe("36");
  fireEvent.change(input, { target: { value: "35.5" } });
  fireEvent.keyDown(input, { key: "ArrowDown" });
  expect(input.value).toBe("35");
  submit();
  expect(apply).toHaveBeenCalledExactlyOnceWith({ ...settings,
    expected_energy: [{ pile_size_mm: 290, energy_kj: 35 }],
  });
});

test.each([
  ["en", "Target energy must be greater than zero."],
  ["nl", "De doelenergie moet groter dan nul zijn."],
])("target energy rejects zero and negatives with an accessible %s error and recovers", async (language, message) => {
  await i18n.changeLanguage(language);
  const { input, apply, submit } = renderSettings();
  for (const value of ["0", "-1"]) {
    fireEvent.change(input, { target: { value } });
    const error = screen.getByText(message);
    expect(input.getAttribute("aria-describedby")).toBe(error.id);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.validationMessage).toBe(message);
    expect(input.form?.checkValidity()).toBe(false);
    submit();
    expect(apply).not.toHaveBeenCalled();
  }
  fireEvent.change(input, { target: { value: "0.0000001" } });
  expect(screen.queryByText(message)).toBeNull();
  expect(input.getAttribute("aria-invalid")).toBeNull();
  expect(input.form?.checkValidity()).toBe(true);
  submit();
  expect(apply).toHaveBeenCalledExactlyOnceWith({ ...settings,
    expected_energy: [{ pile_size_mm: 290, energy_kj: 0.0000001 }],
  });
});

test("clearing target energy clears its error and removes the target on apply", () => {
  const { input, apply, submit } = renderSettings();
  fireEvent.change(input, { target: { value: "0" } });
  expect(input.checkValidity()).toBe(false);
  fireEvent.change(input, { target: { value: "" } });
  expect(input.checkValidity()).toBe(true);
  expect(screen.queryByText("Target energy must be greater than zero.")).toBeNull();
  submit();
  expect(apply).toHaveBeenCalledExactlyOnceWith({ ...settings, expected_energy: [] });
});

test("read-only driving settings cannot be applied", () => {
  const { input, apply, submit } = renderSettings(true);
  expect(input.readOnly).toBe(true);
  submit();
  expect(apply).not.toHaveBeenCalled();
});
