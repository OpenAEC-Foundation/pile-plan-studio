import type { PileDrivingStatus } from "../../../core/pileDrivingCoreClient.ts";
import {useDisplayOptions,useLoadDirection} from "../../../app/derived-state/LoadDirectionContext.tsx";
import {directionalLoad,directionalOption} from "../../../domain/pile-options/loadDirection.ts";
import {projectPileCapPreviews} from "../../../viewer/pileCapProposalGeometry.ts";
import {projectPointPixels} from "../../../viewer/viewerGeometry.ts";
import type { PileCapPreview } from "../../../core/pileCapProposalTypes.ts";
import type { ViewerFocusRequest } from "../../../domain/workspace/viewerFocus.ts";
import { setLoadPointSelection } from "../../../domain/workspace/selectionState.ts";
import {
  useMemo,
  useRef,
  type CSSProperties,
} from "react";
import { useTranslation } from "react-i18next";
import type { ProjectState } from "../../../domain/project/projectState";
import { getCptDisplayName } from "../../../domain/source-data/cptDisplayName.ts";
import {
  type LassoRectangle,
} from "../../../viewer/lassoSelection.ts";
import { getConfigurationActivationPresentation } from "../../../domain/legend/legendActivationPresentation.ts";
import { getPilePlanActivation } from "../../../domain/pile-plans/pilePlanActivation.ts";
import { getHighlightedGoverningCptId } from "../../../viewer/legendSelection.ts";
import { getCptLabelStyle } from "../../../viewer/cptLabel.ts";
import {
  getActiveHoverCandidateKey,
  type HoverCandidateState,
} from "../../../viewer/hoverCandidates.ts";
import { renderPileSymbol } from "../../../viewer/pileSymbols.ts";
import {
  getLoadPointMarkerInvalidVisual,
  getUnselectedLoadPointMarkerState,
  usesNeutralUnassignedMarker,
} from "../../../viewer/loadPointMarker.ts";
import { getCptConnectionSegments } from "../../../viewer/cptConnectionLines.ts";
import {
  getReactViewerContextCptIds,
  getReactViewerSelectedCptIds,
  isReactViewerCptSelectionEditing,
} from "../../../domain/workspace/viewerInteractions.ts";
import { getDraftCptIds, getManualCptEditTargetIds, getEffectivePileOptionsByLoadPointId } from "../../../domain/cpt-selection/cptSettingsModel.ts";
import {
  getActiveLockedLoadPointIds,
} from "../../../domain/pile-plans/loadPointLocking.ts";
import OptimizerUnresolvedMarker from "../../viewer/OptimizerUnresolvedMarker.tsx";
import ViewerFocusButton from "./ViewerFocusButton";
import { CoordinateReadout } from "../shared/CoordinateReadout.ts";
import {
  buildTipLevelRegionGeometry,
  FILLED_OUTLINE_MARGIN_MM,
  projectTipLevelRegionPoints,
  projectFilledTipLevelRegions,
  projectTipLevelRegionOutline,
} from "../../../viewer/tipLevelRegionGeometry.ts";
import { presentTipLevelRegionGeometry } from "../../../viewer/tipLevelRegionPresentation.ts";
import { createRectangularRegionLayout } from "../../../viewer/rectangularTipLevelRegions.ts";
import type { LoadPointGroup } from "../../../core/loadPointGroupContract.ts";
import type { TechnicalAssignmentSnapshot } from "../../../app/derived-state/technicalAssignmentController.ts";
import type { GroupAssignmentAssessmentSnapshot } from "../../../app/derived-state/groupAssignmentAssessmentController.ts";
import type { TipLevelRegionTopology } from "../../../core/tipLevelRegionContract.ts";
import type { LoadPointTopology } from "../../../core/tipLevelRegionContract.ts";
import { createLoadPointGroupGeometrySelector } from "../../../viewer/loadPointGroupGeometry.ts";
import {
  getCompleteSelectedGroupLoadPointIds,
  getLoadPointGroupSelection,
} from "../../../viewer/loadPointGroupSelection.ts";
import { useViewerViewport } from "./useViewerViewport.ts";
import { getLoadPointSelectionContext } from "../../../domain/workspace/loadPointSelectionList.ts";
import ViewerStage from "./ViewerStage.tsx";
import { getSelectedPileOption } from "./viewerPresentation.ts";
import {
  parseMarkerKey,
  useViewerPointerInteractions,
  type ViewerInteraction,
} from "./useViewerPointerInteractions.ts";

export type PilePlanViewerProps = {
  focusRequest?: ViewerFocusRequest | null;
  inspectionLoadPointIds?: readonly number[];
  inspectLoadPointsIndividually?: boolean;
  drivingStatuses?: ReadonlyMap<number, PileDrivingStatus>;
  onFocusHandled?: (request: ViewerFocusRequest) => void;
  pileCapPreviews?: PileCapPreview[];
  state: ProjectState;
  loadPointGroups: LoadPointGroup[];
  loadPointGroupTopology: LoadPointTopology | null;
  technicalAssignment: TechnicalAssignmentSnapshot;
  groupAssignmentAssessment: GroupAssignmentAssessmentSnapshot;
  showGroupConflicts: boolean;
  lassoSelectionActive: boolean;
  tipLevelRegionTopology: TipLevelRegionTopology | null;
  onStateChange: (nextState: ProjectState) => void;
  onSelectionChange?: (nextState: ProjectState) => void;
};
const EMPTY_CAP_PREVIEWS: PileCapPreview[] = [];

export default function PilePlanViewer({
  focusRequest,
  inspectionLoadPointIds,
  inspectLoadPointsIndividually,
  drivingStatuses,
  onFocusHandled,
  pileCapPreviews:sourceCapPreviews=EMPTY_CAP_PREVIEWS,
  state,
  loadPointGroups,
  loadPointGroupTopology,
  technicalAssignment,
  groupAssignmentAssessment,
  showGroupConflicts,
  lassoSelectionActive,
  tipLevelRegionTopology,
  onStateChange,
  onSelectionChange,
}: PilePlanViewerProps) {
  const { t, i18n } = useTranslation("common");
  const {mode}=useLoadDirection();
  const pileCapPreviews=useMemo(()=>sourceCapPreviews.map(cap=>({...cap,options:cap.options.map(option=>({...option,...directionalOption(option,mode)}))})),[sourceCapPreviews,mode]);
  const legend = state.pileLegend;
  const selectedLoadPointIds = useMemo(() => new Set(state.selectedLoadPointIds), [state.selectedLoadPointIds]);
  const selectionContextLoadPointIds = useMemo(
    () => new Set(inspectionLoadPointIds ?? getLoadPointSelectionContext(state, loadPointGroups)),
    [inspectionLoadPointIds, state.loadPoints, state.loadPointSelectionContext, state.selectedLoadPointIds, loadPointGroups]);
  const groupSelection = useMemo(() => getLoadPointGroupSelection({
    selectedLoadPointIds: state.selectedLoadPointIds,
    groups: loadPointGroups,
  }), [loadPointGroups, state.selectedLoadPointIds]);
  const relatedLoadPointIds = useMemo(() => new Set(groupSelection.relatedLoadPointIds), [groupSelection]);
  const completeSelectedGroupLoadPointIds = useMemo(() => new Set(
    getCompleteSelectedGroupLoadPointIds(state.selectedLoadPointIds, loadPointGroups),
  ), [loadPointGroups, state.selectedLoadPointIds]);
  const activePilePlan = state.pilePlans.find(
    (plan) => plan.id === state.activePilePlanId,
  ) ?? state.pilePlans[0];
  const activePileConfigurations = useMemo(() => getPilePlanActivation(activePilePlan), [activePilePlan]);
  const isEditingLoadPointLocks = state.loadPointLockDraft !== null;
  const lockedLoadPointIds = useMemo(() => new Set(
    state.loadPointLockDraft
      ?? getActiveLockedLoadPointIds(state.pilePlans, state.activePilePlanId),
  ), [state.loadPointLockDraft, state.pilePlans, state.activePilePlanId]);
  const contextSelectedCptIds = useMemo(() => new Set(getReactViewerContextCptIds(state)),
    [state.selectedLoadPointIds, state.selectedCptsByLoadPointId, state.cptSelectionEditDraft, state.cptSelectionPreview]);
  const selectedCptIds = useMemo(() => new Set(getReactViewerSelectedCptIds(state)),
    [contextSelectedCptIds, state.selectedCptId]);
  const effectivePileOptions = useMemo(() => getEffectivePileOptionsByLoadPointId(state),
    [state.pileOptionsByLoadPointId, state.cptSelectionEditDraft, state.cptSelectionPreview]);
  const pileOptionsByLoadPointId = useDisplayOptions(effectivePileOptions);
  const originalGoverningCptId = getHighlightedGoverningCptId({
    activeSelectedCptIds: [...contextSelectedCptIds],
    pileOptionsByLoadPointId,
    selectedLoadPointIds: state.cptSelectionEditDraft ? getManualCptEditTargetIds(state) : state.selectedLoadPointIds,
    selectedPileConfigurationsByLoadPoint: state.selectedPileConfigurationsByLoadPoint,
  });
  const selectedCap=pileCapPreviews.find(cap=>cap.proposal.load_point_ids.length===state.selectedLoadPointIds.length&&cap.proposal.load_point_ids.every(id=>selectedLoadPointIds.has(id)));
  const capConfiguration=selectedCap?.proposal.configuration;
  const governingCptId=selectedCap?selectedCap.options.map(o=>directionalOption(o,mode)).find(option=>option.configuration.pile_size_mm===capConfiguration?.pile_size_mm&&option.configuration.pile_tip_level_mm===capConfiguration?.pile_tip_level_mm)?.governing_cpt_id??null:originalGoverningCptId;
  const isEditingCptSelection = isReactViewerCptSelectionEditing(state);
  const interactionRef = useRef<ViewerInteraction | null>(null);
  const {
    canvasRef,
    focusOnPoints,
    layoutAnchorRef,
    stageRef,
    gridRef,
    projectTransform,
    projectTransformRef,
    viewportRef,
    zoomCommitTimerRef,
    canvasRectRef,
    applyViewportDisplay,
    getProjectViewportPointer,
    getVisibleLoadPointScreenPoints,
    handleWheel: handleViewportWheel,
  } = useViewerViewport({ state, onStateChange, interactionRef, focusRequest, onFocusHandled });
  const proposalLayouts=useMemo(()=>isEditingCptSelection||isEditingLoadPointLocks?[]:projectPileCapPreviews(pileCapPreviews,state.loadPoints,projectTransform,state.symbolScalePercent),[pileCapPreviews,state.loadPoints,projectTransform,state.symbolScalePercent,isEditingCptSelection,isEditingLoadPointLocks]);
  const tipLevelRegionPoints = useMemo(
    () => projectTipLevelRegionPoints(state.loadPoints, projectTransform),
    [projectTransform, state.loadPoints],
  );
  const rectangularLayout = useMemo(() => {
    if (!state.showTipLevelRegions || !state.filledTipLevelRegions || !loadPointGroupTopology) return undefined;
    const sites = new Map(state.loadPoints.map(({ id, x_mm, y_mm }) => [id, [x_mm, y_mm] as [number, number]]));
    return createRectangularRegionLayout(sites, loadPointGroupTopology, FILLED_OUTLINE_MARGIN_MM);
  }, [state.showTipLevelRegions, state.filledTipLevelRegions, loadPointGroupTopology, state.loadPoints]);
  const rectangularRegions = useMemo(
    () => tipLevelRegionTopology ? rectangularLayout?.(tipLevelRegionTopology) : undefined,
    [rectangularLayout, tipLevelRegionTopology],
  );
  const hasFilledRegions = rectangularRegions !== undefined;
  const tipLevelRegionOutline = useMemo(
    () => hasFilledRegions
      ? projectTipLevelRegionOutline(loadPointGroupTopology, tipLevelRegionPoints, projectTransform.pixelsPerMillimeter)
      : undefined,
    [hasFilledRegions, loadPointGroupTopology, tipLevelRegionPoints, projectTransform.pixelsPerMillimeter],
  );
  const tipLevelRegionGeometry = useMemo(() => {
    if (!tipLevelRegionTopology) return [];
    if (rectangularRegions && tipLevelRegionOutline) {
      return projectFilledTipLevelRegions(tipLevelRegionTopology, projectTransform, rectangularRegions);
    }
    return buildTipLevelRegionGeometry({
      topology: tipLevelRegionTopology,
      pointsByLoadPointId: tipLevelRegionPoints,
      pileCapLayouts: proposalLayouts,
      symbolScalePercent: state.symbolScalePercent,
    });
  }, [tipLevelRegionPoints, tipLevelRegionTopology, tipLevelRegionOutline, rectangularRegions, projectTransform, state.symbolScalePercent, proposalLayouts]);
  const tipLevelRegionPresentation = useMemo(
    () => presentTipLevelRegionGeometry(
      tipLevelRegionGeometry,
      legend,
      activePileConfigurations.pileTipLevelMms,
    ),
    [tipLevelRegionGeometry, legend, activePileConfigurations.pileTipLevelMms],
  );
  const conflictingLoadPointIds = useMemo(
    () => new Set(showGroupConflicts
      ? groupAssignmentAssessment.conflicts.flatMap(({ load_point_ids }) => load_point_ids) : []),
    [groupAssignmentAssessment.conflicts, showGroupConflicts],
  );
  const selectGroupGeometry = useMemo(() => createLoadPointGroupGeometrySelector(), []);
  const loadPointGroupGeometry = useMemo(() => {
    if (!loadPointGroupTopology) return [];
    return selectGroupGeometry({
      groups: loadPointGroups,
      topology: loadPointGroupTopology,
      pointsByLoadPointId: tipLevelRegionPoints,
      symbolScalePercent: state.symbolScalePercent,
      selectedLoadPointIds,
      conflictingLoadPointIds,
      showDefaultGroups: state.showLoadPointGroups,
    });
  }, [
    conflictingLoadPointIds,
    loadPointGroups,
    loadPointGroupTopology,
    selectedLoadPointIds,
    state.showLoadPointGroups,
    state.symbolScalePercent,
    tipLevelRegionPoints,
  ]);
  const cptConnectionSegments = useMemo(() => getCptConnectionSegments({
    transform: projectTransform,
    cpts: state.cpts,
    selectedLoadPointIds: state.cptSelectionEditDraft ? getManualCptEditTargetIds(state) : state.selectedLoadPointIds,
    selectedCptsByLoadPointId: state.selectedCptsByLoadPointId,
    cptSelectionEditDraft: state.cptSelectionEditDraft ? {
      ...state.cptSelectionEditDraft,
      cptIdsByLoadPoint: new Map(state.cptSelectionEditDraft.loadPointIds.map(id => [id, getDraftCptIds(state, id)])),
    } : null,
  }), [
    projectTransform,
    state.cptSelectionEditDraft,
    state.cptSelectionEditLoadPointId,
    state.cptSelectionPreview,
    state.cpts,
    state.selectedCptsByLoadPointId,
    state.selectedLoadPointIds,
  ]);
  const visibleSelectionPoints=()=>{
    if(!proposalLayouts.length)return getVisibleLoadPointScreenPoints();
    const replaced=new Set(proposalLayouts.flatMap(cap=>cap.sourceIds));
    return getVisibleLoadPointScreenPoints([
      ...state.loadPoints.filter(p=>!replaced.has(p.id)).map(p=>({id:p.id,...projectPointPixels(p,projectTransform)})),
      ...proposalLayouts.flatMap(cap=>cap.points.map(point=>({id:cap.sourceIds[0],...point}))),
    ]);
  };
  const focusSelectionPoints=()=>{
    const selected=new Set(state.selectedLoadPointIds),caps=proposalLayouts.filter(cap=>cap.sourceIds.some(id=>selected.has(id))),replaced=new Set(caps.flatMap(cap=>cap.sourceIds));
    return [
      ...state.loadPoints.filter(p=>selected.has(p.id)&&!replaced.has(p.id)).map(p=>projectPointPixels(p,projectTransform)),
      ...caps.flatMap(cap=>cap.points),
      ...state.cpts.filter(cpt=>selectedCptIds.has(cpt.id)).map(cpt=>projectPointPixels(cpt,projectTransform)),
    ];
  };
  const {
    lasso,
    hoverCandidates,
    activeHoverCandidateKey,
    clearHoverCandidates,
    handleMouseDown,
    handleMouseMove,
    handleMouseUp,
    handleCptClick,
    handleLoadPointClick,
  } = useViewerPointerInteractions({
    state,
    loadPointGroups,
    inspectLoadPointsIndividually,
    onStateChange,
    onSelectionChange,
    lassoSelectionActive,
    isEditingLoadPointLocks,
    isEditingCptSelection,
    lockedLoadPointIds,
    projectTransform,
    interactionRef,
    canvasRectRef,
    projectTransformRef,
    viewportRef,
    zoomCommitTimerRef,
    applyViewportDisplay,
    getProjectViewportPointer,
    getVisibleLoadPointScreenPoints:visibleSelectionPoints,
  });

  return (
    <div className="pile-plan-viewer" aria-label="Pile plan viewer">
      <div
        className="viewer-canvas"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={clearHoverCandidates}
        onWheel={(event) => handleViewportWheel(event, clearHoverCandidates)}
        ref={canvasRef}
      >
        <ViewerFocusButton disabled={!state.selectedLoadPointIds.length&&state.selectedCptId==null}
          onFocusSelection={()=>{clearHoverCandidates();focusOnPoints(focusSelectionPoints());}}/>
        {state.showGrid ? (
          <canvas
            aria-hidden="true"
            className="viewer-coordinate-grid"
            ref={gridRef}
          />
        ) : null}
        <div className="viewer-layout-anchor" ref={layoutAnchorRef}>
          <ViewerStage
            pileCapPreviews={pileCapPreviews}
            loadDirection={mode}
            onPileCapClick={(event,ids)=>{
              event.stopPropagation(); clearHoverCandidates();
              const additive=event.ctrlKey||event.metaKey;
              const selected=additive?[...new Set([...state.selectedLoadPointIds,...ids])]:ids;
              (onSelectionChange??onStateChange)({...state,...setLoadPointSelection(state,selected),viewport:viewportRef.current});
            }}
            state={state}
            technicalAssignment={technicalAssignment}
            projectTransform={projectTransform}
            tipLevelRegionPresentation={tipLevelRegionPresentation}
            tipLevelRegionOutline={tipLevelRegionOutline}
            loadPointGroupGeometry={loadPointGroupGeometry}
            cptConnectionSegments={cptConnectionSegments}
            pileOptionsByLoadPointId={pileOptionsByLoadPointId}
            selectedLoadPointIds={selectedLoadPointIds}
            selectionContextLoadPointIds={selectionContextLoadPointIds}
            drivingStatuses={drivingStatuses}
            completeSelectedGroupLoadPointIds={completeSelectedGroupLoadPointIds}
            relatedLoadPointIds={relatedLoadPointIds}
            lockedLoadPointIds={lockedLoadPointIds}
            contextSelectedCptIds={contextSelectedCptIds}
            governingCptId={governingCptId}
            isEditingLoadPointLocks={isEditingLoadPointLocks}
            isEditingCptSelection={isEditingCptSelection}
            activeHoverCandidateKey={activeHoverCandidateKey}
            stageRef={stageRef}
            onCptClick={handleCptClick}
            onLoadPointClick={handleLoadPointClick}
          />
        </div>
        {hoverCandidates ? renderHoverInspector(hoverCandidates) : null}
        {lasso ? <div className="viewer-lasso" style={getLassoStyle(lasso)} /> : null}
      </div>
    </div>
  );

  function getOptimizerUnresolvedTitle(loadPointId: number): string {
    void loadPointId;
    return t("viewer.optimizerUnassigned");
  }

  function renderHoverInspector(candidateState: HoverCandidateState) {
    const activeKey = getActiveHoverCandidateKey(candidateState);
    if (!activeKey) {
      return null;
    }

    const active = parseMarkerKey(activeKey);
    const loadPoint = active.type === "load-point"
      ? state.loadPoints.find((candidate) => candidate.id === active.id)
      : null;
    const cpt = active.type === "cpt"
      ? state.cpts.find((candidate) => candidate.id === active.id)
      : null;
    if (!loadPoint && !cpt) {
      return null;
    }

    const pileNumber = loadPoint ? activePilePlan?.revitMarksByLoadPoint?.get(loadPoint.id)?.trim() : undefined;
    const identifier = loadPoint ? pileNumber : cpt?.source_id;
    const selectedOption = loadPoint ? getSelectedPileOption(state, loadPoint.id, pileOptionsByLoadPointId) : null;
    return (
      <section className="viewer-hover-inspector" aria-live="polite">
        <div className="viewer-hover-title">
          <span className="viewer-hover-large-symbol">{renderHoverMarkerSymbol(activeKey)}</span>
          <span className="viewer-hover-title-copy">
            <span>{t(active.type === "load-point" ? "viewer.hover.loadPoint" : "viewer.hover.cpt")}</span>
            <strong>{stripMarkerNamePrefix(loadPoint?.name ?? getCptDisplayName(cpt!))}</strong>
          </span>
          {identifier ? (
            <span className="viewer-hover-title-copy viewer-hover-title-detail">
              <span>{t(loadPoint ? "viewer.hover.pileNumber" : "cptSourceId")}</span>
              <strong>{identifier}</strong>
            </span>
          ) : null}
        </div>
        <div className="viewer-hover-facts">
          {loadPoint ? (
            <>
              <div className="viewer-hover-fact">
                <span>F<sub>{mode==="tension"?"t;Ed":"c;Ed"}</sub></span>
                <strong>{formatHoverNumber(directionalLoad(loadPoint,mode)??NaN, " kN")}</strong>
              </div>
              <div className="viewer-hover-fact">
                <span>{t("viewer.hover.utilization")}</span>
                <strong>{selectedOption?.utilization == null
                  ? "-"
                  : formatHoverNumber(selectedOption.utilization * 100, "%")}</strong>
              </div>
            </>
          ) : null}
          <CoordinateReadout points={[loadPoint ?? cpt!]} locale={i18n.language} />
        </div>
        {candidateState.keys.length > 1 ? (
          <>
            <div className="viewer-hover-candidates">
              {candidateState.keys.map((key) => (
                <span className={`viewer-hover-candidate-symbol${key === activeKey ? " is-active" : ""}`} key={key}>
                  {renderHoverMarkerSymbol(key)}
                </span>
              ))}
              <span className="viewer-hover-candidate-count">
                {t("viewer.hover.candidateCount", { count: candidateState.keys.length })}
              </span>
            </div>
            <div className="viewer-hover-shortcut">
              <span className="viewer-hover-keycap">{t("viewer.hover.spaceKey")}</span>
              <span>{t("viewer.hover.nextCandidate")}</span>
            </div>
          </>
        ) : null}
        {loadPoint && selectedLoadPointIds.size > 0 ? (
          <div className="viewer-hover-shortcut is-stacked">
            <span className="viewer-hover-shortcut-combination">
              <span className="viewer-hover-keycap">Ctrl</span>
              <span className="viewer-hover-shortcut-plus" aria-hidden="true">+</span>
              <span className="viewer-hover-keycap">{t("viewer.hover.clickKey")}</span>
            </span>
            <span>{t("viewer.hover.addToSelection")}</span>
          </div>
        ) : null}
      </section>
    );
  }

  function renderHoverMarkerSymbol(key: string) {
    const item = parseMarkerKey(key);
    if (item.type === "cpt") {
      const cpt = state.cpts.find((candidate) => candidate.id === item.id);
      const label = stripMarkerNamePrefix(cpt ? getCptDisplayName(cpt) : String(item.id));
      const selectionClass = selectedCptIds.has(item.id) ? " is-selected-cpt" : "";
      return (
        <span className={`viewer-hover-marker is-cpt${selectionClass}`}>
          <svg viewBox="0 0 24 22" aria-hidden="true" focusable="false"><polygon points="3,3 21,3 12,19" /></svg>
          <span style={getCptLabelStyle(label) as CSSProperties}>{label}</span>
        </span>
      );
    }

    const selectedOption = getSelectedPileOption(state, item.id, pileOptionsByLoadPointId);
    const symbolStyle = selectedOption
      ? getConfigurationActivationPresentation(
          selectedOption, legend, activePileConfigurations, state.pileCostSettings,
        )
      : null;
    const invalidVisual = getLoadPointMarkerInvalidVisual(
      selectedOption,
      state.viewerUtilizationSettings,
    );
    const unselectedState = selectedOption ? null : getUnselectedLoadPointMarkerState({
      analysisStatus: technicalAssignment.status,
      technicalIssueStatus: technicalAssignment.issuesByLoadPointId.get(item.id)?.status,
      optimizationUnassignedReason: activePilePlan.optimizationUnassignedByLoadPoint.get(item.id),
    });
    const statusClass = unselectedState && usesNeutralUnassignedMarker(unselectedState)
      ? " is-pending"
      : unselectedState === "optimizer-unassigned"
        ? " has-optimizer-unassigned"
          : "";
    return (
      <span
        className={`viewer-hover-marker is-load-point${invalidVisual.className}${statusClass}`}
        style={getInvalidMarkerStyle(invalidVisual.style)}
      >
        {symbolStyle ? (
          <span
            className={`viewer-hover-pile-symbol${symbolStyle.smallDot ? " is-small-dot" : ""}`}
            dangerouslySetInnerHTML={{ __html: renderPileSymbol(symbolStyle.symbol, symbolStyle.color) }}
          />
        ) : unselectedState && usesNeutralUnassignedMarker(unselectedState) ? (
          <span className="load-point-unassigned" aria-hidden="true" />
        ) : unselectedState === "optimizer-unassigned" ? (
          <OptimizerUnresolvedMarker
            placement="inline"
            label={getOptimizerUnresolvedTitle(item.id)}
          />
        ) : (
          <span className="load-point-empty" aria-hidden="true">
            <svg viewBox="0 0 24 24" focusable="false"><path d="M6 6L18 18M18 6L6 18" /></svg>
          </span>
        )}
      </span>
    );
  }

  function formatHoverNumber(value: number, suffix: string) {
    return Number.isFinite(value)?`${value.toLocaleString(i18n.language, { maximumFractionDigits: 1 })}${suffix}`:"—";
  }

}

function stripMarkerNamePrefix(name: string): string {
  return name.replace(/^(?:load point|cpt)\s*/i, "").trim();
}

function getLassoStyle(lasso: LassoRectangle) {
  const left = Math.min(lasso.startX, lasso.endX);
  const top = Math.min(lasso.startY, lasso.endY);
  return {
    left: `${left}px`,
    top: `${top}px`,
    width: `${Math.abs(lasso.endX - lasso.startX)}px`,
    height: `${Math.abs(lasso.endY - lasso.startY)}px`,
  };
}

function getInvalidMarkerStyle(invalidStyle = ""): CSSProperties {
  const intensity = invalidStyle.match(/--utilization-intensity: ([0-9.]+)/)?.[1];
  return intensity ? { "--utilization-intensity": intensity } as CSSProperties : {};
}
