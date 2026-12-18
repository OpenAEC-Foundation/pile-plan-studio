import { useTranslation } from "react-i18next";
import { Select } from "../../../openaec/react/src/index";
import type { NumberingDirection, PileNumberingRule } from "../../../core/exportRevisionContract.ts";

export default function NumberingDirections({ rule, onChange }: {
  rule: PileNumberingRule;
  onChange: (patch: Partial<PileNumberingRule>) => void;
}) {
  const { t } = useTranslation("common");
  return <>
    <Select label={t("exportTools.axis")} value={rule.axis}
      options={[{ value: "y", label: t("exportTools.rows") }, { value: "x", label: t("exportTools.columns") }]}
      onChange={e => onChange({ axis: e.target.value as "x" | "y" })} />
    <Select label={t("exportTools.xDirection")} value={rule.x_direction}
      options={[{ value: "ascending", label: t("exportTools.leftRight") }, { value: "descending", label: t("exportTools.rightLeft") }]}
      onChange={e => onChange({ x_direction: e.target.value as NumberingDirection })} />
    <Select label={t("exportTools.yDirection")} value={rule.y_direction}
      options={[{ value: "descending", label: t("exportTools.topBottom") }, { value: "ascending", label: t("exportTools.bottomTop") }]}
      onChange={e => onChange({ y_direction: e.target.value as NumberingDirection })} />
  </>;
}
