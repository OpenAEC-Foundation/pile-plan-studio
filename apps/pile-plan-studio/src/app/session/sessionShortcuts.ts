import { flushSync } from "react-dom";
import { giveDrafts } from "../../openaec-kit/draft.ts";
import type { PointerEvent as ReactPointerEvent } from "react";
import { classifyAppShortcut } from "../../domain/workspace/appShortcuts.ts";
import { DEFAULT_INTERFACE_SCALE, stepInterfaceScale } from "../../domain/settings/interfaceScale.ts";

type Dependencies = {
  isDesktop: boolean;
  canOpen?: boolean;
  saveInFlight: { current: boolean };
  save: () => (() => Promise<unknown>) | null;
  open: () => (() => void) | null;
  currentScale: () => number;
  applyScale: (scale: number) => void;
};

// A cost field validates asynchronously, including when a pointer gesture
// already blurred it before the Save or Close request arrived.
const pending = new Set<Promise<unknown>>();
export function trackFieldEdit<T>(edit: Promise<T>) {
  pending.add(edit);
  const done = () => pending.delete(edit);
  void edit.then(done, done);
  return edit;
}

export async function finishPendingFields() {
  for (;;) {
    flushSync(() => giveDrafts());
    if (!pending.size) return;
    await Promise.all(pending);
  }
}

// A canvas can prevent a native focus change. A stepper still belongs to
// the field under edit, so it must not submit an intermediate number.
export function finishField(event?: PointerEvent) {
  const active = document.activeElement;
  if (event && (event.button !== 0 || event.target === active)) return;
  if (event?.target instanceof Node && active?.closest(".oa-number-input")?.contains(event.target)) return;
  flushSync(() => giveDrafts());
}

export function createAppShortcutHandler(dependencies: Dependencies) {
  return (event: KeyboardEvent) => {
    const action = classifyAppShortcut(event, dependencies.isDesktop, dependencies.canOpen);
    if (!action) return;
    event.preventDefault();
    if (!dependencies.isDesktop && (action === "save" || action === "open")) finishField();
    if (action === "save") {
      const save = dependencies.save();
      if (dependencies.saveInFlight.current || !save) return;
      dependencies.saveInFlight.current = true;
      void save().finally(() => { dependencies.saveInFlight.current = false; });
      return;
    }
    if (action === "open") {
      const open = dependencies.open();
      if (open) void open();
      return;
    }
    const scale = action === "zoom-reset" ? DEFAULT_INTERFACE_SCALE
      : stepInterfaceScale(dependencies.currentScale(), action === "zoom-in" ? 1 : -1);
    dependencies.applyScale(scale);
  };
}

export function dispatchHistoryShortcut(event: KeyboardEvent, request: (action: "undo" | "redo") => void) {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || isEditableTarget(event.target)) return;
  const key = event.key.toLowerCase();
  if (key === "z" && !event.shiftKey) {
    event.preventDefault(); request("undo");
  } else if (key === "y" || (key === "z" && event.shiftKey)) {
    event.preventDefault(); request("redo");
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (
    target.matches("input:not([type='range']), textarea, select") || target.isContentEditable
  );
}

const POINTER_FOCUS_CONTROL_SELECTOR = "button, [role='option'], [role='tab'], [role='row'][tabindex='0']";
export function releasePointerActivatedControlFocus(event: ReactPointerEvent<HTMLDivElement>) {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const control = target.closest<HTMLElement>(POINTER_FOCUS_CONTROL_SELECTOR);
  if (control && event.currentTarget.contains(control)) control.blur();
}
