import NumericValueInput from "../../template/NumericValueInput.tsx";
import NumberingDirections from "../shared/NumberingDirections.tsx";
import {useTranslation} from "react-i18next";
import {Checkbox, Select, TextField} from "../../../openaec/react/src/index";
import type {ExportOptions,PileNumberingRule,NumberingDirection} from "../../../core/exportRevisionContract.ts";
import "./exports.css";

export default function ExportSettings({options,onChange,disabled=false,revision=false,firstNewMark,only,preserveMarks=true}: {
  options:ExportOptions;onChange:(options:ExportOptions)=>void;disabled?:boolean;revision?:boolean;firstNewMark?:string;only?:"mark"|"tip_code";preserveMarks?:boolean;
}){
  const {t}=useTranslation("common");
  const preserving=revision&&preserveMarks&&options.mark.revision_mode!=="renumber";
  const rule=options.mark.rule;
  const format=options.mark.revision_format;
  const setFormat=(revision_format:typeof format)=>onChange({...options,mark:{...options.mark,revision_format}});
  const setRule=(patch:Partial<PileNumberingRule>)=>onChange({...options,mark:{...options.mark,rule:{...rule,...patch}}});
  const field=(label:string,children:React.ReactNode)=><label className="oa-label export-field"><span>{t(`exportTools.${label}`)}</span>{children}</label>;
  const content=<fieldset disabled={disabled}>
    {only!=="tip_code"&&(preserving?<p>{t("exportTools.retainedMarks",{number:firstNewMark??"…"})}</p>:!revision&&!only?
      <Checkbox label={t("exportTools.markEnabled")} checked={options.mark.enabled} onChange={e=>onChange({...options,mark:{...options.mark,enabled:e.target.checked}})}/>:null)}
    {revision&&only!=="tip_code"&&<Select label={t("exportTools.markRevisionMode")} value={options.mark.revision_mode??"preserve"}
      options={[{value:"preserve",label:t("exportTools.preserveNumbering")},{value:"renumber",label:t("exportTools.renumberPlan")}]}
      onChange={e=>onChange({...options,mark:{...options.mark,revision_mode:e.target.value as "preserve"|"renumber"}})}/>}
    {revision&&options.mark.revision_mode==="renumber"&&only!=="tip_code"&&<p className="export-help">{t("exportTools.renumberHelp")}</p>}
    {revision&&only!=="tip_code"&&<div className="export-controls-grid">
      {!preserving&&field("firstMark",<NumericValueInput integer min={1} max={4294967295} step={1} value={options.mark.start} onNumberChange={start=>onChange({...options,mark:{...options.mark,start}})}/>)}
      <Checkbox label={t("exportTools.customNumberFormat")} checked={!!format}
        onChange={e=>setFormat(e.target.checked?{prefix:"",width:1,suffix:""}:undefined)}/>
      {format&&<>
        <TextField label={t("pileNumbering.prefix")} value={format.prefix} onChange={e=>setFormat({...format,prefix:e.target.value})}/>
        {field("minimumDigits",<NumericValueInput integer min={1} max={10} step={1} value={format.width} onNumberChange={width=>setFormat({...format,width})}/>)}
        <TextField label={t("pileNumbering.suffix")} value={format.suffix} onChange={e=>setFormat({...format,suffix:e.target.value})}/>
      </>}
      <NumberingDirections rule={rule} onChange={setRule} />
      {field(rule.axis==="y"?"rowTolerance":"columnTolerance",<NumericValueInput min={0} step="any" value={rule.tolerance_mm} onNumberChange={tolerance_mm=>setRule({tolerance_mm})}/>)}
    </div>}
    {!only&&!revision&&<Checkbox label={t("exportTools.codeEnabled")} checked={options.tip_code.enabled} onChange={e=>onChange({...options,tip_code:{...options.tip_code,enabled:e.target.checked}})}/>}
    {(only==="tip_code"||(!only&&(revision||options.tip_code.enabled)))&&<div className="export-controls-grid">
      <Select label={t("exportTools.codeSequence")} value={options.tip_code.sequence} options={[{value:"letters",label:"A, B, C, …"},{value:"numbers",label:"1, 2, 3, …"}]}
        onChange={e=>onChange({...options,tip_code:{...options.tip_code,enabled:true,sequence:e.target.value as "letters"|"numbers"}})}/>
      <Select label={t("exportTools.codeDirection")} value={options.tip_code.direction} options={[{value:"descending",label:t("exportTools.highLow")},{value:"ascending",label:t("exportTools.lowHigh")}]}
        onChange={e=>onChange({...options,tip_code:{...options.tip_code,enabled:true,direction:e.target.value as NumberingDirection}})}/>
    </div>}
  </fieldset>;
  return only?<div className="export-numbering-options">{content}</div>:<details className="export-settings"><summary>{t("exportTools.numberingSettings")}</summary>{content}</details>;
}
