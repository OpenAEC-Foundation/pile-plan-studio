import {test} from "node:test";
import assert from "node:assert/strict";
import {defaultExportColumns,localizeExportColumns,DEFAULT_COLUMN_HEADERS,nextExportColumnCaption,ensureExportColumn,withoutProposalExportColumns} from "./exportColumns.ts";
import {normalizeExportOptions} from "./exportPreferences.ts";
test("export preferences restore rules and normalize invalid or absent values",()=>{
  const result=normalizeExportOptions({mark:{enabled:true,start:13,rule:{axis:"x",x_direction:"descending",y_direction:"ascending",tolerance_mm:20}},tip_code:{enabled:true,sequence:"numbers",direction:"ascending"}});
  assert.equal(result.mark.start,13);assert.equal(result.mark.rule.axis,"x");assert.equal(result.tip_code.direction,"ascending");
  const invalid=normalizeExportOptions({mark:{start:0,rule:{tolerance_mm:-1}},tip_code:{sequence:"custom"}});
  assert.equal(invalid.mark.start,1);assert.equal(invalid.mark.rule.tolerance_mm,1);assert.equal(invalid.tip_code.sequence,"letters");
  assert.equal(normalizeExportOptions(undefined).mark.enabled,false);
});
test("custom revision formats survive preference reload and reject invalid widths",()=>{
  const revision_format={prefix:"B2-",suffix:"-A",width:3};
  assert.deepEqual(normalizeExportOptions({mark:{revision_format}}).mark.revision_format,revision_format);
  assert.equal(normalizeExportOptions({mark:{revision_format:{...revision_format,width:0}}}).mark.revision_format,undefined);
});
test("column choices keep their order, custom captions and formatting after reloading preferences",()=>{
  const columns=[{key:"size",field:"pile_size",header:"Eigen maat",enabled:true,size_format:"custom",template:"Paal {size}"},
    {key:"id",field:"load_point_id",header:"Knoop",enabled:false}];
  const result=normalizeExportOptions({columns});
  assert.deepEqual(result.columns,columns);
});

test("default captions follow language while custom captions and source names stay unchanged",()=>{
  const options={...normalizeExportOptions(undefined),tip_code:{enabled:true,sequence:"letters" as const,direction:"descending" as const}};
  const nl=defaultExportColumns(options,"numeric",{...DEFAULT_COLUMN_HEADERS,tip_code:"Inheicode"});
  const en=defaultExportColumns({...options,columns:nl},"numeric");
  assert.equal(en.find(c=>c.field==="tip_code")?.header,"Tip code");
  const custom=nl.map(c=>c.field==="tip_code"?{...c,header:"My code",use_default_header:false}:c);
  assert.equal(defaultExportColumns({...options,columns:custom},"numeric").find(c=>c.field==="tip_code")?.header,"My code");
  assert.equal(localizeExportColumns([{key:"source:0",field:"tip_code",header:"Inheicode",enabled:true,source_index:0}],DEFAULT_COLUMN_HEADERS)[0].header,"Inheicode");
});

test("legacy Mark defaults follow the language while deliberate custom headers stay intact",()=>{
  const options=normalizeExportOptions({columns:[
    {key:"mark",field:"mark",header:"Mark",enabled:true},
    {key:"id2",field:"mark",header:"Mark 1",enabled:true,use_default_header:true,header_number:1},
    {key:"id3",field:"mark",header:"Mark",enabled:true,use_default_header:false},
  ]});
  assert.deepEqual(defaultExportColumns(options,"numeric",{mark:"Paalnummer"}).map(c=>c.header),
    ["Paalnummer","Paalnummer 1","Mark"]);
});

test("default coordinate and level captions reflect the selected output unit",()=>{
  const columns=localizeExportColumns([{key:"x",field:"x",header:"X [mm]",enabled:true,use_default_header:true,unit:"m"},{key:"tip",field:"tip_level",header:"Pile Tip Level [m]",enabled:true,use_default_header:true,unit:"mm"}],DEFAULT_COLUMN_HEADERS);
  assert.deepEqual(columns.map(c=>c.header),["X [m]","Pile Tip Level [mm]"]);
});

test("revision renumbering is remembered without changing the default retention mode",()=>{
  assert.equal(normalizeExportOptions({mark:{revision_mode:"renumber"}}).mark.revision_mode,"renumber");
  assert.equal(normalizeExportOptions({mark:{revision_mode:"unknown"}}).mark.revision_mode,undefined);
});

test("added column captions receive the next free number and localize without losing it",()=>{
  const base={key:"one",field:"literal" as const,header:"Extra column 1",enabled:true,use_default_header:true,header_number:1};
  const next=nextExportColumnCaption("Extra column",[{...base,key:"unnumbered",header:" Extra COLUMN "},base,{...base,key:"two",header:" extra COLUMN 2 "}]);
  assert.deepEqual(next,{header:"Extra column 3",header_number:3});
  assert.equal(localizeExportColumns([base],{literal:"Extra kolom"})[0].header,"Extra kolom 1");
  assert.equal(normalizeExportOptions({columns:[base]}).columns?.[0].header_number,1);
});


test("a free column caption needs no numeric suffix and still follows the language",()=>{
  const caption=nextExportColumnCaption("Mark",[]);
  assert.deepEqual(caption,{header:"Mark"});
  const column={key:"mark",field:"mark" as const,enabled:true,use_default_header:true,...caption};
  assert.equal(localizeExportColumns([column],{mark:"Paalnummer"})[0].header,"Paalnummer");
});

test("a colliding caption gets a free suffix regardless of field, casing or whitespace",()=>{
  const existing={key:"source:0",field:"source" as const,header:" mark ",enabled:true};
  assert.deepEqual(nextExportColumnCaption("Mark",[existing]),{header:"Mark 1",header_number:1});
});

test("proposal preferences and calculated columns survive normalization",()=>{
 const result=normalizeExportOptions({include_proposals:true,proposal_code:"P",columns:[{key:"r",field:"compression_resistance",header:"R",enabled:true}]});
 assert.equal(result.include_proposals,true);assert.equal(result.proposal_code,"P");assert.equal(result.columns?.[0].field,"compression_resistance");
});

test("automatic proposal columns append once and preserve custom layouts",()=>{
 const columns=[{key:"x",field:"x" as const,header:"Oost",enabled:true}];
 const added=ensureExportColumn(columns,"export_id",DEFAULT_COLUMN_HEADERS);
 assert.deepEqual(added[0],columns[0]);assert.equal(added[1].field,"export_id");
 assert.deepEqual(ensureExportColumn(added,"export_id",DEFAULT_COLUMN_HEADERS),added);
 assert.equal(ensureExportColumn(added,"proposal_code",DEFAULT_COLUMN_HEADERS)[2].field,"proposal_code");
});

test("disabling proposals removes only their two conditional columns",()=>{
 const columns=[{key:"id",field:"export_id" as const,header:"ID",enabled:true},{key:"p",field:"proposal_code" as const,header:"P",enabled:true},{key:"o",field:"original_locations" as const,header:"Origins",enabled:true}];
 assert.deepEqual(withoutProposalExportColumns(columns),[columns[2]]);
 assert.deepEqual(normalizeExportOptions({include_proposals:false,columns}).columns,[columns[2]]);
});

test("disabled proposal fields are absent even in a stale saved column layout",()=>{
 const options={...normalizeExportOptions(undefined),include_proposals:false,columns:[{key:"id",field:"export_id" as const,header:"ID",enabled:true},{key:"x",field:"x" as const,header:"X",enabled:true}]};
 assert.deepEqual(defaultExportColumns(options,"numeric").map(c=>c.field),["x"]);
});

test("status custom values preserve blanks, sanitize invalid values and stay per column",()=>{
 const columns=[{key:"a",field:"technical_status",header:"A",enabled:true,status_values:{valid:"OK",insufficient:"NOK",missing:"?",no_cpts:"CPT?",unassigned:""}},{key:"b",field:"technical_status",header:"B",enabled:true}];
 assert.deepEqual(normalizeExportOptions({columns}).columns,columns);
 const result=normalizeExportOptions({columns:[{...columns[0],status_values:{valid:42,unassigned:"",unknown:"x"}}]}).columns![0];
 assert.deepEqual(result.status_values,{valid:"",insufficient:"",missing:"",no_cpts:"",unassigned:""});
});


test("coordinate source preferences survive normalization independently for duplicate axes",()=>{
 const columns=[{key:"old-x",field:"x",header:"Old X",enabled:true,coordinate_source:"old_within_tolerance"},{key:"new-x",field:"x",header:"New X",enabled:true,coordinate_source:"new"},{key:"size",field:"pile_size",header:"Size",enabled:true,coordinate_source:"new"}];
 const result=normalizeExportOptions({columns}).columns!;
 assert.equal(result[0].coordinate_source,"old_within_tolerance");assert.equal(result[1].coordinate_source,"new");assert.equal(result[2].coordinate_source,undefined);
});
