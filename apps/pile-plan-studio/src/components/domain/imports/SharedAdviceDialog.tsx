import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Dialog } from "../../../openaec/react/src/index";
import type { SharedAdvice } from "../../../core/projectDocumentContract.ts";
import SharedAdviceChoice from "../project/SharedAdviceChoice.tsx";
import "../project/ProjectOpenReportDialog.css";

export default function SharedAdviceDialog({ advice, onClose, onChoose }: {
  advice: SharedAdvice[];
  onClose: () => void;
  onChoose: (paths: string[]) => void;
}) {
  const { t } = useTranslation("common");
  const [chosen, setChosen] = useState<string[]>([]);
  return <div className="project-open-report" onKeyDown={event => event.stopPropagation()}>
    <Dialog open title={t("importProject.shared.title")} onClose={onClose} actions={<>
      <Button onClick={onClose}>{t("cancel")}</Button>
      <Button kind="primary" disabled={!chosen.length} onClick={() => onChoose(chosen)}>{t("projectOpenReport.useAdvice")}</Button>
    </>}>
      <div className="project-open-report-body">
        <SharedAdviceChoice advice={advice} chosen={chosen} disabled={false} onChange={setChosen} />
      </div>
    </Dialog>
  </div>;
}
