import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Banner, Button, Checkbox, Dialog, OpenAECProvider } from "../../../openaec/react/src/index";
import type { ProjectOpenReport, SharedAdvice } from "../../../core/projectDocumentContract.ts";
import type { ProjectFileSchema } from "../../../domain/project/openedProject.ts";
import spriteUrl from "../../../openaec/studioSprite.ts";
import "../../../openaec/openaec-components.css";
import "./ProjectOpenReportDialog.css";

const FOUND = ["pile_plans", "planned_piles", "load_points", "cpts", "advice_rows", "model_piles"] as const;

/** A complete file of this application, or one that was explained before, needs no dialog. */
export function needsOpenReport(schema: ProjectFileSchema | undefined): boolean {
  const report = schema?.report;
  return !!schema?.package || !!report && (report.advice_choice_required || report.skipped.length > 0
    || !!schema?.sharedWithoutPlan && !(report.load_points && report.cpts && report.advice_rows));
}

export default function ProjectOpenReportDialog({ schema, readOnly = false, onClose, onChooseAdvice }: {
  schema: ProjectFileSchema;
  readOnly?: boolean;
  onClose: () => void;
  onChooseAdvice: (advice: string[]) => Promise<boolean>;
}) {
  const { t } = useTranslation("common");
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const report: ProjectOpenReport | undefined = schema.report;
  const choosing = !!report?.advice_choice_required && !readOnly;
  const unavailable = (advice: SharedAdvice) => !chosen.includes(advice.path)
    && advice.overlaps.some(path => chosen.includes(path));
  const choose = async () => {
    setBusy(true);
    try { if (await onChooseAdvice(chosen)) onClose(); }
    finally { setBusy(false); }
  };

  return <OpenAECProvider sprite={spriteUrl}>
    <div className="oa-app project-open-report" onKeyDown={event => event.stopPropagation()}>
      <Dialog open title={t("projectOpenReport.title")} onClose={() => { if (!busy) onClose(); }} actions={choosing ? <>
        <Button disabled={busy} onClick={onClose}>{t("projectOpenReport.withoutAdvice")}</Button>
        <Button kind="primary" disabled={busy || !chosen.length} onClick={() => void choose()}>{t("projectOpenReport.useAdvice")}</Button>
      </> : <Button kind="primary" onClick={onClose}>{t("close")}</Button>}>
        <div className="project-open-report-body">
          {schema.package && <Banner tone="info" word="">
            {t("projectOpenReport.package", { count: schema.package.layers.length })}
          </Banner>}
          {report && <>
            <dl>{FOUND.map(key => <div key={key}><dt>{t(`projectOpenReport.found.${key}`)}</dt><dd>{report[key]}</dd></div>)}</dl>
            {!report.load_points && <p>{t("projectOpenReport.noLoadPoints")}</p>}
            {!report.cpts && <p>{t("projectOpenReport.noCpts")}</p>}
            {!report.advice_rows && !report.advice_choice_required && <p>{t("projectOpenReport.noAdvice")}</p>}
            {schema.sharedWithoutPlan && <p>{t("ifcxSharedWithoutPlan")}</p>}
            {report.skipped.length > 0 && <section>
              <h3>{t("projectOpenReport.skippedTitle")}</h3>
              <ul>{report.skipped.map(({ reason, count, paths }) => <li key={reason}>
                {t(`projectOpenReport.skipped.${reason}`, { count })}
                <small>{paths.join(", ")}{count > paths.length ? ", …" : ""}</small>
              </li>)}</ul>
            </section>}
            {choosing && <fieldset disabled={busy}>
              <legend>{t("projectOpenReport.chooseTitle")}</legend>
              {report.advice.map(advice => <div key={advice.path}>
                <Checkbox label={advice.calculation ?? advice.name} checked={chosen.includes(advice.path)}
                  disabled={unavailable(advice)}
                  onChange={event => { const { checked } = event.target; setChosen(paths => checked
                    ? [...paths, advice.path] : paths.filter(path => path !== advice.path)); }} />
                <small>{[advice.pile_type, advice.standard,
                  advice.pile_sizes_mm.length ? `${advice.pile_sizes_mm.join(", ")} mm` : null,
                  t("projectOpenReport.rows", { count: advice.rows }),
                ].filter(Boolean).join(" · ")}</small>
              </div>)}
              {report.advice.some(advice => advice.overlaps.length) && <p>{t("projectOpenReport.overlap")}</p>}
            </fieldset>}
          </>}
        </div>
      </Dialog>
    </div>
  </OpenAECProvider>;
}
