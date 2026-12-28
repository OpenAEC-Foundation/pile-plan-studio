import { useTranslation } from "react-i18next";
import { Checkbox } from "../../../openaec/react/src/index";
import type { SharedAdvice } from "../../../core/projectDocumentContract.ts";

/** Which foundation advices of a shared project to use. Two with a value for the same place cannot go together. */
export default function SharedAdviceChoice({ advice, chosen, disabled, onChange }: {
  advice: SharedAdvice[];
  chosen: string[];
  disabled: boolean;
  onChange: (paths: string[]) => void;
}) {
  const { t } = useTranslation("common");
  return <fieldset disabled={disabled}>
    <legend>{t("projectOpenReport.chooseTitle")}</legend>
    {advice.map(item => <div key={item.path}>
      <Checkbox label={item.calculation ?? item.name} checked={chosen.includes(item.path)}
        disabled={!chosen.includes(item.path) && item.overlaps.some(path => chosen.includes(path))}
        onChange={event => onChange(event.target.checked
          ? [...chosen, item.path] : chosen.filter(path => path !== item.path))} />
      <small>{[item.pile_type, item.standard,
        item.pile_sizes_mm.length ? `${item.pile_sizes_mm.join(", ")} mm` : null,
        t("projectOpenReport.rows", { count: item.rows }),
      ].filter(Boolean).join(" · ")}</small>
    </div>)}
    {advice.some(item => item.overlaps.length) && <p>{t("projectOpenReport.overlap")}</p>}
  </fieldset>;
}
