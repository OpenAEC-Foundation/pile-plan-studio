import type { MatchingPoint, PileNumberingRule } from "./exportRevisionContract.ts";

export type PileNumberingMode = "fill" | "renumber" | "clear";

export type PileNumberingRequest = {
  points: MatchingPoint[];
  marks: ReadonlyMap<number, string>;
  selection: number[] | null;
  mode: PileNumberingMode;
  start: string;
  prefix: string;
  suffix: string;
  rule: PileNumberingRule;
};

export type PileNumberChange = {
  id: number;
  before?: string | null;
  after?: string | null;
};

export type PileNumberingPreview = {
  changes: PileNumberChange[];
  skipped_numbers: number;
};
