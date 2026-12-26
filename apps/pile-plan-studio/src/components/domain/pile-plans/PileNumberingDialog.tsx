import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { usePileNumberingPreview } from "../../../app/project/usePileNumberingPreview.ts";
import { DEFAULT_EXPORT_OPTIONS } from "../../../core/exportRevisionContract.ts";
import type { PileNumberChange, PileNumberingMode, PileNumberingRequest } from "../../../core/pileNumbering.ts";
import type { NumberingScope } from "../../../domain/pile-plans/pileNumbering.ts";
import { Button, Dialog, OpenAECProvider, Select, TextField } from "../../../openaec/react/src/index";
import spriteUrl from "../../../openaec/studioSprite.ts";
import NumberingDirections from "../shared/NumberingDirections.tsx";
import "./PileNumberingDialog.css";

type Props = {
  scope: NumberingScope;
  current: boolean;
  onClose: () => void;
  onApply: (changes: PileNumberChange[], request: PileNumberingRequest) => void;
};

export default function PileNumberingDialog({ scope, current, onClose, onApply }: Props) {
  const { t } = useTranslation("common");
  const [selectedOnly, setSelectedOnly] = useState(scope.selection.length > 0);
  const [mode, setMode] = useState<PileNumberingMode>("fill");
  const [start, setStart] = useState("1");
  const [prefix, setPrefix] = useState("");
  const [suffix, setSuffix] = useState("");
  const [rule, setRule] = useState(DEFAULT_EXPORT_OPTIONS.mark.rule);
  const [tolerance, setTolerance] = useState(String(rule.tolerance_mm));
  const clearing = mode === "clear";
  const toleranceMm = clearing ? 0 : Number(tolerance.replace(",", "."));
  const invalidTolerance = !clearing && (!tolerance.trim() || !Number.isFinite(toleranceMm) || toleranceMm < 0);
  const request = useMemo(() => !current || invalidTolerance ? null : ({
    points: scope.points, marks: scope.plan.revitMarksByLoadPoint ?? new Map<number, string>(),
    selection: selectedOnly ? scope.selection : null, mode, start, prefix, suffix, rule: { ...rule, tolerance_mm: toleranceMm },
  }), [current, invalidTolerance, scope, selectedOnly, mode, start, prefix, suffix, rule, toleranceMm]);
  const result = usePileNumberingPreview(request);
  const error = !current ? "projectEdit.projectChanged"
    : invalidTolerance ? "exportTools.errors.invalid_numbering_tolerance" : result?.error;
  const preview = result?.preview;
  const changes = preview?.changes;
  return <OpenAECProvider sprite={spriteUrl}>
    <div className="oa-app pile-numbering" onKeyDown={event => event.stopPropagation()}>
      <Dialog open title={t("pileNumbering.title")} onClose={onClose} actions={<>
        <Button onClick={onClose}>{t("cancel")}</Button>
        <Button kind="primary" disabled={!changes?.length} onClick={() => changes?.length && request && onApply(changes, request)}>
          {t(clearing ? "pileNumbering.clearAction" : "pileNumbering.assign")}
        </Button>
      </>}>
        <p className="oa-secondary">{scope.plan.name}</p>
        <div className="pile-numbering-fields">
          <Select label={t("pileNumbering.scope")} value={selectedOnly ? "selection" : "all"}
            options={[
              ...(scope.selection.length ? [{ value: "selection", label: t("pileNumbering.selection", { count: scope.selection.length }) }] : []),
              { value: "all", label: t("pileNumbering.all", { count: scope.points.length }) },
            ]} onChange={e => setSelectedOnly(e.target.value === "selection")} />
          <Select label={t("pileNumbering.mode")} value={mode}
            options={["fill", "renumber", "clear"].map(value => ({ value, label: t(`pileNumbering.${value}`) }))}
            onChange={e => setMode(e.target.value as PileNumberingMode)} />
          {!clearing && <>
            <div className="pile-numbering-format">
              <TextField label={t("pileNumbering.prefix")} placeholder="P-" value={prefix} onChange={e => setPrefix(e.target.value)} />
              <TextField label={t("exportTools.firstMark")} inputMode="numeric" maxLength={10}
                value={start} onChange={e => setStart(e.target.value)} />
              <TextField label={t("pileNumbering.suffix")} placeholder="-A" value={suffix} onChange={e => setSuffix(e.target.value)} />
            </div>
            <NumberingDirections rule={rule} onChange={patch => setRule({ ...rule, ...patch })} />
            <TextField label={t(rule.axis === "y" ? "exportTools.rowTolerance" : "exportTools.columnTolerance")}
              inputMode="decimal" value={tolerance} onChange={e => setTolerance(e.target.value)} />
          </>}
        </div>
        <div className="pile-numbering-summary" role="status">
          {error ? t(error) : !preview ? t("pileNumbering.loading") : <>
            <strong>{t("pileNumbering.changes", { count: preview.changes.length })}</strong>
            {preview.skipped_numbers > 0 && <span>{t("pileNumbering.skipped", { count: preview.skipped_numbers })}</span>}
          </>}
        </div>
        {changes && changes.length > 0 && <NumberingTable changes={changes} />}
      </Dialog>
    </div>
  </OpenAECProvider>;
}

function NumberingTable({ changes }: { changes: PileNumberChange[] }) {
  const { t } = useTranslation("common");
  const [limit, setLimit] = useState(100);
  return <div className="pile-numbering-table">
    <table>
      <thead><tr>
        <th>{t("pileNumbering.location")}</th>
        <th>{t("pileNumbering.before")}</th>
        <th>{t("pileNumbering.after")}</th>
      </tr></thead>
      <tbody>{changes.slice(0, limit).map(row => <tr key={row.id}>
        <td>{row.id}</td><td>{row.before ?? "—"}</td><td><strong>{row.after ?? "—"}</strong></td>
      </tr>)}</tbody>
    </table>
    {changes.length > limit && <Button compact onClick={() => setLimit(limit + 100)}>{t("pileNumbering.more")}</Button>}
  </div>;
}
