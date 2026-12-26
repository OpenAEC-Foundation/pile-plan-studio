import {fireEvent,render,screen} from "@testing-library/react";
import {test,expect} from "vitest";
import {useState} from "react";
import i18n from "../../../i18n/config.ts";
import ExportSettings from "./ExportSettings.tsx";
import {DEFAULT_EXPORT_OPTIONS,type ExportOptions} from "../../../core/exportRevisionContract.ts";

const t=(key:string)=>i18n.t(`exportTools.${key}`);
test("ordinary export can include pile numbers without renumbering and independently change tip codes",()=>{
  let result=DEFAULT_EXPORT_OPTIONS;
  function Harness(){const [value,set]=useState(DEFAULT_EXPORT_OPTIONS);return <ExportSettings options={value} onChange={next=>{result=next;set(next);}}/>;}
  render(<Harness/>);
  fireEvent.click(screen.getByText(t("numberingSettings")));
  fireEvent.click(screen.getByRole("checkbox",{name:t("markEnabled")}));
  expect(screen.queryByLabelText(t("firstMark"))).toBeNull();
  expect(screen.queryByLabelText(t("axis"))).toBeNull();
  fireEvent.click(screen.getByRole("checkbox",{name:t("codeEnabled")}));
  fireEvent.change(screen.getByLabelText(t("codeSequence")),{target:{value:"numbers"}});
  fireEvent.change(screen.getByLabelText(t("codeDirection")),{target:{value:"ascending"}});
  expect(result.mark.enabled).toBe(true);
  expect(result.tip_code).toEqual({enabled:true,sequence:"numbers",direction:"ascending"});
  expect(DEFAULT_EXPORT_OPTIONS.mark.enabled).toBe(false);
});
test("revision settings preserve existing marks and show the next available number",()=>{
  render(<ExportSettings options={DEFAULT_EXPORT_OPTIONS} onChange={(_value:ExportOptions)=>{}} revision firstNewMark="P-263-A"/>);
  fireEvent.click(screen.getByText(t("numberingSettings")));
  expect(screen.getByText(i18n.t("exportTools.retainedMarks",{number:"P-263-A"}))).toBeTruthy();
  expect(screen.queryByLabelText(t("firstMark"))).toBeNull();
  expect(screen.getByLabelText(t("codeSequence"))).toBeTruthy();
});

test("revision numbering offers retention or renumbering and a start for renumbering",()=>{
  let output=DEFAULT_EXPORT_OPTIONS;
  function Harness(){const [options,set]=useState(output);return <ExportSettings only="mark" revision options={options} onChange={next=>{output=next;set(next);}} firstNewMark="P-263-A"/>;}
  render(<Harness/>);
  fireEvent.change(screen.getByLabelText(t("markRevisionMode")),{target:{value:"renumber"}});
  expect(screen.getByLabelText(t("firstMark"))).toBeTruthy();
  expect(output.mark.revision_mode).toBe("renumber");
  const custom=screen.getByRole("checkbox",{name:t("customNumberFormat")});
  fireEvent.click(custom);
  fireEvent.change(screen.getByLabelText(i18n.t("pileNumbering.prefix")),{target:{value:"A-"}});
  fireEvent.change(screen.getByLabelText(t("minimumDigits")),{target:{value:"4"}});
  fireEvent.change(screen.getByLabelText(i18n.t("pileNumbering.suffix")),{target:{value:"-Z"}});
  expect(output.mark.revision_format).toEqual({prefix:"A-",width:4,suffix:"-Z"});
  fireEvent.click(custom);
  expect(output.mark.revision_format).toBeUndefined();
});
