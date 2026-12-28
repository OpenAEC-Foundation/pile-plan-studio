import SourceTableEditor from "./SourceTableEditor.tsx";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { AdviceDraft, AdviceSourceDraft } from "../../../domain/imports/adviceImportModel.ts";
import { addAdviceSource, removeAdviceSource, replaceAdviceFile, replaceStoredAdvice, selectUsableAdviceSheets, setAdviceFilePileCount, setAdviceProfile, setAdviceSheetSelection, unselectedUsableAdviceSheets } from "../../../domain/imports/adviceImportModel.ts";
import type { StoredAdviceSource } from "../../../core/adviceImportContract.ts";
import type { ImportProfile } from "../../../core/coreImportContract.ts";
import { importDiagnosticText } from "../../../core/importDiagnosticText.ts";
import { Banner, Button, Checkbox, Heading, Select, Status } from "../../../openaec/react/src/index";
import ImportFileButton from "./ImportFileButton.tsx";
import AdviceImportDiagnostics from "./AdviceImportDiagnostics.tsx";
import NumericValueInput from "../../template/NumericValueInput.tsx";

type Props = { draft: AdviceDraft<File>; onChange: (fn: (d: AdviceDraft<File>) => AdviceDraft<File>) => void;
  refresh: boolean;
  /** Gives the file itself, or the chosen advice of a project file. */
  onPick: (file: File, use: (file: File) => void) => void };

export default function AdviceImportSources({ draft, onChange, refresh, onPick }: Props) {
  const { t } = useTranslation("common");
  const [emptyCards, setEmptyCards] = useState<string[]>([]);
  const [emptyProfiles, setEmptyProfiles] = useState<Record<string, ImportProfile>>({});
  const stored = refresh ? draft.existingSources ?? [] : [];
  const sourceOrder=[...stored.map(s => `stored:${s.id}`),...draft.sources.filter(s => !s.replacementId || !refresh).map(s => s.id)];
  const sourceLabels=Object.fromEntries(sourceOrder.map((id,index) => [id,t("importProject.advice.sourceNumber",{count:index+1})]));
  const jointPreview = draft.previewState.status === "ready" ? draft.previewState.preview : null;
  const overlap = new Set(jointPreview?.overlappingAdviceSourceIds);
  const canSelectMore = draft.sources.some(source => unselectedUsableAdviceSheets(source).length > 0);
  const capLabel = (count: number | null | undefined) => count == null
    ? t("tableImport.allPileCounts")
    : t("importProject.advice.pilesPerCap", { count });
  const alreadyShownDiagnostics = draft.sources.flatMap(source => source.discovery.status === "ready"
    ? [...source.discovery.preview.diagnostics, ...source.discovery.preview.sheets.flatMap(sheet => sheet.diagnostics.slice(0, 1))]
    : []);
  for (const source of draft.sources) if(refresh && source.replacementId) sourceLabels[source.id]=sourceLabels[`stored:${source.replacementId}`];
  const profiles = ["auto", "standard-table", "capacity-columns"].map(value => ({value,
    label: t(`importProject.profile.${value === "auto" ? "automatic" : value === "standard-table" ? "standardTable" : "capacityColumns"}`)}));
  function card(key: string, source?: AdviceSourceDraft<File>, existing?: StoredAdviceSource) {
    const preview = source?.discovery.status === "ready" ? source.discovery.preview : source?.lastPreview??null;
    const sheets = preview?.sheets ?? [];
    const multiple = sheets.length > 1 && !source?.file.name.toLowerCase().endsWith(".csv");
    const selected = sheets.filter(s => !multiple || source?.sheetSelection?.some(v => v.sheetName === s.sheetName));
    const invalid = source?.discovery.status === "failed" || (preview && (sheets.length === 0 || selected.some(s => s.status !== "ready") || preview.diagnostics.some(d => d.severity === "error")));
    const count = selected.reduce((n,s) => n+s.summary.itemCount, 0);
    const fileName = source?.file.name ?? (existing ? existing.fileNames.join(", ") || t("importProject.advice.legacy") : t("importProject.noFile"));
    const profile = source?.requestedProfile ?? emptyProfiles[key] ?? "auto";
    const choose = (file: File) => {
      onChange(d => {
        if (source) return replaceAdviceFile(d, source.id, file);
        if (existing) { const next=replaceStoredAdvice(d, existing.id, file); return setAdviceProfile(next, next.sources.find(s => s.replacementId===existing.id)!.id, profile); }
        const id = crypto.randomUUID();
        return setAdviceProfile(addAdviceSource(d, id, file), id, profile);
      });
      setEmptyCards(cards => cards.filter(v => v !== key));
    };
    return <section key={key} className="project-import-source-card">
      <div className="project-import-source-header">
        <div><Heading>{t("importProject.roles.foundationAdvice")}{sourceOrder.length>1 && (source || existing) ? ` (${sourceLabels[source?.id ?? `stored:${existing!.id}`]})` : ""}</Heading><small>{refresh
          ? t(existing ? "importProject.advice.existing" : "importProject.advice.additional")
          : t("importProject.columns.foundationAdvice")}</small></div>

      </div>
      <div className="project-import-file-row">
        <span className="project-import-file-name" title={fileName}>{fileName}</span>
        <ImportFileButton label={t(source || existing ? "importProject.replace" : "importProject.choose")} projects onFiles={files => onPick(files[0], choose)} />
        <Button className="project-import-remove" disabled={!source && (Boolean(existing) || key === "default")}
          onClick={() => source ? onChange(d => removeAdviceSource(d,source.id)) : setEmptyCards(cards => cards.filter(v => v!==key))}>{t("importProject.remove")}</Button>
      </div>
      {refresh && <small className="advice-import-operation">{t(existing?.combinedLegacy ? "importProject.advice.legacyHelp" : existing ? "importProject.advice.replaceHelp" : "importProject.advice.appendHelp")}</small>}
      {(source || existing) && !(preview && multiple && !selected.length) && <div className="project-import-status" role="status"><Status tone={invalid ? "error" : source && source.discovery.status !== "ready" ? "info" : "success"}>
        {invalid ? source?.discovery.status === "failed" ? source.discovery.message : t("importProject.advice.status.invalid")
          : source && source.discovery.status !== "ready" ? t("importProject.status.analyzing")
          : multiple && !selected.length ? t("importProject.advice.chooseSheets")
          : t("importProject.status.validCount",{count:source ? count : existing!.itemCount})}
      </Status></div>}
      {source&&!preview&&<SourceTableEditor variant="blueprint" role="bearing-capacities" onChange={()=>{}}>
          <Select label={t("importProject.profile.label")} value={profile} options={source?.file.name.toLowerCase().endsWith(".csv") ? profiles.filter(p => p.value !== "capacity-columns") : profiles}
            aria-label={`${t("importProject.profile.label")} ${fileName}`} onChange={event => {
              const value = event.currentTarget.value as ImportProfile;
              if (source) onChange(d => setAdviceProfile(d, source.id, value));
              else setEmptyProfiles(p => ({...p,[key]:value}));
            }} />
      </SourceTableEditor>}
      {preview?.diagnostics.map((d,i) => <Banner tone={d.severity === "error" ? "error" : "warning"} word="" key={i}>{importDiagnosticText(d,t)}</Banner>)}
      {preview && <div className="advice-import-sheet-choice">
        {multiple && <small>{t("importProject.advice.chooseSheets")}</small>}
        {sheets.map(sheet => {
          const selection = source!.sheetSelection?.find(v => v.sheetName===sheet.sheetName);
          return <div className={multiple ? "advice-import-sheet" : "advice-import-single-sheet"} key={sheet.sheetName}>
            <div className="advice-sheet-summary">
              {multiple && <Checkbox label={sheet.sheetName} checked={!!selection} onChange={e => onChange(d => {
                const current = d.sources.find(item => item.id === source!.id)?.sheetSelection ?? [];
                return setAdviceSheetSelection(d, source!.id, e.target.checked
                  ? [...current, { sheetName: sheet.sheetName, profile: sheet.resolvedProfile ?? profile, table: sheet.table?.settings }]
                  : current.filter(item => item.sheetName !== sheet.sheetName));
              })} />}
              {(!multiple || selection) && <span>{capLabel(selection?.table?.pile_count ?? source?.filePileCount)}</span>}
              {multiple && <Status tone={sheet.status === "ready" ? "success" : "warning"}>{t(`importProject.advice.status.${sheet.status}`)}</Status>}
            </div>
            {(!multiple||selection)&&<details className="advice-sheet-editor" open={sheet.status === "ready" ? undefined : true}>
              <summary>{t("tableImport.settings")}</summary>
              <SourceTableEditor variant="blueprint" key={`${source!.id}:${sheet.sheetName}`} preview={sheet.table} diagnostics={sheet.diagnostics} settings={selection?.table} role="bearing-capacities" showAdvicePileCount={source?.filePileCount === undefined && multiple} matrix={(selection?.profile==="auto"||!selection)?sheet.resolvedProfile==="capacity-columns"||sheet.detectedProfile==="capacity-columns":selection.profile==="capacity-columns"}
              csv={source!.file.name.toLowerCase().endsWith(".csv")}
              onChange={table=>onChange(d=>setAdviceSheetSelection(d,source!.id,(source!.sheetSelection??[{sheetName:sheet.sheetName,profile:sheet.resolvedProfile??profile}]).map(v=>v.sheetName===sheet.sheetName?{...v,table,tensionColumn:null}:v)))}>
              <Select label={t("importProject.profile.label")} value={selection?.profile??profile} options={source!.file.name.toLowerCase().endsWith(".csv")?profiles.filter(p=>p.value!=="capacity-columns"):profiles} aria-label={`${t("importProject.profile.label")} ${sheet.sheetName||fileName}`}
                onChange={event=>{const value=event.currentTarget.value;onChange(d=>setAdviceSheetSelection(d,source!.id,(source!.sheetSelection??[{sheetName:sheet.sheetName,profile}]).map(v=>v.sheetName===sheet.sheetName?{...v,profile:value as ImportProfile,table:v.table?{pile_count:v.table.pile_count,fixed_pile_size_mm:value==="capacity-columns"?null:(v.table.fixed_pile_size_mm||null)}:null,tensionColumn:null}:v)));}}/>
              {(selection?.profile==="capacity-columns"||(selection?.profile!=="standard-table"&&sheet.detectedProfile==="capacity-columns"))&&<div><Select label={t("loadDirection.resistanceType")} value={selection?.direction??"compression"} aria-label={`${t("loadDirection.resistanceType")} ${sheet.sheetName||fileName}`}
                options={[{value:"compression",label:t("loadDirection.compressionResistance")},{value:"tension",label:t("loadDirection.tensionResistance")}]}
                onChange={event=>{const value=event.currentTarget.value;onChange(d=>setAdviceSheetSelection(d,source!.id,(source!.sheetSelection??[{sheetName:sheet.sheetName,profile:sheet.resolvedProfile??profile}]).map(v=>v.sheetName===sheet.sheetName?{...v,direction:value as "compression"|"tension",tensionColumn:null}:v)));}}/><small>{t("tableImport.matrixHelp")}</small></div>}
              <small className="source-import-help">{t("loadDirection.designResistanceHelp")}</small>
              </SourceTableEditor>
            </details>}
            {(!multiple || selection) && sheet.diagnostics[0]?.severity === "warning" && <div className="advice-import-primary-diagnostics"><Banner tone="warning" word="">{importDiagnosticText(sheet.diagnostics[0],t)}</Banner></div>}
          </div>;
        })}
      </div>}
      {preview && <details className="advice-import-details"><summary>{t("importProject.advice.details")}</summary>
        {selected.map(sheet => <div key={sheet.sheetName}><strong>{sheet.sheetName}</strong>
          {sheet.status === "ready" && <p>{t("importProject.advice.sheetSummary",{count:sheet.summary.itemCount,cpts:sheet.summary.cptCount,
            sizes:sheet.summary.pileSizesMm.join(", "),min:sheet.summary.minTipLevelMm===null ? "—" : sheet.summary.minTipLevelMm/1000,
            max:sheet.summary.maxTipLevelMm===null ? "—" : sheet.summary.maxTipLevelMm/1000,missing:sheet.summary.missingCellCount})}</p>}
          {sheet.diagnostics.slice(1).map((d,i) => <p key={i}>{importDiagnosticText(d,t)}</p>)}</div>)}
        <small>{t("importProject.advice.unitsAndRange")}</small>
      </details>}
    </section>;
  }
  return <div className="advice-import-sources">
    {draft.sources.length > 0 && <section className="project-import-source-card advice-file-overview">
      <div className="advice-file-overview-heading">
        <Heading>{t("importProject.advice.filesOverview")}</Heading>
        <Button disabled={!canSelectMore} onClick={() => onChange(selectUsableAdviceSheets)}>
          {t("importProject.advice.selectUsableSheets")}
        </Button>
      </div>
      {draft.sources.some(source => overlap.has(source.id)) && <Banner tone="warning" word="">
        {t("importProject.advice.pileCountOverlap")}
      </Banner>}
      {draft.sources.map(source => {
        const sheets = source.discovery.status === "ready" ? source.discovery.preview.sheets : source.lastPreview?.sheets;
        const perSheet = source.filePileCount === undefined;
        const count = source.filePileCount ?? (perSheet && sheets?.length === 1 ? source.sheetSelection?.[0]?.table?.pile_count : null);
        const mode = count != null ? "specific" : perSheet && (sheets?.length ?? 0) > 1 ? "worksheets" : "all";
        const fileName = source.file.name;
        return <div className="advice-file-overview-row" key={source.id}>
          <div><strong>{fileName}</strong>
            {!!source.sheetSelection?.length && <small>{source.sheetSelection.map(sheet =>
              `${sheet.sheetName || fileName}${mode === "worksheets" ? ` (${capLabel(sheet.table?.pile_count)})` : ""}`).join(", ")}</small>}
            {overlap.has(source.id) && <Status tone="warning">{t("importProject.advice.overlappingFile")}</Status>}
          </div>
          <div className="advice-file-overview-controls">
            <Select label={t("tableImport.adviceApplicability")} aria-label={`${t("tableImport.adviceApplicability")} ${fileName}`}
              value={mode} options={[
                ...(sheets?.length === 1 ? [] : [{ value: "worksheets", label: t("importProject.advice.pileCountBySheet") }]),
                { value: "all", label: t("tableImport.allPileCounts") },
                { value: "specific", label: t("tableImport.specificPileCount") },
              ]}
              onChange={event => {
                const value = event.target.value;
                onChange(d => setAdviceFilePileCount(d, source.id, value === "worksheets" ? undefined : value === "all" ? null : 1));
              }} />
            {mode === "specific" && <label className="oa-label"><span>{t("tableImport.capPileCount")}</span>
              <NumericValueInput variant="blueprint" aria-label={`${t("tableImport.capPileCount")} ${fileName}`}
                integer min={1} max={4294967295} value={count ?? 1}
                onNumberChange={value => onChange(d => setAdviceFilePileCount(d, source.id, value))} />
            </label>}
          </div>
        </div>;
      })}
    </section>}
    {stored.map(s => card(`stored:${s.id}`,draft.sources.find(v => v.replacementId===s.id),s))}
    {draft.sources.filter(s => !refresh || !s.replacementId).map(s => card(s.id,s))}
    {!stored.length && !draft.sources.length && card("default")}
    {emptyCards.map(key => card(key))}
    <Button className="advice-import-add" onClick={() => setEmptyCards(cards => [...cards,crypto.randomUUID()])}>{t("importProject.advice.addAdvice")}</Button>
    <small>{t("importProject.advice.assumptions")}</small>
    {draft.previewState.status==="failed" && <Banner tone="error" word="">{draft.previewState.message}</Banner>}
    {draft.previewState.status==="ready" && (draft.sources.length>0 || draft.previewState.preview.conflicts.length>0) && <AdviceImportDiagnostics preview={draft.previewState.preview} sourceLabels={sourceLabels} alreadyShownDiagnostics={alreadyShownDiagnostics} />}
  </div>;
}
