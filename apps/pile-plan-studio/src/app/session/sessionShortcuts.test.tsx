import { createSiteMcpTools } from "../supercloud/siteMcpTools.ts";
import { useDraft } from "../../openaec-kit/useDraft.ts";
import { useState } from "react";
import { act, fireEvent, render } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { DraftNumberField } from "../../components/domain/right-panel/PanelControls.tsx";
import { execute, mayClose, startSession } from "../../openaec-kit/session.ts";
import { finishPendingFields, trackFieldEdit, finishField, createAppShortcutHandler, dispatchHistoryShortcut, releasePointerActivatedControlFocus } from "./sessionShortcuts.ts";

test("save shortcut uses the current action and suppresses concurrent saves until completion", async () => {
  let resolve!: () => void;
  let action = vi.fn(() => new Promise<void>(done => { resolve = done; }));
  const handler = createAppShortcutHandler({ isDesktop: true, saveInFlight: { current: false },
    save: () => action, open: () => null, currentScale: () => 100, applyScale: vi.fn() });
  const key = () => new KeyboardEvent("keydown", { key: "s", ctrlKey: true, cancelable: true });
  const event = key(); handler(event); handler(key()); expect(event.defaultPrevented).toBe(true); expect(action).toHaveBeenCalledOnce();
  await act(async () => resolve()); action = vi.fn().mockResolvedValue(undefined);
  handler(key()); expect(action).toHaveBeenCalledOnce(); await act(async () => {});
});
test("open and desktop zoom shortcuts read current callbacks and current scale", () => {
  const open = vi.fn(), scale = vi.fn(); let current = 100;
  const handler = createAppShortcutHandler({ isDesktop: true, saveInFlight: { current: false },
    save: () => null, open: () => open, currentScale: () => current, applyScale: scale });
  handler(new KeyboardEvent("keydown", { key: "o", ctrlKey: true })); expect(open).toHaveBeenCalledOnce();
  handler(new KeyboardEvent("keydown", { key: "+", ctrlKey: true })); expect(scale).toHaveBeenLastCalledWith(110);
  current = 150; handler(new KeyboardEvent("keydown", { key: "-", ctrlKey: true })); expect(scale).toHaveBeenLastCalledWith(140);
  handler(new KeyboardEvent("keydown", { key: "0", ctrlKey: true })); expect(scale).toHaveBeenLastCalledWith(100);
});
test("browser Ctrl+O invokes the file picker synchronously", () => {
  const open = vi.fn();
  const handler = createAppShortcutHandler({ isDesktop: false, canOpen: true, saveInFlight: { current: false },
    save: () => null, open: () => open, currentScale: () => 100, applyScale: vi.fn() });
  const event = new KeyboardEvent("keydown", { key: "o", ctrlKey: true, cancelable: true });
  handler(event);
  expect(event.defaultPrevented).toBe(true);
  expect(open).toHaveBeenCalledOnce();
});
test("history shortcuts respect editors, allow sliders, and recognize both redo bindings", () => {
  const request = vi.fn(); const view = render(<div onKeyDown={event => dispatchHistoryShortcut(event.nativeEvent, request)}>
    <input aria-label="Text" /><input aria-label="Slider" type="range" /><textarea /><button>Action</button>
  </div>);
  const text = view.container.querySelector('input:not([type="range"])')!;
  fireEvent.keyDown(text, { key: "z", ctrlKey: true }); expect(request).not.toHaveBeenCalled();
  fireEvent.keyDown(view.container.querySelector("textarea")!, { key: "z", metaKey: true }); expect(request).not.toHaveBeenCalled();
  const slider = view.container.querySelector('input[type="range"]')!;
  fireEvent.keyDown(slider, { key: "z", ctrlKey: true }); expect(request).toHaveBeenLastCalledWith("undo");
  fireEvent.keyDown(slider, { key: "z", metaKey: true, shiftKey: true }); expect(request).toHaveBeenLastCalledWith("redo");
  fireEvent.keyDown(slider, { key: "y", ctrlKey: true }); expect(request).toHaveBeenCalledTimes(3);
  fireEvent.keyDown(slider, { key: "z", ctrlKey: true, altKey: true }); expect(request).toHaveBeenCalledTimes(3);
});
test("pointer activation releases control focus but preserves focus in text editors", () => {
  const view = render(<div onPointerUpCapture={releasePointerActivatedControlFocus}>
    <button><span>Action</span></button><input />
  </div>);
  const button = view.container.querySelector("button")!; button.focus(); fireEvent.pointerUp(button.firstChild!);
  expect(document.activeElement).not.toBe(button);
  const input = view.container.querySelector("input")!; input.focus(); fireEvent.pointerUp(input);
  expect(document.activeElement).toBe(input);
});

function Draft({ commit }: { commit: (text: string) => void }) {
  const draft = useDraft({ of: "distance", shown: "old", commit });
  return <input {...draft} />;
}

test.each(["save", "close", "canvas", "blur"])("commit the focused field once before %s", async action => {
  const events: string[] = [];
  const screen = render(<div onKeyDown={event => event.stopPropagation()}>
    <Draft commit={text => events.push(text)} />
    <canvas onPointerDown={event => event.preventDefault()} />
  </div>);
  const field = screen.getByDisplayValue("old");
  const handler = createAppShortcutHandler({ isDesktop: false, saveInFlight: { current: false },
    save: () => async () => { events.push("save"); }, open: () => null, currentScale: () => 100, applyScale: vi.fn() });
  window.addEventListener("keydown", handler, true);
  document.addEventListener("pointerdown", finishField, true);
  try {
    field.focus();
    fireEvent.change(field, { target: { value: "edited" } });
    if (action === "save") fireEvent.keyDown(field, { key: "s", ctrlKey: true });
    if (action === "close") { await act(finishPendingFields); events.push("close"); }
    if (action === "canvas") fireEvent.pointerDown(screen.container.querySelector("canvas")!, { button: 0 });
    if (action === "blur") field.blur();
    expect(events).toEqual(["edited", ...(["save", "close"].includes(action) ? [action] : [])]);
    finishField();
    expect(events.filter(value => value === "edited")).toHaveLength(1);
  } finally {
    window.removeEventListener("keydown", handler, true);
    document.removeEventListener("pointerdown", finishField, true);
    screen.unmount();
  }
});

test("stepping inside an edited distance stays one commit and bad native input cannot reset it to zero", () => {
  const commit = vi.fn();
  const screen = render(<DraftNumberField variant="blueprint" ariaLabel="Distance" label="Distance"
    value={3} emptyValue={0} step={1} min={0} suffix="m" onCommit={commit} />);
  const field = screen.getByRole("spinbutton") as HTMLInputElement;
  const arrow = screen.getAllByRole("button")[0]!;
  document.addEventListener("pointerdown", finishField, true);
  try {
    field.focus();
    fireEvent.change(field, { target: { value: "12" } });
    fireEvent.pointerDown(arrow, { button: 0 });
    fireEvent.pointerUp(arrow);
    expect(commit).not.toHaveBeenCalled();
    act(() => finishField());
    expect(commit).toHaveBeenCalledTimes(1);
    field.focus();
    fireEvent.change(field, { target: { value: "" } });
    Object.defineProperty(field, "validity", { value: { badInput: true } });
    act(() => finishField());
    expect(commit).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe("");
    fireEvent.blur(field);
    expect(field.value).toBe("3");
  } finally {
    document.removeEventListener("pointerdown", finishField, true);
    screen.unmount();
  }
});

test("browser Ctrl+S serializes the distance committed by the focused field", async () => {
  let snapshot = "";
  let save!: () => Promise<void>;
  function Panel() {
    const [distance, setDistance] = useState(1.2);
    save = async () => { snapshot = JSON.stringify({ distance }); };
    return <DraftNumberField variant="blueprint" ariaLabel="Distance" label="Distance"
      value={distance} emptyValue={0} step={0.1} min={0} suffix="m" onCommit={setDistance} />;
  }
  const screen = render(<Panel />);
  const handler = createAppShortcutHandler({ isDesktop: false, saveInFlight: { current: false },
    save: () => save, open: () => null, currentScale: () => 100, applyScale: vi.fn() });
  window.addEventListener("keydown", handler, true);
  try {
    const field = screen.getByRole("spinbutton");
    field.focus();
    fireEvent.change(field, { target: { value: "7.5" } });
    fireEvent.keyDown(field, { key: "s", ctrlKey: true });
    await act(async () => {});
    expect(JSON.parse(snapshot)).toEqual({ distance: 7.5 });
  } finally {
    window.removeEventListener("keydown", handler, true);
  }
});

test("Save waits for asynchronous validation even if a pointer has already blurred the cost field", async () => {
  let release!: () => void;
  let cost = 100;
  const validation = new Promise<void>(resolve => { release = resolve; });
  const view = render(<input defaultValue="200" onBlur={event => {
    const next = Number(event.currentTarget.value);
    trackFieldEdit(validation.then(() => { cost = next; }));
  }} />);
  const field = view.getByRole("textbox");
  field.focus();
  field.blur();
  const snapshots: number[] = [];
  const save = finishPendingFields().then(() => snapshots.push(cost));
  await Promise.resolve();
  expect(snapshots).toEqual([]);
  release();
  await save;
  expect(snapshots).toEqual([200]);
});

test.each(["assistant", "close"])("%s waits for one field command, even when the session checks again", async action => {
  const changes: string[] = [];
  let distance = "1.2";
  const mayDrop = vi.fn(async () => false);
  await startSession({
    commands: ["test.write", "test.read"].map(id => ({
      id, description: id, changes: id === "test.write", needsApp: false,
      params: { type: "object", properties: { distance: { type: "string" } }, additionalProperties: false },
    })),
    module: {
      create() {}, open(text) { distance = text; }, write: () => distance,
      async run(id, params) {
        if (id === "test.write") {
          await Promise.resolve();
          distance = String(params.distance);
          changes.push(distance);
        }
        return distance;
      },
    },
    mayDrop, say: vi.fn(),
  });
  const screen = render(<Draft commit={distance => execute("test.write", { distance })} />);
  const field = screen.getByRole("textbox");
  field.focus();
  fireEvent.change(field, { target: { value: "7.5" } });
  if (action === "assistant") expect(await execute("test.read", {}, "assistant")).toBe("7.5");
  else {
    expect(await mayClose()).toBe(false);
    expect(mayDrop).toHaveBeenCalledOnce();
  }
  expect(document.activeElement).toBe(field);
  fireEvent.blur(field);
  expect(changes).toEqual(["7.5"]);
});

test("embedded assistant reads the latest typed distance and can change it without a stale blur", async () => {
  const writes: number[] = [];
  let distance = 1.2;
  let change!: (next: number) => void;
  function Panel() {
    const [value, set] = useState(1.2);
    distance = value;
    change = set;
    return <DraftNumberField variant="blueprint" ariaLabel="Distance" label="Distance"
      value={value} emptyValue={0} step={0.1} min={0} suffix="m" onCommit={next => { writes.push(next); set(next); }} />;
  }
  const screen = render(<Panel />);
  const tools = createSiteMcpTools(async body => {
    if (JSON.parse(body).params.name === "pile_set_grouping_settings") change(8);
    return JSON.stringify({ result: { structuredContent: { distance } } });
  });
  const field = screen.getByRole("spinbutton") as HTMLInputElement;
  field.focus();
  fireEvent.change(field, { target: { value: "7.5" } });
  await act(async () => { expect(await tools.run("pileplan_project_overview")).toEqual({ distance: 7.5 }); });
  expect(document.activeElement).toBe(field);
  await act(async () => { await tools.run("pileplan_set_grouping_settings", { max_edge_distance_m: 8 }); });
  expect(field.value).toBe("8");
  fireEvent.blur(field);
  expect(writes).toEqual([7.5]);
});

test("a typed edit is handed over when the panel unmounts without blur", () => {
  const commit = vi.fn();
  const screen = render(<DraftNumberField variant="blueprint" ariaLabel="Distance" label="Distance"
    value={1} emptyValue={0} step={0.1} min={0} suffix="m" onCommit={commit} />);
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "7.5" } });
  screen.unmount();
  expect(commit).toHaveBeenCalledExactlyOnceWith(7.5);
});
