import { useDraft } from "../../../openaec-kit/useDraft.ts";
import {useLayoutEffect,useState,useRef} from "react";
import {useTranslation} from "react-i18next";
import { NumberInput } from "../NumberInput.tsx";
import { Button } from "../../../openaec/react/src/index";

type Props={label:string;value:number;min:number;max:number;suffix?:string;onCommit:(value:number)=>void};

export default function RibbonNumericValue({label,value,min,max,suffix="%",onCommit}:Props){
  const {t}=useTranslation("ribbon");
  const [editing,setEditing]=useState(false);
  const input = useRef<HTMLInputElement>(null);
  const { onChange, ...draft } = useDraft({
    of: label, shown: String(value),
    valid: text => !!text.trim() && Number.isFinite(Number(text)),
    commit: text => onCommit(Math.max(min, Math.min(max, Math.round(Number(text))))),
  });
  useLayoutEffect(()=>{
    if(editing){input.current?.focus();input.current?.select();}
  },[editing]);
  if(editing)return <span className="ribbon-numeric-editor">
    <NumberInput inputRef={input} compact type="number" inputMode="numeric" aria-label={label} min={min} max={max} step="1"
      {...draft} onValueChange={onChange} onBlur={() => { draft.onBlur(); setEditing(false); }}
      onKeyDown={event=>{
        event.stopPropagation();
        draft.onKeyDown(event);
        if(event.key==="Enter"||event.key==="Escape"){event.preventDefault();setEditing(false);}
      }}/>
    {suffix&&<span aria-hidden="true">{suffix}</span>}
  </span>;
  return <Button kind="quiet" className="ribbon-numeric-value"
    aria-label={t("view.editValue",{label})} onClick={()=>setEditing(true)}>
    {value}{suffix}
  </Button>;
}
