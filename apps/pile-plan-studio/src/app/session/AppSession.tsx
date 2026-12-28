import { mappedFiles, reviewedProject, revisionParams, type PlanFile } from "./commandInputs.ts";
import type { ImportSummary } from "../../core/projectFile.ts";
import { openCadStudioTab } from "../exports/openCadStudioTab.ts";
import { exportCadDrawingCore, type CadExportOptions, type CadFormat } from "../../core/cadExportCoreClient.ts";
import { PileCapDrawingError, prepareCadDrawing } from "../exports/prepareCadDrawing.ts";
import { cadPileTypes } from "../../domain/exports/cadQuadrants.ts";
import { useRecentFiles } from "../../hooks/useRecentFiles.ts";
import { PRODUCT_INFO } from "../../productInfo.ts";
import { getStartupRecentProject, recentFileIdentity } from "../../domain/project/recentProjects.ts";
import { saveBrowserProjectLocally } from "../project/browserLocalSave.ts";
import {LoadDirectionProvider} from "../derived-state/LoadDirectionContext.tsx";
import {LocationMatchingSurfaceContext, useLocationMatchingSurface} from "../exports/locationMatchingSurface.tsx";
import { usePileCapProposals } from "../derived-state/usePileCapProposals.ts";
import {exportConfiguredPilePlanCore,exportRevitRevisionCore,prepareLoadPointRefreshCore} from "../../core/exportRevisionCoreClient.ts";
import type {ExportOptions,RevitRevisionInput,LoadPointRefreshSelection} from "../../core/exportRevisionContract.ts";
import { applyProjectRefresh } from "../import/projectImportApply.ts";
import { usePileDrivingPreview } from "../import/usePileDrivingPreview.ts";
import { assessPileDrivingLocations } from "../../domain/pile-driving/pileDrivingStatuses.ts";
import type { PileDrivingRecord, PileDrivingStatus } from "../../core/pileDrivingCoreClient.ts";
import { previewProjectImportCore } from "../../core/projectCoreClient.ts";
import { useManualCptSelectionEdit } from "../project/useManualCptSelectionEdit.ts";
import { synchronizeManualCptSelection, toggleManualCpt } from "../../domain/cpt-selection/cptSettingsModel.ts";
import type { McpSession } from "../mcp/protocol.ts";
import type { ProjectMcpSessionDependencies } from "../mcp/projectSession.ts";
import { decodeProject, isProjectDestination, isProjectPackage, projectOpenFilter, projectSaveFilter } from "../../domain/project/projectDestination.ts";
import { mergeProjectDocumentCore } from "../../core/projectCoreClient.ts";
import { createDocsSession, type DocsFile, type SiteHost } from "../supercloud/docsSession.ts";
import { createSiteSettingsStore, getSiteHost, installSiteMcp, PLATFORM_BUILD, sitePreferences } from "../supercloud/siteRuntime.ts";
import DocsOpenPanel from "../supercloud/DocsOpenPanel.tsx";
import DocsSaveAsDialog from "../supercloud/DocsSaveAsDialog.tsx";
import { captureProjectContent, normalizeProjectContentState, projectContentEquals } from "../../domain/project/projectContent.ts";
import { createSymbolScaleHistory } from "../project/symbolScaleHistory.ts";
import { useCptSelectionPreview } from "../derived-state/useCptSelectionPreview.ts";
import { useNewPilePlan } from "../project/useNewPilePlan.ts";
import { beginLoadPointLockEditing, cancelLoadPointLockEditing, clearLoadPointLockDraft, finishLoadPointLockEditing } from "../../domain/pile-plans/loadPointLockEditing.ts";
import {applyIlpPreviewInteraction} from "../../domain/pile-plans/ilp-optimization/ilpLivePreview.ts";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type SetStateAction } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import TitleBar from "../../components/template/TitleBar";
import Ribbon from "../../components/template/ribbon/Ribbon";
import PileNumberingDialog from "../../components/domain/pile-plans/PileNumberingDialog.tsx";
import { applyPileNumbers, captureNumberingScope, numberingScopeIsCurrent, type NumberingScope } from "../../domain/pile-plans/pileNumbering.ts";
import {useIlpOptimization} from "../optimization/useIlpOptimization.ts";
import { createProjectMarker } from "../mcp/projectMarker.ts";
import { connectScreen, commitPanel, submitCptSelection } from "./desktopCommands.ts";
import { keepSample } from "../project/sampleProject.ts";
import { execute, getState, NotNow, runCommand, subscribe } from "../../openaec-kit/session.ts";
import { getMarker, setImportCosts } from "../../module/module.ts";
import { useSyncExternalStore } from "react";
import { useMcpDerivedState } from "../mcp/useMcpDerivedState.ts";
import { legendEditorParameters, prepareLegendEditorEdit, prepareProjectDocumentEdit,
  preparePileCostCatalogEdit, preparePileCostCatalogDefaultEdit, prepareMergedPileCostCatalogEdit,
  type PreparedProjectDocumentEdit } from "../project/projectEditOperations.ts";
import type { CostCatalogAction } from "../../core/settingsEditCoreClient.ts";
import type { LegendEditorDraft } from "../../domain/legend/legendEditorModel.ts";
import IlpOptimizationSettingsPanel from "../../components/domain/pile-plans/ilp-optimization/IlpOptimizationSettingsPanel.tsx";
import IlpOptimizationResultPanel from "../../components/domain/pile-plans/ilp-optimization/IlpOptimizationResultPanel.tsx";
import Backstage from "../../components/template/backstage/Backstage";
import ProjectImportPanel from "../../components/domain/imports/ProjectImportPanel.tsx";
import ProjectStartScreen, { type ProjectStartPage } from "../../components/domain/project/ProjectStartScreen.tsx";
import SampleProjectTour from "../../components/domain/project/SampleProjectTour.tsx";
import { Banner, Button } from "../../openaec/react/src/index";
import SettingsDialog from "../../components/template/settings/SettingsDialog";
import { applyTheme } from "../appearance/applyAppearance.ts";
import FeedbackDialog from "../../components/template/feedback/FeedbackDialog";
import StatusBar from "../../components/template/StatusBar";
import InterfaceScaleNotice, { type InterfaceScaleNoticeValue } from "../../components/template/InterfaceScaleNotice";
import ActionNotice, { type ActionNoticeTone } from "../../components/viewer/ActionNotice";
import PilePlanWorkspace from "../../components/domain/pile-plans/PilePlanWorkspace";
import RightPanel, { type RightTaskPanel } from "../../components/domain/right-panel/RightPanel";
import PileDrivingPanel from "../../components/domain/right-panel/PileDrivingPanel.tsx";
import { usePileOptionCosts } from "../derived-state/usePileOptionCosts.ts";
import { useLoadPointGroups } from "../derived-state/useLoadPointGroups.ts";
import { useGroupEdit } from "../project/useGroupEdit.ts";
import { usePileAssignment } from "../project/usePileAssignment.ts";
import { useProjectTechnicalAssignment } from "../derived-state/useProjectTechnicalAssignment.ts";
import { useGroupAssignmentAssessment } from "../derived-state/useGroupAssignmentAssessment.ts";
import ProjectInformationDialog from "../../components/domain/project/ProjectInformationDialog";
import ProjectOpenReportDialog, { needsOpenReport } from "../../components/domain/project/ProjectOpenReportDialog";
import { ProjectPackageError } from "../../module/module.ts";
import { chooseProjectAdvice } from "../project/adviceChoice.ts";
import { prepareProjectText, projectText, type ProjectText } from "../project/projectBytes.ts";
import UnsavedChangesDialog from "../../components/domain/project/UnsavedChangesDialog.tsx";
import PilePlanExplorer from "../../components/domain/pile-plans/PilePlanExplorer.tsx";
import ApplicationTooltip from "../../components/template/ApplicationTooltip.tsx";
import SourceDataViewer from "../../components/domain/source-data/SourceDataViewer.tsx";
import type { InputSourceKind } from "../../domain/project/projectState.ts";
import type { SourceLoadPointSelection } from "../../domain/source-data/sourceTableModel.ts";
import {
  calculatePileOptionAnalysisCore,
  chooseDefaultPileOptionsCore,
  exportPilePlanCsvCore,
  exportPilePlanXlsxCore,
  importProjectFromFilesCore,
  readProjectDocumentCore,
  refreshProjectFromFilesCore,
  writeProjectDocumentCore,
} from "../../core/coreClient";
import { invokeDesktop, listenDesktop } from "../../core/coreTransport.ts";
import type { PileCostSettings, PileSizeExportFormat } from "../../core/projectTypes.ts";
import type { ImportSourceInput } from "../../core/coreImportContract";
import { storedCptCoordinateTransform } from "../../domain/imports/projectImportModel.ts";
import type { ProjectImportProperties } from "../../components/domain/imports/ProjectImportPanel.tsx";
import type { ImportFileRole } from "../../core/importFiles.ts";
import { getImportSummary } from "../../core/projectFile";
import { createInitialProjectState, type ProjectState } from "../../domain/project/projectState";
import { projectFileSchema, type ProjectFileSchema } from "../../domain/project/openedProject.ts";
import {
  ProjectDocumentReadError,
  type ProjectDocumentOutcome,
} from "../../core/projectDocumentContract.ts";
import { getSetting } from "../../store";
import { setLoadPointSelection } from "../../domain/workspace/selectionState";
import type { ViewerFocusRequest } from "../../domain/workspace/viewerFocus.ts";
import {
  getProjectFileCommands,
  isDesktopRuntime,
  pilePlanExportFileName,
  projectFileName,
  saveBinaryExport,
  downloadBlob,
  saveGeneratedFile,
} from "../../domain/project/projectPersistence.ts";
import {
  DEFAULT_EXPLORER_WIDTH,
  DEFAULT_RIGHT_PANEL_WIDTH,
  snapExplorerWidth,
  snapRightPanelWidth,
} from "../../viewer/panelLayout.ts";
import { buildPilePlanExportInputForPlan, resolvePilePlanForExport } from "../../domain/pile-plans/pilePlanExport.ts";
import {
  applyPilePlanImportAsNewPlan,
  pilePlanNameFromFileName,
} from "../../domain/pile-plans/pilePlanImport.ts";
import { validatePlanAssignments } from "../mcp/pilePlanImportOperations.ts";
import { requireCurrentGroups } from "../mcp/projectSettingsSources.ts";
import type { PilePlanImportPatch } from "../../core/pilePlanImportContract.ts";
import { mergeDefaultPileChoices } from "../../domain/pile-plans/defaultPileChoices.ts";
import { proposalCostSummary, summarizePilePlanCosts } from "../../domain/pile-plans/projectCostSummary.ts";
import {
  deletePilePlan,
  duplicatePilePlan,
  renamePilePlan,
  synchronizeActivePilePlan,
  type PilePlanLanguage,
} from "../../domain/pile-plans/pilePlanManagement.ts";
import { activatePilePlanState } from "../../domain/pile-plans/pilePlanNavigation.ts";
import {
  getAvailablePileConfigurationCatalog,
} from "../../domain/pile-plans/optimization/optimizationCandidates.ts";
import {
  getActiveLockedLoadPointIds,
} from "../../domain/pile-plans/loadPointLocking.ts";
import {
  createManagedProjectState,
  projectHistoryReducer,
} from "../../domain/project/history/projectHistoryReducer.ts";
import {
  openedProjectLifecycleState,
  projectDraftFromState,
  createProjectPersistenceSelector,
  projectStateSignature,
} from "../project/projectLifecycleController.ts";
import { analysisLoadPoints, createPileOptionAnalysisController } from "../derived-state/pileOptionAnalysisController.ts";
import { describeHistoryAction, describeHistoryResult } from "../../domain/project/history/historyMessage.ts";
import type { HistoryAction } from "../../domain/project/history/historyAction.ts";
import { createBrowserRecoveryRecord } from "../../domain/project/recovery/browserRecovery.ts";
import {
  createBrowserRecoveryWriter,
  type BrowserRecoveryStore,
} from "../../domain/project/recovery/browserRecoveryStore.ts";
import { draftsIn, dropDrafts } from "../../openaec-kit/draft.ts";
import { finishField, finishPendingFields, trackFieldEdit, createAppShortcutHandler, dispatchHistoryShortcut, releasePointerActivatedControlFocus } from "./sessionShortcuts.ts";
import { DEFAULT_INTERFACE_SCALE, normalizeInterfaceScale, stepInterfaceScale } from "../../domain/settings/interfaceScale.ts";
import { applyDesktopInterfaceScale } from "../../domain/settings/interfaceScaleRuntime.ts";
import {
  DEFAULT_USER_SETTINGS,
  getCostImportDefault,
  patchCostImportDefault,
  patchCostProfiles,
  patchLegendProfiles,
  patchUserSettings,
  patchWorkspaceLayout,
  type UserSettings,
  type WorkspaceLayoutSettings,
} from "../../domain/settings/userSettings.ts";
import {
  createPlatformUserSettingsStore,
  loadUserSettings,
  saveUserSettings,
  type UserSettingsStore,
} from "../../domain/settings/userSettingsStore.ts";
import { changeLanguage } from "../../i18n/config.ts";
import { elementLayoutScale, screenToLocal } from "../../domain/settings/uiBaseline.ts";
import { VIEWER_LAYOUT_CHANGE_EVENT } from "../../viewer/viewerGeometry.ts";
import { transitionLassoSelectionMode } from "../../viewer/lassoSelection.ts";
import {
  addReactViewerLoadPoints,
  clearReactViewerSelection,
  expandInitialReactViewerLoadPointGroup,
  openReactViewerCpt,
  setReactViewerLoadPoints,
  toggleReactViewerLoadPoint,
} from "../../domain/workspace/viewerInteractions.ts";
import {
  describeProjectOpenError,
  importRoleForSource,
} from "./appSessionSupport.ts";

function requireValidProjectDocument(
  outcome: ProjectDocumentOutcome,
): Extract<ProjectDocumentOutcome, { status: "valid" }> {
  if (outcome.status === "invalid") throw new ProjectDocumentReadError(outcome.error);
  return outcome;
}

export type AppSessionProps = {
  sample: Extract<ProjectDocumentOutcome, { status: "valid" }>;
  initialProject: Extract<ProjectDocumentOutcome, { status: "valid" }>;
  initializeDefaultPiles: boolean;
  startAtHome?: boolean;
  initialIsSample?: boolean;
  initialSavedProjectSignature?: string;
  initialWasDirty?: boolean;
  initialRecentProjectKey?: string;
  initialStatusKey?: string;
  recoveryStore?: BrowserRecoveryStore;
};

type ActionNoticeValue = {
  id: number;
  message: string;
  tone: ActionNoticeTone;
};

export default function AppSession({
  sample,
  initialProject,
  initializeDefaultPiles,
  startAtHome = false,
  initialIsSample = false,
  initialSavedProjectSignature,
  initialWasDirty = false,
  initialRecentProjectKey,
  initialStatusKey,
  recoveryStore,
}: AppSessionProps) {
  const builtInPileCosts = sample.project.settings.pile_costs;
  const { t, i18n } = useTranslation();
  const [startPage, setStartPage] = useState<ProjectStartPage | null>(startAtHome ? "home" : null);
  const [newProjectFromEditor, setNewProjectFromEditor] = useState(false);
  const [hasOpenedProject, setHasOpenedProject] = useState(!startAtHome);
  const [sampleOpen, setSampleOpen] = useState(initialIsSample);
  const [tourOpen, setTourOpen] = useState(false);
  const appShellRef = useRef<HTMLDivElement>(null);
  const sampleIndicatorRef = useRef<HTMLDivElement>(null);
  const restoreTourFocus = useRef(false);
  useEffect(() => {
    if (!tourOpen && restoreTourFocus.current) {
      restoreTourFocus.current = false;
      sampleIndicatorRef.current?.querySelector("button")?.focus();
    }
  }, [tourOpen]);
  const [startActionBusy, setStartActionBusy] = useState(false);
  const startActionRef = useRef(false);
  const [startupProjectPending, setStartupProjectPending] = useState(startAtHome);
  const [hostSnapshot, setHostSnapshot] = useState(() => ({ host: getSiteHost() }));
  const { host: siteHost } = hostSnapshot;
  const initialDocsFileId = siteHost?.initialFileId;
  const hostPreferences = sitePreferences(siteHost);
  const [docsSession] = useState(createDocsSession);
  const [docsFile, setDocsFile] = useState<DocsFile | null>(null);
  const docsOpening = useRef(false);
  const docsSaving = useRef(false);
  const [docsSaveAsOpen, setDocsSaveAsOpen] = useState(false);
  const [openPanelRequested, setOpenPanelRequested] = useState(false);
  const initialDocsOpen = useRef<{ host: SiteHost; id: string } | null>(null);
  const openDocsRef = useRef<((id: string) => Promise<boolean>) | null>(null);
  const readOnly = docsFile?.readOnly ?? false;
  const bindDocsFile = useCallback((file: DocsFile | null, text?: string) => {
    docsSession.install(file, text);
    setDocsFile(file);
  }, [docsSession]);

  useEffect(() => {
    if (!PLATFORM_BUILD) return;
    const refresh = () => setHostSnapshot({ host: getSiteHost() });
    window.addEventListener("openaec-host-ready", refresh);
    window.addEventListener("openaec-host-preferences", refresh);
    refresh();
    return () => {
      window.removeEventListener("openaec-host-ready", refresh);
      window.removeEventListener("openaec-host-preferences", refresh);
    };
  }, []);

  const isDesktop = isDesktopRuntime();
  const file = useSyncExternalStore(subscribe, getState);
  const [connected, setConnected] = useState(!isDesktop);
  const [managedProject, dispatchProject] = useReducer(
    projectHistoryReducer,
    initialProject,
    (project) => createManagedProjectState(createInitialProjectState(
      project.project,
      {
        initializeDefaultPiles,
        defaultPilePlanName: i18n.language.startsWith("nl") ? "Basisplan" : "Base plan",
      },
      project.keys,
    )),
  );
  const projectState = managedProject.present;
  const initialGroupSelectionRef = useRef({
    loadPoints: projectState.loadPoints,
    loadPointId: projectState.selectedLoadPointIds.length === 1
      ? projectState.selectedLoadPointId
      : null,
    handled: false,
  });
  const [analysisPipeline] = useState(() => (
    createPileOptionAnalysisController(calculatePileOptionAnalysisCore)
  ));
  const projectStateRef = useRef(projectState);
  projectStateRef.current = projectState;
  const [selectPersistence] = useState(() => createProjectPersistenceSelector());
  const mcpProjectMarkerRef = useRef<ReturnType<typeof createProjectMarker> | null>(null);
  mcpProjectMarkerRef.current ??= createProjectMarker(selectPersistence);
  useEffect(() => {
    if (isDesktop) return;
    draftsIn(() => mcpProjectMarkerRef.current!.observe(projectStateRef.current).project_instance_id);
    return () => { dropDrafts(); draftsIn(() => null); };
  }, [isDesktop]);
  const mcpAnalysisBaselineRef = useRef({
    request: projectState.analysisRequest,
    options: projectState.pileOptionsByLoadPointId,
    selections: projectState.selectedCptsByLoadPointId,
  });
  if (mcpAnalysisBaselineRef.current.request !== projectState.analysisRequest) {
    mcpAnalysisBaselineRef.current = {
      request: projectState.analysisRequest,
      options: projectState.pileOptionsByLoadPointId,
      selections: projectState.selectedCptsByLoadPointId,
    };
  }
  const mcpAnalysisReady = projectState.pileOptionsByLoadPointId !== mcpAnalysisBaselineRef.current.options
    && projectState.selectedCptsByLoadPointId !== mcpAnalysisBaselineRef.current.selections;
  const loadPointGroups = useLoadPointGroups(
    projectState.loadPoints,
    projectState.loadPointGroupingSettings,
  );
  const { hasCompletedLoadPointGroups, technicalPileOptionsByLoadPointId, technicalAssignmentInput, technicalAssignment } =
    useProjectTechnicalAssignment(projectState, loadPointGroups);
  const loadPointGroupsRef = useRef(loadPointGroups.groups);
  loadPointGroupsRef.current = loadPointGroups.groups;
  const { pending: pileAssignmentPending, apply: applyGroupedPileConfiguration, invalidate: invalidatePileAssignmentRequests } =
    usePileAssignment({
      currentState: () => projectStateRef.current,
      currentGroups: () => loadPointGroupsRef.current,
      groupsReady: () => hasCompletedLoadPointGroups,
      commit: (update) => commitProjectState(update),
      blocked: (names) => showActionNotice(t("loadPointGroups.assignmentBlocked", { names: names.join(", ") }), "error"),
      failed: (message) => showActionNotice(message, "error"),
    });
  const { pending: groupEditPending, preview: previewGroupEdit, apply: applyGroupEdit } = useGroupEdit({
    currentState: () => projectStateRef.current,
    ready: () => !loadPointGroups.pending && loadPointGroups.error === null,
    commit: (update, action) => commitProjectState(update, action),
    blocked: (reason) => showActionNotice(t(`loadPointGroups.editBlocked.${reason}`), "error"),
  });
  const setProjectState = useCallback((update: SetStateAction<ProjectState>) => {
    dispatchProject({ type: "runtime", update });
  }, []);
  useEffect(() => {
    const initialSelection = initialGroupSelectionRef.current;
    if (
      initialSelection.handled
      || initialSelection.loadPoints !== projectState.loadPoints
      || loadPointGroups.pending
      || loadPointGroups.error !== null
      || loadPointGroups.topology === null
    ) {
      return;
    }
    initialSelection.handled = true;
    setProjectState((current) => {
      if (current.loadPoints !== initialSelection.loadPoints) return current;
      const selection = expandInitialReactViewerLoadPointGroup(
        current,
        initialSelection.loadPointId,
        loadPointGroups.groups,
      );
      return selection === current ? current : { ...current, ...selection };
    });
  }, [
    loadPointGroups.error,
    loadPointGroups.groups,
    loadPointGroups.pending,
    loadPointGroups.topology,
    projectState.loadPoints,
    setProjectState,
  ]);

  const panelEdit = useCallback((update: SetStateAction<ProjectState>, typing = false) => {
    const before = projectStateRef.current;
    const next = normalizeProjectContentState(typeof update === "function" ? update(before) : update);
    if (next === before) return;
    if (projectContentEquals(captureProjectContent(before), captureProjectContent(next))
      && before.activePilePlanId === next.activePilePlanId) {
      dispatchProject({ type: "runtime", update: next });
      return;
    }
    if (before.loadPointGroupingSettings !== next.loadPointGroupingSettings) {
      const previous = before.loadPointGroupingSettings;
      const { automatic, maxEdgeDistanceM } = next.loadPointGroupingSettings;
      if (automatic !== previous.automatic || maxEdgeDistanceM !== previous.maxEdgeDistanceM) {
        return runCommand("group.settings", {
          ...(automatic !== previous.automatic && { automatic }),
          ...(maxEdgeDistanceM !== previous.maxEdgeDistanceM && { max_edge_distance_m: maxEdgeDistanceM }),
        });
      }
    }
    if (before.showLoadPointGroups !== next.showLoadPointGroups) {
      return runCommand("drawing.update", { showLoadPointGroups: next.showLoadPointGroups });
    }
    if (before.ilpOptimizationSettings !== next.ilpOptimizationSettings) {
      const previous = before.ilpOptimizationSettings;
      const settings: Record<string, unknown> = Object.fromEntries(Object.entries(next.ilpOptimizationSettings)
        .filter(([key, value]) => JSON.stringify(previous[key as keyof typeof previous]) !== JSON.stringify(value)));
      if (settings.transition_weights) {
        const previousWeights = previous.transition_weights;
        settings.transition_weights = Object.fromEntries(Object.entries(next.ilpOptimizationSettings.transition_weights)
          .filter(([key, value]) => previousWeights[key as keyof typeof previousWeights] !== value));
      }
      if (Object.keys(settings).length) return runCommand("optimization.settings", { settings });
    }
    const identity = getMarker().project_instance_id;
    commitPanel(current => {
      if (identity !== getMarker().project_instance_id) throw new Error(t("projectEdit.projectChanged"));
      if (current === before) return next;
      if (typeof update === "function") return normalizeProjectContentState(update(current));
      if (selectPersistence(current).signature !== selectPersistence(before).signature) throw new Error(t("projectEdit.projectChanged"));
      return next;
    }, typing);
  }, [selectPersistence, t]);
  const commitProjectState = useCallback((
    update: SetStateAction<ProjectState>,
    action?: HistoryAction,
  ) => {
    if (docsSession.file?.readOnly) {
      dispatchProject({ type: "runtime", update: current => {
        const next = normalizeProjectContentState(typeof update === "function" ? update(current) : update);
        return projectContentEquals(captureProjectContent(current), captureProjectContent(next)) ? next : current;
      } });
      return;
    }
    if (isDesktop) return panelEdit(update);
    dispatchProject({ type: "commit", update, action });
  }, [docsSession, isDesktop, panelEdit]);
  const { pending: cptEditPending, save: saveCptSelection, applyMethod: applyCptSelectionMethod } = useManualCptSelectionEdit({
    currentState: () => projectStateRef.current,
    commit: update => commitProjectState(update),
    submit: isDesktop && !docsSession.file?.readOnly ? submitCptSelection : undefined,
    blocked: () => showActionNotice(t("rightPanel:cpts.saveBlocked"), "error"),
    failed: () => showActionNotice(t("rightPanel:cpts.saveFailed"), "error"),
  });
  const amendProjectState = useCallback((update: SetStateAction<ProjectState>) => {
    if (isDesktop) return panelEdit(update, true);
    if (!docsSession.file?.readOnly) dispatchProject({ type: "amend", update });
  }, [docsSession, isDesktop, panelEdit]);
  const [symbolScaleHistory] = useState(() => createSymbolScaleHistory({
    commit: commitProjectState,
    amend: amendProjectState,
  }));
  const replaceProjectState = useCallback((state: ProjectState) => {
    if (PLATFORM_BUILD) bindDocsFile(null);
    if (!isDesktop) dropDrafts();
    setNumbering(null);
    setProjectInformationOpen(false);
    setDocsSaveAsOpen(false);
    setDrivingInspection(null);
    setInitialImportSource(null);
    mcpProjectMarkerRef.current!.reset();
    projectStateRef.current = state;
    initialGroupSelectionRef.current = {
      loadPoints: state.loadPoints,
      loadPointId: state.selectedLoadPointIds.length === 1 ? state.selectedLoadPointId : null,
      handled: false,
    };
    invalidatePileAssignmentRequests();
    dispatchProject({ type: "replace", state });
  }, [bindDocsFile, invalidatePileAssignmentRequests, isDesktop]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mcpWriteEnabled, setMcpWriteEnabled] = useState(false);
  const mcpWriteEnabledRef = useRef(false);
  const [backstageOpen, setBackstageOpen] = useState(false);
  const matchingSurface = useLocationMatchingSurface(projectState.pileLegend);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [openReport, setOpenReport] = useState<ProjectFileSchema | null>(null);
  const [projectInformationOpen, setProjectInformationOpen] = useState(false);
  const [numbering, setNumbering] = useState<NumberingScope | null>(null);
  const [rightTaskPanel, setRightTaskPanel] = useState<RightTaskPanel | null>(null);
  const [drivingInspection, setDrivingInspection] = useState<{ record: PileDrivingRecord; planId: string } | null>(null);
  const [viewerFocusRequest, setViewerFocusRequest] = useState<ViewerFocusRequest | null>(null);
  const [lassoSelectionActive, setLassoSelectionActive] = useState(false);
  const [activeSourceKind, setActiveSourceKind] = useState<InputSourceKind | null>(null);
  const [initialImportSource, setInitialImportSource] = useState<{ role: ImportFileRole; file: File } | null>(null);
  const [isDirty, setIsDirty] = useState(initialWasDirty);
  const isDirtyRef = useRef(isDirty);
  isDirtyRef.current = isDirty;
  const [projectPath, setProjectPath] = useState<string | null>(null);
  const recentProjects = useRecentFiles(!PLATFORM_BUILD);
  const { ready: loadRecentProjects, getSnapshot: getRecentProjects } = recentProjects;
  const [browserRecentPath, setBrowserRecentPathState] = useState<string | null>(initialRecentProjectKey ?? null);
  const browserRecentPathRef = useRef(browserRecentPath);
  const setBrowserRecentPath = (path: string | null) => {
    browserRecentPathRef.current = path;
    setBrowserRecentPathState(path);
  };
  const recentStorageError = () => showActionNotice(t("recentProjects.storageFailed"), "error");
  const rememberDesktopProject = (path: string, schemaVersion: string | null = PRODUCT_INFO.ifcxSchema) => { void recentProjects.addRecentFile(path, schemaVersion ?? undefined).catch(recentStorageError); };
  const removeRecentProject = (path: string) => { void recentProjects.removeRecentFile(path).catch(recentStorageError); };

  const projectPathRef = useRef(projectPath);
  projectPathRef.current = projectPath;
  const [unsavedChangesOpen, setUnsavedChangesOpen] = useState(false);
  const [replacementSaving, setReplacementSaving] = useState(false);
  const replacementSavingRef = useRef(false);
  const [replacementSaveError, setReplacementSaveError] = useState<string | null>(null);
  const appContentRef = useRef<HTMLDivElement | null>(null);
  const explorerWidthRef = useRef(DEFAULT_EXPLORER_WIDTH);
  const rightPanelWidthRef = useRef(DEFAULT_RIGHT_PANEL_WIDTH);
  const userSettingsStoreRef = useRef<UserSettingsStore | null>(null);
  const [userSettings, setUserSettings] = useState<UserSettings>(DEFAULT_USER_SETTINGS);
  const userSettingsRef = useRef(userSettings);
  const [userSettingsReady, setUserSettingsReady] = useState(false);
  const appliedInterfaceScaleRef = useRef<number | null>(null);
  const interfaceScaleNoticeIdRef = useRef(0);
  const [interfaceScaleNotice, setInterfaceScaleNotice] = useState<InterfaceScaleNoticeValue | null>(null);
  const expireInterfaceScaleNotice = useCallback((id: number) => {
    setInterfaceScaleNotice((current) => current?.id === id ? null : current);
  }, []);
  const [statusMessage, setStatusMessage] = useState("");
  const statusMessageTimeoutRef = useRef<number | null>(null);
  const lassoSelectionAvailable = projectState.loadPointLockDraft === null
    && projectState.cptSelectionEditDraft === null;
  const activeLockedLoadPointIdSet = useMemo(() => new Set(getActiveLockedLoadPointIds(
    projectState.pilePlans,
    projectState.activePilePlanId,
  )), [projectState.activePilePlanId, projectState.pilePlans]);
  const groupAssignmentAssessmentInput = useMemo(() => (
    !hasCompletedLoadPointGroups
      ? null
      : {
          groups: loadPointGroups.groups,
          assignments: projectState.selectedPileConfigurationsByLoadPoint,
          lockedLoadPointIds: [...activeLockedLoadPointIdSet],
        }
  ), [
    activeLockedLoadPointIdSet,
    loadPointGroups.groups,
    hasCompletedLoadPointGroups,
    projectState.selectedPileConfigurationsByLoadPoint,
  ]);
  const groupAssignmentAssessment = useGroupAssignmentAssessment(
    groupAssignmentAssessmentInput,
  );

  useEffect(() => {
    invalidatePileAssignmentRequests();
  }, [invalidatePileAssignmentRequests, projectState.activePilePlanId]);

  useEffect(() => {
    setLassoSelectionActive((active) => transitionLassoSelectionMode(active, {
      type: "editing-context",
      available: lassoSelectionAvailable,
    }));
  }, [lassoSelectionAvailable]);

  useEffect(() => {
    const dismissLassoSelection = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setLassoSelectionActive((active) => transitionLassoSelectionMode(active, { type: "dismiss" }));
    };
    window.addEventListener("keydown", dismissLassoSelection);
    return () => window.removeEventListener("keydown", dismissLassoSelection);
  }, []);
  const showStatusMessage = useCallback((message: string) => {
    if (statusMessageTimeoutRef.current !== null) window.clearTimeout(statusMessageTimeoutRef.current);
    setStatusMessage(message);
    statusMessageTimeoutRef.current = window.setTimeout(() => {
      setStatusMessage("");
      statusMessageTimeoutRef.current = null;
    }, 3500);
  }, []);
  const [actionNotice, setActionNotice] = useState<ActionNoticeValue>({
    id: 0,
    message: "",
    tone: "neutral",
  });
  const actionNoticeIdRef = useRef(0);
  const actionNoticeTimeoutRef = useRef<number | null>(null);
  const showActionNotice = useCallback((message: string, tone: ActionNoticeTone = "neutral") => {
    if (actionNoticeTimeoutRef.current !== null) window.clearTimeout(actionNoticeTimeoutRef.current);
    actionNoticeIdRef.current += 1;
    setActionNotice({ id: actionNoticeIdRef.current, message, tone });
    actionNoticeTimeoutRef.current = window.setTimeout(() => {
      setActionNotice((current) => ({ ...current, message: "" }));
      actionNoticeTimeoutRef.current = null;
    }, 3500);
  }, []);

  const defaultSelectionRequestRef = useRef<typeof projectState.analysisRequest | null>(null);
  const defaultSelectionKeepsDirtyRef = useRef(false);
  const replacementResolverRef = useRef<((proceed: boolean) => void) | null>(null);
  const [initialProjectSignature] = useState(() => projectStateSignature(projectState));
  const [savedProjectSignature, setSavedProjectSignature] = useState(
    initialWasDirty
      ? (initialSavedProjectSignature ?? "")
      : initialProjectSignature,
  );
  const savedProjectSignatureRef = useRef(savedProjectSignature);
  const recoveredDirtySignatureRef = useRef(initialWasDirty ? initialProjectSignature : null);
  const updateSavedProjectSignature = useCallback((signature: string) => {
    recoveredDirtySignatureRef.current = null;
    savedProjectSignatureRef.current = signature;
    setSavedProjectSignature(signature);
  }, []);
  const projectActionRef = useRef<(() => Promise<boolean>) | null>(null);
  const openProjectActionRef = useRef<(() => void) | null>(null);
  const projectFileInput = useRef<HTMLInputElement>(null);
  const openDesktopProjectPathRef = useRef<((path: string) => Promise<void>) | null>(null);
  const reportProjectOpenFailureRef = useRef<(error: unknown) => void>(() => {});
  const saveShortcutInFlightRef = useRef(false);

  const { workspaceLayout } = userSettings.preferences;
  const { showGroupConflicts } = projectState;
  const tourActive = sampleOpen && tourOpen && !startPage;
  const propertiesVisible = tourActive || workspaceLayout.propertiesVisible;
  const interfaceScalePercent = userSettings.preferences.interfaceScalePercent;
  userSettingsRef.current = userSettings;

  const commitUserSettings = useCallback((next: UserSettings) => {
    userSettingsRef.current = next;
    setUserSettings(next);
    if (userSettingsStoreRef.current) {
      void saveUserSettings(userSettingsStoreRef.current, next);
    }
  }, []);

  function editUserDefaults(next: UserSettings | null): boolean {
    if (!next) return false;
    commitUserSettings(next);
    return true;
  }

  const applyInterfaceScale = useCallback((scale: number) => {
    const normalizedScale = normalizeInterfaceScale(scale);
    const next = patchUserSettings(userSettingsRef.current, {
      interfaceScalePercent: normalizedScale,
    });
    commitUserSettings(next);
    interfaceScaleNoticeIdRef.current += 1;
    setInterfaceScaleNotice({
      id: interfaceScaleNoticeIdRef.current,
      percent: normalizedScale,
    });
  }, [commitUserSettings]);

  const updateWorkspaceLayout = useCallback((patch: Partial<WorkspaceLayoutSettings>) => {
    setUserSettings((current) => {
      const next = patchWorkspaceLayout(current, patch);
      if (userSettingsStoreRef.current) {
        void saveUserSettings(userSettingsStoreRef.current, next);
      }
      return next;
    });
  }, []);
  const projectFileCommands = getProjectFileCommands(isDesktop, PLATFORM_BUILD);
  const canUndo = isDesktop ? file.canUndo : managedProject.history.past.length > 0;
  const canRedo = isDesktop ? file.canRedo : managedProject.history.future.length > 0;
  const historyStep = (type: "undo" | "redo") => {
    if (!isDesktop) {
      void finishPendingFields().then(() => { dropDrafts(); dispatchProject({ type }); }, saveError);
    }
    else if (type === "undo") runCommand("edit.undo");
    else runCommand("edit.redo");
  };
  const undoEntry = managedProject.history.past[managedProject.history.past.length - 1];
  const redoEntry = managedProject.history.future[managedProject.history.future.length - 1];
  const historyTranslate = useCallback((key: string, options?: Record<string, unknown>) => (
    t(key, options)
  ), [t]);
  const undoLabel = undoEntry
    ? t("history.undoLabel", { action: describeHistoryAction(historyTranslate, undoEntry.action) })
    : `${t("undo")} (Ctrl+Z)`;
  const redoLabel = redoEntry
    ? t("history.redoLabel", { action: describeHistoryAction(historyTranslate, redoEntry.action) })
    : `${t("redo")} (Ctrl+Y)`;
  const availablePileConfigurations = useMemo(
    () => getAvailablePileConfigurationCatalog(projectState.pileOptionsByLoadPointId),
    [projectState.pileOptionsByLoadPointId],
  );
  const {draft: persistedProjectDraft, signature: persistedProjectSignature} = selectPersistence(projectState);
  useEffect(() => {
    if (isDesktop) { setIsDirty(file.unsaved); return; }
    if (readOnly) {
      setIsDirty(false);
      return;
    }
    if (recoveredDirtySignatureRef.current === persistedProjectSignature) {
      setIsDirty(true);
      return;
    }
    recoveredDirtySignatureRef.current = null;
    setIsDirty(persistedProjectSignature !== savedProjectSignature);
  }, [isDesktop, file.unsaved, persistedProjectSignature, readOnly, savedProjectSignature]);

  const recoveryWriter = useMemo(() => recoveryStore ? createBrowserRecoveryWriter({
    store: recoveryStore,
    onError: () => showStatusMessage(t("recovery.unavailable")),
  }) : null, [recoveryStore, showStatusMessage, t]);

  useEffect(() => {
    if (initialStatusKey) showStatusMessage(t(initialStatusKey));
    return () => {
      if (statusMessageTimeoutRef.current !== null) window.clearTimeout(statusMessageTimeoutRef.current);
      if (actionNoticeTimeoutRef.current !== null) window.clearTimeout(actionNoticeTimeoutRef.current);
    };
  }, [initialStatusKey, showStatusMessage, t]);

  useEffect(() => {
    if (!recoveryWriter) return;
    recoveryWriter.markReady();
    return () => {
      void recoveryWriter.flush().finally(() => recoveryWriter.dispose());
    };
  }, [recoveryWriter]);

  useEffect(() => {
    if (!recoveryWriter) return;
    const flushRecovery = () => {
      void finishPendingFields().then(() => recoveryWriter.flush(), () => recoveryWriter.flush());
    };
    const flushHiddenRecovery = () => {
      if (document.visibilityState === "hidden") flushRecovery();
    };
    window.addEventListener("pagehide", flushRecovery);
    document.addEventListener("visibilitychange", flushHiddenRecovery);
    return () => {
      window.removeEventListener("pagehide", flushRecovery);
      document.removeEventListener("visibilitychange", flushHiddenRecovery);
    };
  }, [recoveryWriter]);

  useEffect(() => {
    if (!hasOpenedProject || !recoveryWriter || projectState.defaultPileSelectionPending) return;
    recoveryWriter.schedule(async () => createBrowserRecoveryRecord({
      appVersion: __APP_VERSION__,
      ifcppText: await writeProjectDocumentCore(persistedProjectDraft),
      projectName: persistedProjectDraft.metadata.name,
      savedProjectSignature,
      isDirty,
      isSample: sampleOpen,
      updatedAt: new Date().toISOString(),
      recentProjectKey: browserRecentPath ?? undefined,
    }));
  }, [browserRecentPath, hasOpenedProject, isDirty, persistedProjectSignature, projectState.defaultPileSelectionPending, recoveryWriter, sampleOpen, savedProjectSignature]);

  useEffect(() => {
    const result = managedProject.lastResult;
    if (!result) return;
    showActionNotice(describeHistoryResult(historyTranslate, result), "neutral");
  }, [historyTranslate, managedProject.lastResult, showActionNotice]);

  useEffect(() => {
    const handleHistoryShortcut = (event: KeyboardEvent) => {
      if (matchingSurface.active || startPage) return;
      dispatchHistoryShortcut(event, historyStep);
    };
    window.addEventListener("keydown", handleHistoryShortcut);
    return () => window.removeEventListener("keydown", handleHistoryShortcut);
  }, [matchingSurface.active, startPage]);


  // Destination history belongs to this open session, never to undo or recovery.
  const source = useRef<{ path: string | null; contents: string } | null>(null);
  const writing = useRef(false);
  const saveError = (reason: unknown) => {
    const message = reason instanceof Error ? reason.message :
      typeof reason === "object" && reason && "message" in reason ? String(reason.message) : String(reason);
    showActionNotice(t("projectSaveBlocked", { message }), "error");
  };
  const writeDesktop = async (path: string, contents: string) => {
    if (writing.current || !isProjectDestination(path)) throw new Error(t("projectDestinationError"));
    const opened = source.current?.path === path ? source.current.contents : null;
    const instance = mcpProjectMarkerRef.current!.observe(projectStateRef.current).project_instance_id;
    writing.current = true;
    try {
      await invokeDesktop("write_project_file", { path, contents, opened });
      if (instance !== mcpProjectMarkerRef.current!.observe(projectStateRef.current).project_instance_id) {
        throw new Error(t("projectEdit.projectChanged"));
      }
      source.current = { path, contents };
    } finally { writing.current = false; }
  };

  const rememberBrowserSave = (key: string | null, name: string, contents: string, opened?: string) =>
    recentProjects.rememberBrowser(opened ? key : null, name, contents, projectFileSchema(contents).version ?? undefined,
      key && opened ? { opened, merge: mergeProjectDocumentCore } : undefined);

  const downloadProject = async (): Promise<boolean> => {
    const captured = projectStateRef.current;
    const { draft: persistedProjectDraft, signature } = selectPersistence(captured);
    const serializeProject = () => writeProjectDocumentCore(persistedProjectDraft);
    const recentKeyAtStart = browserRecentPathRef.current;
    const opened = source.current?.contents;
    const savedInstance = mcpProjectMarkerRef.current!.observe(captured).project_instance_id;
    const sameInstance = () => mcpProjectMarkerRef.current!.observe(projectStateRef.current).project_instance_id === savedInstance;
    const options = {
      fileName: projectFileName(captured.name),
      mimeType: "application/json",
      extensions: [".ifcx"],
      reconcile: async (target: File, generated: Blob) => {
        if (!sameInstance()) throw new Error(t("projectEdit.projectChanged"));
        if (!target.size) return generated;
        const bytes = new Uint8Array(await target.arrayBuffer());
        if (isProjectPackage(bytes)) throw new Error(t("projectPackageProtected"));
        if (!opened) throw new Error(t("projectDestinationError"));
        const current = decodeProject(bytes);
        const merged = await mergeProjectDocumentCore(opened, current, contents);
        return new Blob([merged], { type: generated.type });
      },
    };
    let contents = "";
    const saved = await saveGeneratedFile(options, async () => {
      contents = await serializeProject();
      return new Blob([contents], { type: options.mimeType });
    });
    if (!saved) return false;
    if (sameInstance()) {
      source.current = { path: null, contents };
      updateSavedProjectSignature(signature);
      setIsDirty(selectPersistence(projectStateRef.current).signature !== signature);
    }
    if (!isDesktop) {
      try {
        const key = await rememberBrowserSave(recentKeyAtStart, options.fileName, contents, opened);
        if (sameInstance()) setBrowserRecentPath(key);
      } catch { recentStorageError(); }
    }
    return true;
  };

  const saveDocsProject = async (newName?: string): Promise<boolean> => {
    const host = getSiteHost();
    if (!host) {
      showActionNotice(t("supercloud.unavailable"), "error");
      return false;
    }
    if (docsSaving.current || (docsSession.file?.readOnly && !newName)) return false;
    docsSaving.current = true;
    const captured = projectStateRef.current;
    const marker = mcpProjectMarkerRef.current!.observe(captured);
    const { draft, signature } = selectPersistence(captured);
    const sameProject = () => marker.project_instance_id
      === mcpProjectMarkerRef.current!.observe(projectStateRef.current).project_instance_id;
    try {
      const contents = await writeProjectDocumentCore(draft);
      if (!sameProject() || host !== getSiteHost()) return false;
      const saved = await docsSession.save(host, contents, newName ?? projectFileName(captured.name), !!newName, mergeProjectDocumentCore);
      if (!saved || !sameProject() || host !== getSiteHost()) return false;
      setDocsFile(saved);
      updateSavedProjectSignature(signature);
      const dirty = projectStateSignature(projectStateRef.current) !== signature;
      isDirtyRef.current = dirty;
      setIsDirty(dirty);
      showStatusMessage(t("supercloud.saved", { name: saved.name }));
      return true;
    } catch (reason) {
      saveError(reason);
      return false;
    } finally {
      docsSaving.current = false;
    }
  };

  const guardSave = async (save: () => Promise<boolean>) => {
    try { if (!isDesktop) await finishPendingFields(); return await save(); }
    catch (error) { if (!(error instanceof NotNow)) saveError(error); return false; }
  };

  const saveProjectAs = () => guardSave(async () => {
    if (PLATFORM_BUILD) {
      setDocsSaveAsOpen(true);
      return false;
    }
    if (!isDesktop) return downloadProject();
    const { save } = await import("@tauri-apps/plugin-dialog");
    const path = await save({ defaultPath: projectPath && isProjectDestination(projectPath)
      ? projectPath : projectFileName(projectState.name), filters: [projectSaveFilter] });
    if (!path) return false;
    if (!isProjectDestination(path)) throw new Error(t("projectDestinationError"));
    const original = projectStateRef.current.fileSchema?.package?.path;
    if (original && recentFileIdentity({ path: original }) === recentFileIdentity({ path })) throw new Error(t("projectPackageProtected"));
    await execute("file.saveAs", { path });
    return !getState().unsaved;
  });

  const saveProject = () => guardSave(async () => {
    if (PLATFORM_BUILD) return saveDocsProject();
    if (!isDesktop) return downloadProject();
    if (!projectPath || !isProjectDestination(projectPath)) return saveProjectAs();
    await execute("file.save");
    return !getState().unsaved;
  });

  projectActionRef.current = hasOpenedProject ? saveProject : null;

  useEffect(() => {
    const handleAppShortcut = createAppShortcutHandler({
      isDesktop, canOpen: true, saveInFlight: saveShortcutInFlightRef,
      save: () => projectActionRef.current, open: () => openProjectActionRef.current,
      currentScale: () => userSettingsRef.current.preferences.interfaceScalePercent,
      applyScale: applyInterfaceScale,
    });
    window.addEventListener("keydown", handleAppShortcut, true);
    if (!isDesktop) document.addEventListener("pointerdown", finishField, true);
    return () => {
      window.removeEventListener("keydown", handleAppShortcut, true);
      document.removeEventListener("pointerdown", finishField, true);
    };
  }, [isDesktop]);

  const activePilePlanName = projectState.pilePlans.find(
    (pilePlan) => pilePlan.id === projectState.activePilePlanId,
  )?.name ?? projectState.name;
  const getCadPileTypes = (planId: string) => {
    const plan = resolvePilePlanForExport(projectState, planId);
    return plan ? cadPileTypes(plan.selectedPileConfigurationsByLoadPoint, projectState.pileCostSettings.items) : [];
  };

  const exportMarker=mcpProjectMarkerRef.current!.observe(projectState);
  const [exportPlanChoice,setExportPlanChoice]=useState<{instance:string;id:string}|null>(null);
  useEffect(()=>{if(!backstageOpen)setExportPlanChoice(null);},[backstageOpen]);
  const exportPlanId=exportPlanChoice?.instance===exportMarker.project_instance_id&&projectState.pilePlans.some(plan=>plan.id===exportPlanChoice.id)?exportPlanChoice.id:projectState.activePilePlanId;
  const exportPlanIdRef=useRef(exportPlanId);exportPlanIdRef.current=exportPlanId;
  const exportPilePlanName=projectState.pilePlans.find(plan=>plan.id===exportPlanId)?.name??activePilePlanName;
  const exportContextKey=JSON.stringify([exportMarker,exportPlanId]);
  const exportPlanForPanel = useMemo(() => {
    try { return buildPilePlanExportInputForPlan(projectState, exportPlanId, userSettings.preferences.pileSizeExportFormat, true); }
    catch { return null; }
  }, [projectState, exportPlanId, userSettings.preferences.pileSizeExportFormat]);

  const exportDestination = PLATFORM_BUILD ? { isDesktop: false, browser: { downloadFile: downloadBlob } } : undefined;

  const cadLabels = () => ({
        piles_label: t("backstage:exportPanel.cad.piles"),
        regions_label: t("backstage:exportPanel.cad.regions"),
        unassigned_label: t("backstage:exportPanel.cad.unassigned"),
        legend: {
          title: t("backstage:exportPanel.cad.legendTitle"),
          mark: t("backstage:exportPanel.cad.legendMark"),
          size: t("backstage:exportPanel.cad.legendSize"),
          count: t("backstage:exportPanel.cad.legendCount"),
          cpts: t("backstage:exportPanel.cad.legendCpts"),
        },
      });
  const generateCadFile = async (format: CadFormat, options: CadExportOptions, planId: string) => {
    const plan = resolvePilePlanForExport(projectState, planId);
    if (!plan) throw new Error(t("exportTools.projectChanged"));
    let bytes: Uint8Array;
    try {
      const drawing = await prepareCadDrawing(projectState, plan, cadLabels(), i18n.resolvedLanguage ?? i18n.language,
        userSettings.preferences.pilePlanExportOptions.mark, options);
      bytes = await exportCadDrawingCore(drawing, format);
    } catch (error) {
      if (error instanceof PileCapDrawingError) throw new Error(t("backstage:exportPanel.cad.proposals"));
      if (error instanceof Error && error.message === "cad_regions_unavailable") {
        throw new Error(t("backstage:exportPanel.cad.regionsUnavailable"));
      }
      console.error(error);
      throw new Error(t("backstage:exportPanel.cad.failed", { format: format.toUpperCase() }));
    }
    const current = mcpProjectMarkerRef.current!.observe(projectStateRef.current);
    if (current.project_instance_id !== exportMarker.project_instance_id
      || current.project_revision !== exportMarker.project_revision
      || projectStateRef.current.activePilePlanId !== projectState.activePilePlanId) {
      throw new Error(t("exportTools.projectChanged"));
    }
    return { fileName: pilePlanExportFileName(plan.name, format), bytes };
  };

  const exportCadDrawing = async (format: CadFormat, options: CadExportOptions, planId: string): Promise<void> => {
    if (isDesktop) {
      const params = { ...reviewedProject(getMarker()), plan_id: planId, options, labels: cadLabels(), language: i18n.resolvedLanguage ?? i18n.language,
        mark: userSettings.preferences.pilePlanExportOptions.mark };
      if (format !== "ifcx") {
        await execute("export." + format, params);
        return;
      }
      // An IFCX drawing must use the exclusive create-new writer, even if a
      // native save dialog would otherwise grant overwrite permission.
      const { data } = await execute("export.ifcx", { ...params, return_bytes: true }) as { data: number[] };
      await saveBinaryExport({ fileName: pilePlanExportFileName(resolvePilePlanForExport(projectState, planId)!.name, format),
        mimeType: "application/json", extensions: [".ifcx"] }, Uint8Array.from(data));
      return;
    }
    const { fileName, bytes } = await generateCadFile(format, options, planId);
    await saveBinaryExport({
      fileName,
      mimeType: format === "pdf" ? "application/pdf" : format === "ifcx" ? "application/json" : "application/octet-stream",
      extensions: ["." + format],
    }, bytes, isDesktop ? undefined : { isDesktop: false, browser: { downloadFile: downloadBlob } });
  };

  const exportPilePlan = async (format: "xlsx" | "csv", pileSizeFormat: PileSizeExportFormat = "numeric", options?: ExportOptions): Promise<void> => {
    if (isDesktop) {
      await execute("export." + format, { ...reviewedProject(getMarker()), plan_id: exportPlanId, size_format: pileSizeFormat, options });
      return;
    }
    const input = buildPilePlanExportInputForPlan(projectState, exportPlanId, pileSizeFormat, !!options);
    const bytes = options ? await exportConfiguredPilePlanCore(format, input, options) : format === "xlsx"
      ? await exportPilePlanXlsxCore(input)
      : await exportPilePlanCsvCore(input);
    if(exportContextKey!==JSON.stringify([mcpProjectMarkerRef.current!.observe(projectStateRef.current),exportPlanIdRef.current]))throw new Error(t("exportTools.projectChanged"));
    await saveBinaryExport(
      {
        fileName: pilePlanExportFileName(`${exportPilePlanName}${options?.include_proposals && input.hasProposals ? "-proposals" : ""}`, format),
        mimeType: format === "xlsx"
          ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          : "text/csv",
        extensions: [`.${format}`],
      },
      bytes,
      exportDestination,
    );
  };

  const exportRevision = async (format: "xlsx" | "csv", request: RevitRevisionInput, capturedContext: string): Promise<void> => {
    const currentContext = () => JSON.stringify([mcpProjectMarkerRef.current!.observe(projectStateRef.current), exportPlanIdRef.current]);
    if (currentContext() !== capturedContext) throw new Error(t("exportTools.projectChanged"));
    if (isDesktop) {
      await execute("export." + format, { ...reviewedProject(getMarker()), plan_id: exportPlanId, ...revisionParams(request) });
      return;
    }
    const bytes = await exportRevitRevisionCore(format, request);
    if (currentContext() !== capturedContext) throw new Error(t("exportTools.projectChanged"));
    await saveBinaryExport({fileName:pilePlanExportFileName(`${exportPilePlanName}-changes${request.options.include_proposals && request.newPlan.hasProposals && !request.newSource ? "-proposals" : ""}`,format),
      mimeType:format === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "text/csv", extensions:[`.${format}`]},bytes,exportDestination);
  };

  const confirmProjectReplacement = useCallback(async (): Promise<boolean> => {
    if (!isDesktop) await finishPendingFields();
    const changed = !isDesktop && !readOnly &&
      selectPersistence(projectStateRef.current).signature !== savedProjectSignatureRef.current;
    if (!changed && !isDirtyRef.current) return true;
    if (replacementResolverRef.current) return false;
    setReplacementSaveError(null);
    setUnsavedChangesOpen(true);
    return new Promise((resolve) => {
      replacementResolverRef.current = resolve;
    });
  }, [isDesktop, readOnly, selectPersistence]);

  const resolveProjectReplacement = (proceed: boolean) => {
    setUnsavedChangesOpen(false);
    const resolve = replacementResolverRef.current;
    replacementResolverRef.current = null;
    resolve?.(proceed);
  };

  const saveBeforeProjectReplacement = async () => {
    if (replacementSavingRef.current) return;
    replacementSavingRef.current = true;
    setReplacementSaving(true);
    setReplacementSaveError(null);
    try {
      let saved: boolean;
      if (PLATFORM_BUILD) {
        saved = await saveProject() && !isDirtyRef.current;
        if (!saved) setReplacementSaveError(t("unsaved.saveFailed"));
      } else if (isDesktop) {
        saved = await saveProject();
      } else {
        const captured = projectStateRef.current;
        const signature = projectStateSignature(captured);
        const instance = mcpProjectMarkerRef.current!.observe(captured).project_instance_id;
        saved = await saveBrowserProjectLocally({
          state: captured,
          recentKey: browserRecentPathRef.current,
          serialize: writeProjectDocumentCore,
          remember: (key, name, contents) => rememberBrowserSave(key, name, contents, source.current?.contents),
          isCurrent: () => mcpProjectMarkerRef.current!.observe(projectStateRef.current).project_instance_id === instance
            && projectStateSignature(projectStateRef.current) === signature,
          didSave: (key, savedSignature) => {
            setBrowserRecentPath(key);
            updateSavedProjectSignature(savedSignature);
            isDirtyRef.current = false;
            setIsDirty(false);
          },
        });
      }
      if (saved) resolveProjectReplacement(true);
    } catch (reason) {
      setReplacementSaveError(t("projectSaveBlocked", { message: reason instanceof Error ? reason.message : String(reason) }));
    } finally {
      replacementSavingRef.current = false;
      setReplacementSaving(false);
    }
  };

  const handleProjectStateChange = (nextState: typeof projectState) => {
    commitProjectState(synchronizeManualCptSelection(nextState));
  };

  const applyValidatedProjectEdit = async (
    prepare: (state: ProjectState) => Promise<PreparedProjectDocumentEdit>,
    reportFailure = true,
  ): Promise<boolean> => {
    if (docsSession.file?.readOnly) return false;
    const captured = projectStateRef.current;
    const signature = projectStateSignature(captured);
    try {
      const prepared = await prepare(captured);
      if (projectStateSignature(projectStateRef.current) !== signature) {
        showActionNotice(t("projectEdit.projectChanged"), "error");
        return false;
      }
      if (prepared.changed) flushSync(() => commitProjectState((current) => (
        projectStateSignature(current) === signature ? prepared.update(current) : current
      )));
      return true;
    } catch (error) {
      if (!reportFailure) throw error;
      showActionNotice(t("projectEdit.failed"), "error");
      return false;
    }
  };

  const applyLegendEditor = async (draft: LegendEditorDraft, enableTipLevelRegions: boolean) => {
    if (!isDesktop) return applyValidatedProjectEdit((state) => prepareLegendEditorEdit(state, draft, enableTipLevelRegions));
    try {
      await execute("legend.update", legendEditorParameters(projectState, draft, enableTipLevelRegions));
      return true;
    } catch {
      showActionNotice(t("projectEdit.failed"), "error");
      return false;
    }
  };

  const applyCostCatalogEdit = (actions: CostCatalogAction[]) =>
    isDesktop && actions.length && actions.length <= 500 ? execute("cost.edit", { actions }).then(() => true) :
      trackFieldEdit(applyValidatedProjectEdit((state) => preparePileCostCatalogEdit(state, actions), false));

  const loadCostCatalogDefault = (catalog: PileCostSettings) =>
    isDesktop ? execute("cost.load", { items: catalog.items }).then(() => true, () => {
      showActionNotice(t("projectEdit.failed"), "error");
      return false;
    }) : applyValidatedProjectEdit((state) => preparePileCostCatalogDefaultEdit(state, catalog));

  const handleSourceLoadPointSelection = (intent: SourceLoadPointSelection) => {
    if (projectState.loadPointLockDraft !== null || cptEditPending) return;
    const loadPointIds = intent.loadPointIds.filter((id) => !activeLockedLoadPointIdSet.has(id));
    if (loadPointIds.length === 0) return;
    const selection = intent.mode === "toggle"
      ? toggleReactViewerLoadPoint(projectState, loadPointIds[0], loadPointGroups.groups)
      : intent.mode === "add"
        ? addReactViewerLoadPoints(projectState, loadPointIds, loadPointGroups.groups)
        : setReactViewerLoadPoints(projectState, loadPointIds, loadPointGroups.groups);
    handleProjectStateChange({ ...projectState, ...selection });
  };

  const handleSourceCptSelection = (cptId: number) => {
    if (projectState.loadPointLockDraft !== null || cptEditPending) return;
    handleProjectStateChange(projectState.cptSelectionEditDraft
      ? toggleManualCpt(projectState, cptId)
      : { ...projectState, ...openReactViewerCpt(projectState, cptId) });
  };

  const clearSourceSelection = () => {
    if (projectState.loadPointLockDraft !== null || cptEditPending) return;
    handleProjectStateChange({ ...projectState, ...clearReactViewerSelection(projectState) });
  };

  const importPilePlan = async (patch: PilePlanImportPatch, fileName: string, file?: PlanFile) => {
    if (isDesktop) {
      if (!file) throw new Error(t("projectEdit.projectChanged"));
      await execute("planImport.apply", { ...file, allow_partial_import: true });
      return;
    }
    const signature = projectStateSignature(projectState);
    await validatePlanAssignments(projectState, patch, () => requireCurrentGroups(loadPointGroups));
    if (signature !== projectStateSignature(projectStateRef.current)) throw new Error(t("projectEdit.projectChanged"));
    commitProjectState((current) => applyPilePlanImportAsNewPlan(
      current,
      patch,
      pilePlanNameFromFileName(fileName),
    ));
  };

  const pilePlanLanguage = (): PilePlanLanguage => i18n.language.startsWith("nl") ? "nl" : "en";

  const activatePilePlan = (pilePlanId: string) => {
    setActiveSourceKind(null);
    invalidatePileAssignmentRequests();
    if (isDesktop) return runCommand("plan.activate", { plan_id: pilePlanId });
    setProjectState((current) => activatePilePlanState(current, pilePlanId));
  };

  const startLockEditing = () => {
    setRightTaskPanel(null);
    setProjectState(beginLoadPointLockEditing);
  };
  const cancelLockEditing = () => setProjectState(cancelLoadPointLockEditing);
  const unlockAllInDraft = () => setProjectState(clearLoadPointLockDraft);
  const applyLockEditing = async () => {
    const { loadPointLockDraft: draft, activePilePlanId: plan_id, pilePlans } = projectState;
    if (!isDesktop || !draft) return commitProjectState(finishLoadPointLockEditing);
    const previous = new Set(getActiveLockedLoadPointIds(pilePlans, plan_id));
    const changes = [...new Set([...previous, ...draft])].filter(id => previous.has(id) !== draft.has(id))
      .map(load_point_id => ({ load_point_id, locked: draft.has(load_point_id) }));
    if (changes.length > 500) return commitProjectState(finishLoadPointLockEditing);
    try {
      if (changes.length) await execute("pile.lockBatch", { plan_id, changes });
      setProjectState(current => current.loadPointLockDraft !== draft ? current : {
        ...current, loadPointLockDraft: null, loadPointLockSelectionSnapshot: null,
      });
    } catch { showActionNotice(t("projectEdit.failed"), "error"); }
  };

  const renameProjectPilePlan = (pilePlanId: string, name: string) => {
    if (!name.trim()) return;
    if (isDesktop) return runCommand("plan.rename", { plan_id: pilePlanId, name });
    commitProjectState((current) => {
      const synchronized = synchronizeActivePilePlan(
        current.pilePlans,
        current.activePilePlanId,
        current.selectedPileConfigurationsByLoadPoint,
      );
      const pilePlans = renamePilePlan(synchronized, pilePlanId, name);
      if (pilePlans === synchronized || pilePlans.every((plan, index) => plan.name === synchronized[index]?.name)) {
        return current;
      }
      return { ...current, pilePlans };
    });
  };

  const duplicateProjectPilePlan = (pilePlanId: string) => {
    if (isDesktop) return runCommand("plan.duplicate", { plan_id: pilePlanId });
    commitProjectState((current) => {
      return {
        ...current,
        ...duplicatePilePlan({
          ...current,
          sourcePilePlanId: pilePlanId,
          language: pilePlanLanguage(),
        }),
      };
    });
  };

  const deleteProjectPilePlan = (pilePlanId: string) => {
    if (isDesktop) return runCommand("plan.delete", { plan_id: pilePlanId });
    commitProjectState((current) => {
      if (current.pilePlans.length <= 1) return current;
      return { ...current, ...deletePilePlan({ ...current, pilePlanId }) };
    });
  };

  const { pending: creatingPilePlan, create: createFreshPilePlan } = useNewPilePlan({
    snapshot: () => ({ state: projectStateRef.current, groups: loadPointGroupsRef.current,
      options: technicalPileOptionsByLoadPointId,
      ready: hasCompletedLoadPointGroups && technicalAssignment.status === "ready" }),
    language: pilePlanLanguage,
    commit: (update) => commitProjectState(update),
    failed: (error) => console.error("Failed to create pile plan", error),
  });

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const store = PLATFORM_BUILD ? createSiteSettingsStore(siteHost) : await createPlatformUserSettingsStore({
          isTauri: isDesktop,
          indexedDb: window.indexedDB,
        });
        const settings = await loadUserSettings(
          store,
          PLATFORM_BUILD ? undefined : (key, fallback) => getSetting(key, fallback),
        );
        if (cancelled) return;
        const managed = sitePreferences(getSiteHost());
        applyTheme(managed.theme ?? settings.preferences.theme, settings.preferences.workspaceAppearance);
        await changeLanguage(managed.language ?? settings.preferences.language);
        if (isDesktop) {
          await applyDesktopInterfaceScale(settings.preferences.interfaceScalePercent);
          appliedInterfaceScaleRef.current = settings.preferences.interfaceScalePercent;
        }
        if (cancelled) return;
        userSettingsStoreRef.current = store;
        explorerWidthRef.current = settings.preferences.workspaceLayout.explorerWidth;
        rightPanelWidthRef.current = settings.preferences.workspaceLayout.propertiesWidth;
        setUserSettings(settings);
        if (!PLATFORM_BUILD) await saveUserSettings(store, settings);
      } catch (error) {
        console.error("Failed to initialize user settings", error);
      } finally {
        if (!cancelled) setUserSettingsReady(true);
      }
    })();
    return () => { cancelled = true; };
  }, [applyInterfaceScale, isDesktop, siteHost]);

  useEffect(() => {
    if (!PLATFORM_BUILD || !userSettingsReady) return;
    const preferences = sitePreferences(hostSnapshot.host);
    const current = userSettingsRef.current.preferences;
    applyTheme(preferences.theme ?? current.theme, current.workspaceAppearance);
    void changeLanguage(preferences.language ?? current.language);
  }, [hostSnapshot, userSettings.preferences.language, userSettings.preferences.theme,
    userSettings.preferences.workspaceAppearance, userSettingsReady]);

  useEffect(() => {
    if (!isDesktop) return;
    if (appliedInterfaceScaleRef.current === interfaceScalePercent) return;
    appliedInterfaceScaleRef.current = interfaceScalePercent;
    void applyDesktopInterfaceScale(interfaceScalePercent);
  }, [interfaceScalePercent, isDesktop]);

  useCptSelectionPreview(projectState, setProjectState);

  useEffect(() => {
    if (!hasOpenedProject) return;
    const analysisRequest = projectState.analysisRequest;
    void analysisPipeline.run({
      bearingCapacities: projectState.bearingCapacities,
      cpts: projectState.cpts,
      globalSettings: projectState.globalCptSelectionSettings,
      loadPoints: analysisLoadPoints(projectState),
      manualCptIdsByLoadPoint: projectState.manualCptIdsByLoadPoint,
      settingsByLoadPoint: projectState.cptSelectionSettingsByLoadPoint,
      includeCptFrdRows: projectState.cptFrdRowsByCptId.size === 0,
      groupingSettings: projectState.loadPointGroupingSettings,
      groupingLoadPoints: projectState.loadPoints,
    }).then((outcome) => {
      if (outcome.status === "applied") {
        const analysis = outcome.result;
        setProjectState((current) => current.analysisRequest !== analysisRequest ? current : ({
          ...current,
          pileOptionsByLoadPointId: new Map([
            ...current.pileOptionsByLoadPointId,
            ...analysis.pileOptionsByLoadPointId,
          ]),
          selectedCptsByLoadPointId: new Map([
            ...current.selectedCptsByLoadPointId,
            ...analysis.selectedCptsByLoadPointId,
          ]),
          cptFrdRowsByCptId: analysis.cptFrdRowsByCptId ?? current.cptFrdRowsByCptId,
          analysisError: null,
        }));
        return;
      }
      if (outcome.status === "failed") {
        console.error("Failed to load pile option analysis", outcome.error);
        setProjectState((current) => current.analysisRequest !== analysisRequest ? current : ({
          ...current,
          analysisError: outcome.error instanceof Error
            ? outcome.error.message
            : String(outcome.error),
        }));
      }
    });

    return () => {
      analysisPipeline.invalidate();
    };
  }, [hasOpenedProject, analysisPipeline, projectState.analysisRequest, projectState.loadPointGroupingSettings]);

  useEffect(() => {
    if (
      !projectState.defaultPileSelectionPending
      || projectState.pileOptionsByLoadPointId.size !== projectState.loadPoints.length
      || !hasCompletedLoadPointGroups
    ) {
      return;
    }
    const analysisRequest = projectState.analysisRequest;
    if (defaultSelectionRequestRef.current === analysisRequest) {
      return;
    }
    defaultSelectionRequestRef.current = analysisRequest;

    chooseDefaultPileOptionsCore({
      groups: loadPointGroups.groups,
      optionsByLoadPointId: projectState.pileOptionsByLoadPointId,
      pileHeadLevelM: projectState.pileHeadLevelM ?? 0,
      costSettings: projectState.pileCostSettings,
    }).then((choices) => {
      const applyChoices = (current: ProjectState) => {
        if (current.analysisRequest !== analysisRequest) return current;
        const next = {
          ...current,
          selectedPileConfigurationsByLoadPoint: mergeDefaultPileChoices(
            current.selectedPileConfigurationsByLoadPoint,
            choices,
          ),
          defaultPileSelectionPending: false,
          analysisError: null,
        };
        if (savedProjectSignatureRef.current !== "" && !defaultSelectionKeepsDirtyRef.current) {
          updateSavedProjectSignature(projectStateSignature(next));
          setIsDirty(false);
        }
        return next;
      };
      if (defaultSelectionKeepsDirtyRef.current) {
        amendProjectState(applyChoices);
      } else {
        if (isDesktop) commitProjectState(applyChoices);
        else setProjectState(applyChoices);
      }
    }).catch((error: unknown) => {
      console.error("Failed to choose default pile options", error);
      setProjectState((current) => current.analysisRequest !== analysisRequest ? current : ({
        ...current,
        defaultPileSelectionPending: false,
        analysisError: error instanceof Error ? error.message : String(error),
      }));
    }).finally(() => {
      defaultSelectionKeepsDirtyRef.current = false;
      if (defaultSelectionRequestRef.current === analysisRequest) {
        defaultSelectionRequestRef.current = null;
      }
    });
  }, [
    projectState.analysisRequest,
    projectState.defaultPileSelectionPending,
    projectState.loadPoints.length,
    hasCompletedLoadPointGroups,
    loadPointGroups.groups,
    projectState.pileCostSettings,
    projectState.pileOptionsByLoadPointId,
  ]);

  usePileOptionCosts(projectState, setProjectState);

  const ilp = useIlpOptimization(projectState, loadPointGroups.groups,
    !readOnly && hasCompletedLoadPointGroups && projectState.analysisError === null
      && !projectState.defaultPileSelectionPending && projectState.cptSelectionEditDraft === null
      && projectState.loadPointLockDraft === null && projectState.loadPoints.length > 0
      && projectState.pileOptionsByLoadPointId.size === projectState.loadPoints.length,
    commitProjectState, pilePlanLanguage(),userSettings.preferences.optimizationTimeLimitSeconds);
  // Undo gives the module the project again under another instance id, but it is the same document on the screen.
  const documentId = isDesktop ? file.front : exportMarker.project_instance_id;
  useEffect(() => { ilp.setNewPlanName(null); }, [documentId, ilp.setNewPlanName]);
  const mcpOptimizationRef=useRef(ilp);
  mcpOptimizationRef.current=ilp;
  const showingOptimizationPreview=ilp.displayState!==projectState;
  const displayedGroupAssignmentInput=useMemo(()=>!showingOptimizationPreview||!hasCompletedLoadPointGroups?null:{
    groups:loadPointGroups.groups,
    assignments:ilp.displayState.selectedPileConfigurationsByLoadPoint,
    lockedLoadPointIds:getActiveLockedLoadPointIds(ilp.displayState.pilePlans,ilp.displayState.activePilePlanId),
  },[showingOptimizationPreview,hasCompletedLoadPointGroups,loadPointGroups.groups,
    ilp.displayState.selectedPileConfigurationsByLoadPoint,ilp.displayState.pilePlans,ilp.displayState.activePilePlanId]);
  const previewGroupAssignmentAssessment=useGroupAssignmentAssessment(displayedGroupAssignmentInput);
  const displayedGroupAssignmentAssessment=showingOptimizationPreview?previewGroupAssignmentAssessment:groupAssignmentAssessment;
  const { groups: mcpGroups, technicalAssignment: mcpTechnical, groupAssignmentAssessment: mcpConflicts } =
    useMcpDerivedState(projectState, loadPointGroups, technicalAssignment, groupAssignmentAssessment,
      technicalAssignmentInput, groupAssignmentAssessmentInput);
  const mcpDerivedRef = useRef({
    analysisReady: mcpAnalysisReady,
    groups: mcpGroups,
    technicalAssignment: mcpTechnical,
    groupAssignmentAssessment: mcpConflicts,
    currentOptimization: { run: ilp.currentRun, runState: ilp.runState, valid: ilp.currentRunValid,
      runId:ilp.currentRunId,timeLimitSeconds:ilp.currentRunTimeLimitSeconds,
      targetLoadPointIds:ilp.currentRunTargetLoadPointIds },
  });
  mcpDerivedRef.current = {
    analysisReady: mcpAnalysisReady,
    groups: mcpGroups,
    technicalAssignment: mcpTechnical,
    groupAssignmentAssessment: mcpConflicts,
    currentOptimization: { run: ilp.currentRun, runState: ilp.runState, valid: ilp.currentRunValid,
      runId:ilp.currentRunId,timeLimitSeconds:ilp.currentRunTimeLimitSeconds,
      targetLoadPointIds:ilp.currentRunTargetLoadPointIds },
  };
  const createMcpSession = (isActive: () => boolean): McpSession => {
    let disposed = false;
    let pending: Promise<McpSession> | undefined;
    const dependencies: ProjectMcpSessionDependencies = {
      currentState: () => projectStateRef.current,
      currentMarker: () => mcpProjectMarkerRef.current!.observe(projectStateRef.current),
      currentPath: () => projectPathRef.current,
      canWrite: () => mcpWriteEnabledRef.current && !docsSession.file?.readOnly,
      derivedState: () => mcpDerivedRef.current,
      language: () => i18n.language.startsWith("nl") ? "nl" : "en",
      defaultTimeLimit: () => userSettingsRef.current.preferences.optimizationTimeLimitSeconds,
      optimization: () => mcpOptimizationRef.current,
      sourceImportRequirements: async () => (await import("../../core/importRequirementsClient.ts")).sourceImportRequirements(),
      pilePlanImportRequirements: async () => (await import("../../core/importRequirementsClient.ts")).pilePlanImportRequirements(),
      isDirty: () => isDirtyRef.current,
      personalCostDefault: () => getCostImportDefault(userSettingsRef.current),
      builtInCostDefault: builtInPileCosts,
      installRefresh: (state) => {
        defaultSelectionKeepsDirtyRef.current = true;
        flushSync(() => commitProjectState(state));
        isDirtyRef.current = true;
        setIsDirty(true);
      },
      installNewProject: (state) => {
        defaultSelectionKeepsDirtyRef.current = false;
        flushSync(() => replaceProjectState(state));
        showOpenedProject();
        source.current = null;
        setProjectPath(null);
        setBrowserRecentPath(null);
        updateSavedProjectSignature("");
        isDirtyRef.current = true;
        setIsDirty(true);
      },
      confirmReplacement: confirmProjectReplacement,
      writeDesktop,
      installOpened: (state, path, text) => {
        flushSync(() => installOpenedProject(state, path, null, text));
        projectPathRef.current = isProjectDestination(path) ? path : null;
      },
      didSave: (path) => {
        rememberDesktopProject(path, source.current ? projectFileSchema(source.current.contents).version : null);
        projectPathRef.current = path;
        setProjectPath(path);
        updateSavedProjectSignature(projectStateSignature(projectStateRef.current));
        isDirtyRef.current = false;
        setIsDirty(false);
      },
      navigate: (update) => {
        setActiveSourceKind(null);
        invalidatePileAssignmentRequests();
        flushSync(() => setProjectState(update));
      },
      commit: (update, action) => { flushSync(() => commitProjectState(update, action)); },
    };
    return {
      async dispatch(body) {
        if (disposed) throw new Error("unavailable");
        pending ??= import("../mcp/projectSession.ts").then(({ createProjectMcpSession }) =>
          createProjectMcpSession(dependencies, () => !disposed && isActive()));
        const session = await pending;
        if (disposed) throw new Error("unavailable");
        return session.dispatch(body);
      },
      dispose() {
        disposed = true;
        void pending?.then(session => session.dispose()).catch(() => {});
      },
    };
  };
  const createMcpSessionRef = useRef(createMcpSession);
  createMcpSessionRef.current = createMcpSession;
  useEffect(() => {
    if (!PLATFORM_BUILD) return;
    return installSiteMcp(isActive => createMcpSessionRef.current(isActive));
  }, []);

  const pileCaps = usePileCapProposals(ilp.displayState, update=>commitProjectState(update),
    ()=>showActionNotice(t("rightPanel:pileCap.failed"),"error"));
  const basePilePlanCostSummaries = useMemo(() => summarizePilePlanCosts(
    synchronizeActivePilePlan(
      ilp.displayState.pilePlans,
      ilp.displayState.activePilePlanId,
      ilp.displayState.selectedPileConfigurationsByLoadPoint,
    ),
    ilp.displayState.pileCostByOptionKey,
  ), [
    ilp.displayState.activePilePlanId,
    ilp.displayState.pilePlans,
    ilp.displayState.selectedPileConfigurationsByLoadPoint,
    ilp.displayState.pileCostByOptionKey,
  ]);
  const pilePlanCostSummaries = useMemo(()=>{
    const summaries=new Map(basePilePlanCostSummaries);
    if(!pileCaps.result)for(const plan of ilp.displayState.pilePlans){
      if(plan.pileCapProposals?.length)summaries.set(plan.id,{...(summaries.get(plan.id)??{totalCost:0,missingCount:0}),includesProposals:true,proposalPending:!pileCaps.error,proposalError:pileCaps.error});
    }
    for(const plan of pileCaps.result?.plans??[]){
      if(plan.proposals.length)summaries.set(plan.plan_id,proposalCostSummary(plan));
    }
    return summaries;
  },[basePilePlanCostSummaries,pileCaps.result,pileCaps.error,ilp.previewPlanId,ilp.displayState.pilePlans]);
  const handleDisplayedStateChange = (next: ProjectState) => {
    const actual = ilp.previewPlanId
      ? applyIlpPreviewInteraction(projectState, ilp.displayState, next) : next;
    if (actual) handleProjectStateChange(actual);
  };
  const drivingPlan = projectState.pilePlans.find(plan => plan.id === ilp.displayState.activePilePlanId);
  const drivingPanelVisible = rightTaskPanel === "pile-driving" && workspaceLayout.propertiesVisible;
  const { showDrivingColors } = projectState;
  const updateDrawing = (patch: Partial<Pick<ProjectState, "showGrid" | "showDrivingColors" |
    "showGroupConflicts" | "filledTipLevelRegions" | "foregroundLayer" | "showTipLevelRegions" |
    "showLoadPointGroups" | "viewerUtilizationSettings" | "symbolScalePercent">>) => {
    if (readOnly) return;
    if (isDesktop) {
      const { viewerUtilizationSettings, ...other } = patch;
      runCommand("drawing.update", { ...other, ...viewerUtilizationSettings });
    } else commitProjectState(current => ({ ...current, ...patch }));
  };
  const setDrivingColorVisibility = (showDrivingColors: boolean) => updateDrawing({ showDrivingColors });
  const startSearch = (local: boolean) => {
    if (!isDesktop) return local ? ilp.startLocal() : ilp.start();
    runCommand("optimization.start", {
      plan_id: projectState.activePilePlanId, local_only: local,
      ...(projectState.ilpOptimizationTargetScope === "all" ? {} : { target_load_point_ids: projectState.selectedLoadPointIds }),
      limit_scope: projectState.ilpOptimizationLimitScope,
      include_boundary_transitions: projectState.ilpIncludeBoundaryTransitions,
      time_limit_seconds: userSettingsRef.current.preferences.optimizationTimeLimitSeconds,
      create_new_plan: projectState.ilpOptimizationCreatesPilePlan,
      ...(projectState.ilpOptimizationCreatesPilePlan && ilp.newPlanName.trim() ? { new_plan_name: ilp.newPlanName } : {}),
    });
  };
  const drivingSelectionDisabled = cptEditPending || projectState.loadPointLockDraft !== null;
  const canNumber = !readOnly && !ilp.running && !drivingSelectionDisabled && !projectState.cptSelectionEditDraft
    && !pileAssignmentPending && projectState.loadPoints.length > 0;
  const pileDriving = usePileDrivingPreview(
    exportMarker.project_instance_id,
    drivingPanelVisible || showDrivingColors,
    projectState.pileDriving,
    update => {
      const marker = mcpProjectMarkerRef.current!.observe(projectStateRef.current);
      if (docsSession.file?.readOnly || marker.project_instance_id !== exportMarker.project_instance_id) return false;
      if (isDesktop) {
        const previous = projectStateRef.current.pileDriving ?? { files: [] };
        const { manual_statuses: _manual, ...records } = update(previous);
        runCommand("driving.update", { records });
        return true;
      }
      commitProjectState(current => {
        const previous = current.pileDriving ?? { files: [] };
        const next = update(previous);
        if (next === previous) return current;
        const hasContent = next.files.length > 0 || next.shared_match_by || next.shared_table || next.check_settings
          || next.shared_ignore_csv_leading_zeros !== undefined || next.manual_statuses?.length;
        return { ...current, pileDriving: hasContent ? next : undefined };
      });
      return true;
    },
    ilp.displayState.loadPoints,
    drivingPlan?.revitMarksByLoadPoint,
    drivingPlan?.id === projectState.activePilePlanId
      ? projectState.selectedPileConfigurationsByLoadPoint
      : drivingPlan?.selectedPileConfigurationsByLoadPoint,
    projectState.pileHeadLevelM,
    projectState.selectedCptsByLoadPointId,
  );
  const drivingLocationAssessments = useMemo(() => assessPileDrivingLocations(
    pileDriving.automaticStatuses, projectState.pileDriving?.manual_statuses,
  ), [pileDriving.automaticStatuses, projectState.pileDriving?.manual_statuses]);
  const drivingStatuses = useMemo(() => {
    if (!showDrivingColors) return undefined;
    const statuses = new Map<number, PileDrivingStatus>();
    for (const [id, { manual, automatic }] of drivingLocationAssessments) {
      const status = manual ?? automatic;
      if (status) statuses.set(id, status);
    }
    return statuses;
  }, [showDrivingColors, drivingLocationAssessments]);
  const neighborhoodRecord = drivingPanelVisible && activeSourceKind === null
    && drivingInspection?.planId === ilp.displayState.activePilePlanId
    && pileDriving.files.some(file => (pileDriving.selectedId === null || file.id === pileDriving.selectedId)
      && file.result?.status === "ready" && file.result.preview.records.includes(drivingInspection.record))
    ? drivingInspection.record : null;
  const comparisonIds = useMemo(() => neighborhoodRecord?.neighborhood?.reference_piles.map(pile => pile.load_point_id),
    [neighborhoodRecord]);
  const inspectionLoadPointIds = !drivingSelectionDisabled && neighborhoodRecord?.matching.status === "matched"
    && ilp.displayState.selectedLoadPointIds.length === 1
    && ilp.displayState.selectedLoadPointIds[0] === neighborhoodRecord.matching.load_point_id
    ? comparisonIds : undefined;
  const selectAndFocusLoadPoints = (ids: number[], fit?: readonly number[]) => {
    if (!isDesktop || projectState.cptSelectionEditDraft || !ids.length) return focus(ids, fit);
    runCommand("view.focus", { load_point_ids: ids, ...(fit?.length && { fit }) });
  };
  const focus = (ids: number[], fitLoadPointIds?: readonly number[]) => {
    setActiveSourceKind(null);
    setViewerFocusRequest({
      loadPointIds: [...ids], fitLoadPointIds,
      loadPoints: ilp.displayState.loadPoints, planId: ilp.displayState.activePilePlanId,
    });
    handleViewerSelectionChange({
      ...ilp.displayState,
      ...setLoadPointSelection({ ...ilp.displayState, rightPanelMode: "load-point" }, ids),
    });
  };
  const focusTourLoadPoint = useCallback((id: number, cptIds?: readonly number[]) => {
    setViewerFocusRequest({
      previewLoadPointId: id, previewCptIds: cptIds,
      loadPoints: ilp.displayState.loadPoints, planId: ilp.displayState.activePilePlanId,
    });
  }, [ilp.displayState.loadPoints, ilp.displayState.activePilePlanId]);
  const prepareSampleTour = () => {
    setActiveSourceKind(null);
    setRightTaskPanel(null);
    setLassoSelectionActive(false);
    setDrivingInspection(null);
  };
  const changeDrivingNeighborhood = (record: PileDrivingRecord | null) => {
    if (record && !drivingSelectionDisabled && record.matching.status === "matched") {
      const id = record.matching.load_point_id;
      const peers = record.neighborhood?.reference_piles.map(pile => pile.load_point_id) ?? [];
      selectAndFocusLoadPoints([id], [id, ...peers]);
    }
    setDrivingInspection(record ? { record, planId: ilp.displayState.activePilePlanId } : null);
  };
  const handleViewerSelectionChange = (next: ProjectState) => {
    setDrivingInspection(null);
    if (!projectStateRef.current.cptSelectionEditDraft) { handleDisplayedStateChange(next); return; }
    void saveCptSelection(current => ({
      ...current,
      selectedLoadPointId: next.selectedLoadPointId,
      selectedLoadPointIds: next.selectedLoadPointIds,
      loadPointSelectionContext: next.loadPointSelectionContext,
      selectedCptId: next.selectedCptId,
      rightPanelMode: next.rightPanelMode,
      cptSettingsScope: next.cptSettingsScope,
      legendSelectionFilter: next.legendSelectionFilter,
      viewport: next.viewport,
    }));
  };

  function showOpenedProject(sample = false, tour = false) {
    setHasOpenedProject(true);
    setSampleOpen(sample);
    setTourOpen(tour);
    if (tour) prepareSampleTour();
    setStartPage(null);
    setNewProjectFromEditor(false);
    setBackstageOpen(false);
    setOpenPanelRequested(false);
    setInitialImportSource(null);
  }

  const showNewProject = () => {
    setBackstageOpen(false);
    setOpenPanelRequested(false);
    setInitialImportSource(null);
    setNewProjectFromEditor(true);
    setStartPage("new");
  };

  const showDocsOpenPanel = () => {
    setInitialImportSource(null);
    setOpenPanelRequested(true);
    setBackstageOpen(true);
  };

  const chooseOpenedAdvice = async (advice: string[]): Promise<boolean> => {
    if (isDesktop) return execute("advice.choose", { advice })
      .then(() => true, error => { showActionNotice(describeProjectOpenError(error, t), "error"); return false; });
    const captured = projectStateRef.current;
    const signature = projectStateSignature(captured);
    try {
      const next = await chooseProjectAdvice(captured, advice);
      if (projectStateSignature(projectStateRef.current) !== signature) throw new Error(t("projectEdit.projectChanged"));
      flushSync(() => commitProjectState(next));
      return true;
    } catch (error) {
      showActionNotice(describeProjectOpenError(error, t), "error");
      return false;
    }
  };

  const installOpenedProject = (project: ProjectState, path: string | null, browserKey: string | null = null, text?: string) => {
    const destination = path && isProjectDestination(path) ? path : null;
    source.current = text && (!path || destination) ? { path: destination, contents: text } : null;
    const lifecycle = openedProjectLifecycleState(project, destination);
    setLassoSelectionActive((active) => transitionLassoSelectionMode(active, { type: "dismiss" }));
    replaceProjectState(project);
    setProjectPath(lifecycle.projectPath);
    updateSavedProjectSignature(lifecycle.savedSignature);
    setIsDirty(lifecycle.isDirty);
    setBrowserRecentPath(browserKey);
    showOpenedProject();
    if (path) rememberDesktopProject(path, project.fileSchema?.version ?? null);
    setOpenReport(needsOpenReport(project.fileSchema) ? project.fileSchema! : null);
    if (project.fileSchema?.sharedWithoutPlan) {
      showActionNotice(t("ifcxSharedWithoutPlan"));
    } else if (project.fileSchema?.conflictingVersion) {
      showActionNotice(t("ifcxSchemaConflict", {
        header: project.fileSchema.conflictingVersion, imported: project.fileSchema.version,
      }));
    }
    if (project.legendImportWarnings.length > 0) {
      showStatusMessage(t("legend.importWarnings", { count: project.legendImportWarnings.length }));
    }
  };

  const openSampleProject = async (tour = false) => {
    if (sampleOpen && tour) {
      showOpenedProject(true, true);
      return;
    }
    if (isDesktop) {
      await execute("project.sample");
      await keepSample();
      showOpenedProject(true, tour);
      showStatusMessage(t("recovery.sampleOpened"));
      return;
    }
    if (!await confirmProjectReplacement()) return;
    const sampleState = createInitialProjectState(sample.project, {
      initializeDefaultPiles: true,
      defaultPilePlanName: pilePlanLanguage() === "nl" ? "Basisplan" : "Base plan",
    }, sample.keys);
    installOpenedProject(sampleState, null);
    showOpenedProject(true, tour);
    showStatusMessage(t("recovery.sampleOpened"));
  };

  const openDesktopProjectPath = async (path: string) => {
    try {
      await execute("file.open", { path }).catch(async error => {
        if (!(error instanceof ProjectPackageError)) throw error;
        // Opening the file asked already whether unsaved changes may go.
        await execute("project.openPackage", { path, discard: true });
        rememberDesktopProject(path, projectStateRef.current.fileSchema?.version ?? null);
      });
    }
    catch (error) { if (!(error instanceof NotNow)) showActionNotice(describeProjectOpenError(error, t), "error"); }
  };
  openDesktopProjectPathRef.current = openDesktopProjectPath;
  reportProjectOpenFailureRef.current = error => showActionNotice(describeProjectOpenError(error, t), "error");

  const openBrowserProjectContents = async ({ contents, layers }: ProjectText, name: string, existingKey?: string) => {
    const project = await prepareProjectText(contents, layers);
    let key: string | null = existingKey ?? null;
    try { key = await recentProjects.rememberBrowser(key, name, contents, project.fileSchema?.version ?? undefined,
      key ? { opened: contents, merge: mergeProjectDocumentCore } : undefined); } catch { recentStorageError(); }
    installOpenedProject(project, null, isProjectDestination(name) && !layers ? key : null, contents);
  };
  const openRecentProject = async (path: string) => {
    const file = getRecentProjects().find(item => item.path === path);
    if (file?.storage !== "browser") {
      if (isDesktop) return openDesktopProjectPath(path);
      showActionNotice(t("recentProjects.copyMissing"), "error");
      return;
    }
    if (!await confirmProjectReplacement()) return;
    try {
      const contents = await recentProjects.readBrowser(path);
      if (contents === null) { showActionNotice(t("recentProjects.copyMissing"), "error"); return; }
      await openBrowserProjectContents({ contents }, file.name, path);
    } catch (error) { showActionNotice(describeProjectOpenError(error, t), "error"); }
  };
  const openRecentProjectRef = useRef(openRecentProject);
  openRecentProjectRef.current = openRecentProject;

  const chooseDesktopProject = async () => {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const path = await open({ multiple: false, filters: [projectOpenFilter] });
    if (typeof path === "string") await openDesktopProjectPath(path);
  };

  const openProjectFile = async (file: File) => {
    if (!await confirmProjectReplacement()) return;
    try { await openBrowserProjectContents(await projectText(await file.arrayBuffer()), file.name); }
    catch (error) { showActionNotice(describeProjectOpenError(error, t), "error"); }
  };

  const runStartAction = async (action: () => Promise<unknown>) => {
    if (startActionRef.current) return;
    startActionRef.current = true;
    setStartActionBusy(true);
    try {
      await action();
    } catch (error) {
      if (!(error instanceof NotNow)) showActionNotice(describeProjectOpenError(error, t), "error");
    } finally {
      startActionRef.current = false;
      setStartActionBusy(false);
    }
  };

  const importNewProject = async (
    projectName: string | null, sources: ImportSourceInput[], properties: ProjectImportProperties | null,
  ) => {
    if (docsSession.file?.readOnly) return null;
    if (isDesktop) {
      const summary = await execute("source.create", {
        sources: mappedFiles(sources), project_name: projectName ?? projectState.name,
        pile_head_level_m: properties?.pileHeadLevelM ?? 0,
        currency_code: properties?.currencyCode ?? userSettings.preferences.defaultCurrencyCode,
        plan_name: pilePlanLanguage() === "nl" ? "Basisplan" : "Base plan",
      }) as ImportSummary;
      showOpenedProject();
      return summary;
    }
    if (!await confirmProjectReplacement()) return null;
    const marker = mcpProjectMarkerRef.current!.observe(projectStateRef.current);
    const imported = await importProjectFromFilesCore({
      projectName: projectName ?? projectState.name,
      pileHeadLevelM: properties?.pileHeadLevelM ?? 0,
      currencyCode: properties?.currencyCode ?? userSettings.preferences.defaultCurrencyCode,
      sources,
    });
    const project = imported.project;
    const importedState = createInitialProjectState(project, {
      initializeDefaultPiles: true,
      defaultPilePlanName: pilePlanLanguage() === "nl" ? "Basisplan" : "Base plan",
    }, imported.keys);
    const costs = await prepareMergedPileCostCatalogEdit(importedState,
      getCostImportDefault(userSettingsRef.current), builtInPileCosts);
    const current = mcpProjectMarkerRef.current!.observe(projectStateRef.current);
    if (marker.project_instance_id !== current.project_instance_id || marker.project_revision !== current.project_revision) {
      throw new Error(t("projectEdit.projectChanged"));
    }
    defaultSelectionKeepsDirtyRef.current = false;
    replaceProjectState(costs.update(importedState));
    source.current = null;
    setProjectPath(null);
    setBrowserRecentPath(null);
    updateSavedProjectSignature("");
    isDirtyRef.current = true;
    setIsDirty(true);
    showOpenedProject();
    return getImportSummary(project);
  };

  const openDocsProject = async (id: string, reportError = (message: string) => showActionNotice(message, "error")): Promise<boolean> => {
    const host = getSiteHost();
    if (!host || docsOpening.current || docsSaving.current) return false;
    docsOpening.current = true;
    try {
      if (!await confirmProjectReplacement()) return false;
      const before = mcpProjectMarkerRef.current!.observe(projectStateRef.current);
      const { file, contents } = await docsSession.read(host, id);
      const project = await prepareProjectText(contents, file.layers);
      const current = mcpProjectMarkerRef.current!.observe(projectStateRef.current);
      if (host !== getSiteHost() || before.project_instance_id !== current.project_instance_id
        || before.project_revision !== current.project_revision) {
        reportError(t("projectEdit.projectChanged"));
        return false;
      }
      installOpenedProject(project, null);
      bindDocsFile(file, contents);
      isDirtyRef.current = false;
      return true;
    } catch (error) {
      reportError(t("supercloud.openFailed", { error: describeProjectOpenError(error, t) }));
      return false;
    } finally {
      docsOpening.current = false;
    }
  };
  openDocsRef.current = openDocsProject;

  useEffect(() => {
    if (!siteHost || !initialDocsFileId || !userSettingsReady) return;
    if (initialDocsOpen.current?.host === siteHost && initialDocsOpen.current.id === initialDocsFileId) return;
    initialDocsOpen.current = { host: siteHost, id: initialDocsFileId };
    void openDocsRef.current?.(initialDocsFileId);
  }, [initialDocsFileId, siteHost, userSettingsReady]);

  const chooseProject = () => {
    if (!userSettingsReady || startupProjectPending || matchingSurface.active || unsavedChangesOpen || startActionRef.current) return;
    if (PLATFORM_BUILD) {
      showDocsOpenPanel();
      return;
    }
    setBackstageOpen(false);
    setInitialImportSource(null);
    if (isDesktop) void runStartAction(chooseDesktopProject);
    else projectFileInput.current?.click();
  };
  openProjectActionRef.current = chooseProject;

  const desktopScreen = useRef<Parameters<typeof connectScreen>[0]>(null);
  desktopScreen.current = {
    focus,
    currentState: () => projectStateRef.current,
    derivedState: () => mcpDerivedRef.current,
    optimization: () => mcpOptimizationRef.current,
    defaultTimeLimit: () => userSettingsRef.current.preferences.optimizationTimeLimitSeconds,
    mayDrop: confirmProjectReplacement,
    say: (message, wrong, about) => showActionNotice(
      about ? t(`projectEdit.${about}`, { message, defaultValue: message }) : message,
      wrong ? "error" : "neutral",
    ),
    publish: (state, file, replaced) => {
      flushSync(() => {
        if (replaced) {
          installOpenedProject(state, file.path);
        } else if (state !== projectStateRef.current) {
          // A script can make the first edit while the start page is visible.
          if (!hasOpenedProject) showOpenedProject();
          dispatchProject({ type: "runtime", update: state });
        }
        if (file.path && file.path !== projectPathRef.current) rememberDesktopProject(file.path, state.fileSchema?.version ?? null);
        setProjectPath(file.path && isProjectDestination(file.path) ? file.path : null);
        isDirtyRef.current = file.unsaved;
        setIsDirty(file.unsaved);
      });
    },
  };
  useEffect(() => {
    if (!isDesktop || !userSettingsReady) return;
    setImportCosts({ builtIn: builtInPileCosts, personal: () => getCostImportDefault(userSettingsRef.current) });
    const connection = connectScreen({
      focus: (...args) => desktopScreen.current!.focus(...args),
      currentState: () => desktopScreen.current!.currentState(),
      derivedState: () => desktopScreen.current!.derivedState(),
      optimization: () => desktopScreen.current!.optimization(),
      defaultTimeLimit: () => desktopScreen.current!.defaultTimeLimit(),
      mayDrop: () => desktopScreen.current!.mayDrop(),
      say: (...args) => desktopScreen.current!.say(...args),
      publish: (...args) => desktopScreen.current!.publish(...args),
    });
    connection.catch(reportProjectOpenFailureRef.current).finally(() => setConnected(true));
    return () => {
      setImportCosts(undefined);
      void connection.then(stop => stop()).catch(() => {});
    };
  }, [isDesktop, userSettingsReady]);

  useEffect(() => {
    if (!userSettingsReady || !connected) return;
    let disposed = false;
    let stopListening: (() => void) | null = null;
    let pendingDrain = Promise.resolve(false);
    let explicitProjectRequested = false;

    const reportOpenFailure = (error: unknown) => {
      if (!disposed) reportProjectOpenFailureRef.current(error);
    };
    const drainPendingProjectPaths = () => {
      pendingDrain = pendingDrain.catch(() => explicitProjectRequested).then(async () => {
        if (disposed) return explicitProjectRequested;
        const paths = await invokeDesktop<string[]>("take_pending_project_paths", {});
        explicitProjectRequested ||= paths.length > 0;
        for (const path of paths) {
          if (disposed) break;
          await openDesktopProjectPathRef.current?.(path);
        }
        return explicitProjectRequested;
      });
      return pendingDrain;
    };
    const openLastProject = async () => {
      if ((isDesktop && (getState().path || getState().unsaved)) || !startAtHome || PLATFORM_BUILD || !userSettingsRef.current.preferences.openLastProjectOnStartup) return;
      await loadRecentProjects();
      if (isDesktop && !disposed && await drainPendingProjectPaths()) return;
      if (disposed) return;
      const project = getStartupRecentProject(getRecentProjects(), { enabled: true, isDesktop });
      if (!project) return;
      if (!isDesktop) {
        await openRecentProjectRef.current(project.path);
        return;
      }
      // A file delivered by the OS while the recent project is opening must win.
      pendingDrain = pendingDrain.then(async () => {
        if (!disposed && !explicitProjectRequested) await openRecentProjectRef.current(project.path);
        return explicitProjectRequested;
      });
      await pendingDrain;
    };
    const start = async () => {
      if (isDesktop) {
        const unlisten = await listenDesktop("project-open-requested", () => {
          void drainPendingProjectPaths().catch(reportOpenFailure);
        });
        if (disposed) {
          unlisten();
          return;
        }
        stopListening = unlisten;
        if (!await drainPendingProjectPaths() && !disposed) await openLastProject();
      } else {
        await openLastProject();
      }
    };
    void start().catch(reportOpenFailure)
      .finally(() => { if (!disposed) setStartupProjectPending(false); });

    return () => {
      disposed = true;
      stopListening?.();
    };
  }, [connected, getRecentProjects, isDesktop, loadRecentProjects, startAtHome, userSettingsReady]);

  if (!userSettingsReady) {
    return <div className="app-startup-surface" role="status" />;
  }
  if (startupProjectPending) {
    return <div className="app-startup-surface" role="status" />;
  }

  return (
    <LoadDirectionProvider><LocationMatchingSurfaceContext.Provider value={matchingSurface.value} key={documentId}>
      <ApplicationTooltip/>
      <div className="app-shell"
        ref={appShellRef}
        data-testid="openaec-shell"
        onPointerUpCapture={releasePointerActivatedControlFocus}
      >
        <TitleBar
          projectAction={() => void projectActionRef.current?.()}
          projectActionKind={isDesktop || PLATFORM_BUILD ? "save" : "download"}
          projectActionDisabled={PLATFORM_BUILD && (!siteHost || readOnly)}
          hideProjectActions={!hasOpenedProject}
          onNewProject={!startPage && !matchingSurface.active && !readOnly ? showNewProject : undefined}
          onOpenProject={!startPage && !matchingSurface.active ? chooseProject : undefined}
          hideFeedback={PLATFORM_BUILD}
          canUndo={matchingSurface.active ? matchingSurface.history?.canUndo??false : canUndo}
          canRedo={matchingSurface.active ? matchingSurface.history?.canRedo??false : canRedo}
          undoLabel={matchingSurface.active ? t("matchingEditor.undo") : undoLabel}
          redoLabel={matchingSurface.active ? t("matchingEditor.redo") : redoLabel}
          onUndo={() => matchingSurface.active ? matchingSurface.history?.undo() : historyStep("undo")}
          onRedo={() => matchingSurface.active ? matchingSurface.history?.redo() : historyStep("redo")}
          onSettingsClick={() => setSettingsOpen(true)}
          onFeedbackClick={() => setFeedbackOpen(true)}
          interfaceScaleControl={isDesktop ? (
            <InterfaceScaleNotice
              notice={interfaceScaleNotice}
              onExpire={expireInterfaceScaleNotice}
              onDecrease={() => applyInterfaceScale(stepInterfaceScale(
                userSettingsRef.current.preferences.interfaceScalePercent,
                -1,
              ))}
              onIncrease={() => applyInterfaceScale(stepInterfaceScale(
                userSettingsRef.current.preferences.interfaceScalePercent,
                1,
              ))}
              onReset={() => applyInterfaceScale(DEFAULT_INTERFACE_SCALE)}
            />
          ) : undefined}
        />
        {!isDesktop && !PLATFORM_BUILD && <input ref={projectFileInput} hidden type="file"
          aria-label={t("startScreen.openProject")} accept=".ifcx,.ifcpp,.ifcgeo,application/json"
          onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void runStartAction(() => openProjectFile(file));
          }} />}
        {startPage && <ProjectStartScreen
          page={startPage}
          fromEditor={newProjectFromEditor}
          currentProjectName={hasOpenedProject ? projectState.name : undefined}
          busy={startActionBusy}
          recentFiles={recentProjects.recentFiles}
          notice={actionNotice.message
            ? <Banner tone={actionNotice.tone === "error" ? "error" : "info"} word="">{actionNotice.message}</Banner>
            : initialStatusKey && !hasOpenedProject && <Banner tone="warning" word="">{t(initialStatusKey)}</Banner>}
          onShowPage={setStartPage}
          onResume={() => { setStartPage(null); setNewProjectFromEditor(false); }}
          onSample={() => void runStartAction(() => openSampleProject())}
          onTour={() => void runStartAction(() => openSampleProject(true))}
          onOpenProject={chooseProject}
          onOpenRecent={path => void runStartAction(() => openRecentProject(path))}
          onRemoveRecent={removeRecentProject}
        >
          {startPage === "new" && <ProjectImportPanel guided
            defaultCurrencyCode={userSettings.preferences.defaultCurrencyCode}
            onImportProject={(_mode, name, sources, properties) => importNewProject(name, sources, properties)}
          />}
        </ProjectStartScreen>}
        <div className="location-matching-host" ref={matchingSurface.setElement} hidden={!matchingSurface.active}/>
        {!matchingSurface.active && !startPage && <>
        <Ribbon
          onFileTabClick={() => setBackstageOpen(true)}
          onOpenProjectInformation={() => { if (!readOnly) setProjectInformationOpen(true); }}
          onOpenPileNumbering={canNumber ? () => setNumbering(captureNumberingScope(projectState)) : undefined}
          onOpenTaskPanel={(panel) => {
            updateWorkspaceLayout({ propertiesVisible: true });
            if (panel === "pile-cap-changes" || panel === "pile-driving") setActiveSourceKind(null);
            setRightTaskPanel(panel);
          }}
          isLassoSelectionActive={lassoSelectionActive}
          lassoSelectionDisabled={!lassoSelectionAvailable}
          onToggleLassoSelection={() => setLassoSelectionActive((active) => (
            transitionLassoSelectionMode(active, { type: "toggle" })
          ))}
          isLockEditing={projectState.loadPointLockDraft !== null}
          onStartLockEditing={() => { if (!readOnly) startLockEditing(); }}
          onApplyLockEditing={applyLockEditing}
          onCancelLockEditing={cancelLockEditing}
          onUnlockAll={unlockAllInDraft}
          symbolScalePercent={projectState.symbolScalePercent}
          viewerUtilizationMinimum={projectState.viewerUtilizationSettings.minimum}
          viewerUtilizationMaximum={projectState.viewerUtilizationSettings.maximum}
          foregroundLayer={projectState.foregroundLayer}
          showGrid={projectState.showGrid}
          showTipLevelRegions={projectState.showTipLevelRegions}
          filledTipLevelRegions={projectState.filledTipLevelRegions}
          onFilledTipLevelRegionsChange={readOnly ? undefined : filledTipLevelRegions =>
            updateDrawing({ filledTipLevelRegions })}
          showLoadPointGroups={projectState.showLoadPointGroups}
          showGroupConflicts={showGroupConflicts}
          showDrivingColors={showDrivingColors}
          explorerVisible={workspaceLayout.explorerVisible}
          propertiesVisible={propertiesVisible}
          onSymbolScaleChangeStart={symbolScaleHistory.begin}
          onSymbolScaleChange={isDesktop ? symbolScalePercent => updateDrawing({ symbolScalePercent }) : symbolScaleHistory.change}
          onSymbolScaleChangeEnd={symbolScaleHistory.end}
          onViewerUtilizationRangeChange={(minimum, maximum) => updateDrawing({
            viewerUtilizationSettings: { minimum, maximum },
          })}
          onForegroundLayerChange={(foregroundLayer) => updateDrawing({ foregroundLayer })}
          onGridVisibilityChange={(showGrid) => updateDrawing({ showGrid })}
          onTipLevelRegionVisibilityChange={(showTipLevelRegions) => updateDrawing({ showTipLevelRegions })}
          onLoadPointGroupVisibilityChange={(showLoadPointGroups) => updateDrawing({ showLoadPointGroups })}
          onGroupConflictVisibilityChange={readOnly ? undefined : showGroupConflicts =>
            updateDrawing({ showGroupConflicts })}
          onExplorerVisibilityChange={(explorerVisible) => updateWorkspaceLayout({ explorerVisible })}
          onDrivingColorVisibilityChange={readOnly ? undefined : setDrivingColorVisibility}
          onPropertiesVisibilityChange={(propertiesVisible) => updateWorkspaceLayout({ propertiesVisible })}
        />
        {sampleOpen && !tourOpen && <div className="sample-project-indicator" ref={sampleIndicatorRef}>
            <span>{t("sampleTour.example")}</span>
            <Button compact kind="quiet" onClick={() => { prepareSampleTour(); setTourOpen(true); }}>{t("startScreen.tour")}</Button>
          </div>}
        <div
          className="app-content"
          ref={appContentRef}
          style={{
            "--explorer-width": `${workspaceLayout.explorerVisible ? workspaceLayout.explorerWidth : 0}px`,
            "--explorer-splitter-width": workspaceLayout.explorerVisible ? "5px" : "0px",
            "--right-panel-width": rightTaskPanel === "pile-driving" && propertiesVisible
              ? `min(${workspaceLayout.propertiesWidth}px, 48%)`
              : `${propertiesVisible ? workspaceLayout.propertiesWidth : 0}px`,
            "--right-panel-splitter-width": propertiesVisible ? "5px" : "0px",
          } as CSSProperties}
        >
          {workspaceLayout.explorerVisible && <PilePlanExplorer
            activePilePlanId={ilp.displayState.activePilePlanId}
            activeSourceKind={activeSourceKind}
            costSummaries={pilePlanCostSummaries}
            currencyCode={projectState.currencyCode}
            optimizingPlanId={ilp.previewPlanId}
            managementDisabled={ilp.running}
            createDisabled={ilp.running ||
              projectState.pileOptionsByLoadPointId.size !== projectState.loadPoints.length
              || projectState.analysisError !== null
            }
            creating={creatingPilePlan}
            isDirty={isDirty}
            inputSources={projectState.inputSources}
            inputSourcesExpanded={workspaceLayout.inputSourcesExpanded}
            pilePlans={ilp.displayState.pilePlans}
            pilePlansExpanded={workspaceLayout.pilePlansExpanded}
            projectName={projectState.name}
            onActivate={id => { if (ilp.viewPlan(id)) setActiveSourceKind(null); else activatePilePlan(id); }}
            onCreate={() => isDesktop ? runCommand("plan.create") : void createFreshPilePlan()}
            onDelete={deleteProjectPilePlan}
            onDuplicate={duplicateProjectPilePlan}
            onExpansionChange={(group, expanded) => updateWorkspaceLayout(
              group === "inputSources"
                ? { inputSourcesExpanded: expanded }
                : { pilePlansExpanded: expanded },
            )}
            onRename={renameProjectPilePlan}
            onSourceActivate={setActiveSourceKind}
          />}
          {workspaceLayout.explorerVisible && <div
            aria-label={t("explorer")}
            className="explorer-splitter"
            role="separator"
            onPointerDown={beginExplorerResize}
          />}
          <main className="workspace" aria-label="Pile plan workspace">
            {activeSourceKind === null ? (
              <PilePlanWorkspace
                showGroupConflicts={showGroupConflicts}
                focusRequest={viewerFocusRequest && "fitLoadPointIds" in viewerFocusRequest
                  && viewerFocusRequest.fitLoadPointIds && !neighborhoodRecord ? null : viewerFocusRequest}
                inspectionLoadPointIds={inspectionLoadPointIds}
                inspectLoadPointsIndividually={drivingPanelVisible}
                drivingStatuses={drivingStatuses}
                onFocusHandled={request => setViewerFocusRequest(current => current === request ? null : current)}
                pileCapPreviews={pileCaps.result?.plans.find(p=>p.plan_id===ilp.displayState.activePilePlanId)?.previews??[]}
                state={ilp.displayState}
                readOnly={ilp.running}
                loadPointGroups={loadPointGroups.groups}
                loadPointGroupTopology={loadPointGroups.topology}
                groupAssignmentAssessment={displayedGroupAssignmentAssessment}
                technicalAssignment={technicalAssignment}
                lassoSelectionActive={lassoSelectionActive}
                onStateChange={handleDisplayedStateChange}
                onLegendApply={applyLegendEditor}
                legendUserDefaults={{
                  profiles: userSettings.defaults.legendProfiles,
                  onEdit: (edit) => editUserDefaults(patchLegendProfiles(userSettingsRef.current, edit)),
                }}
                onSelectionChange={handleViewerSelectionChange}
              />
            ) : (
              <SourceDataViewer
                onClose={() => setActiveSourceKind(null)}
                source={projectState.inputSources.find(({ kind }) => kind === activeSourceKind)!}
                loadPoints={projectState.loadPoints}
                cpts={projectState.cpts}
                bearingCapacities={projectState.bearingCapacities}
                selectedLoadPointId={projectState.selectedLoadPointId}
                selectedLoadPointIds={projectState.selectedLoadPointIds}
                selectedCptId={projectState.selectedCptId}
                lockedLoadPointIds={activeLockedLoadPointIdSet}
                selectionDisabled={projectState.loadPointLockDraft !== null || cptEditPending}
                onSelectLoadPoints={handleSourceLoadPointSelection}
                onSelectCpt={handleSourceCptSelection}
                onClearSelection={clearSourceSelection}
                onReplaceSource={(file) => {
                  setInitialImportSource({ role: importRoleForSource(activeSourceKind), file });
                  setBackstageOpen(true);
                }}
              />
            )}
            <ActionNotice
              message={actionNotice.message}
              noticeId={actionNotice.id}
              tone={actionNotice.tone}
            />
          </main>
          {propertiesVisible && <div
            aria-label={t("properties")}
            className="right-panel-splitter"
            role="separator"
            onPointerDown={beginRightPanelResize}
          />}
          {propertiesVisible && <RightPanel
            pileDriving={rightTaskPanel === "pile-driving" ? <PileDrivingPanel
              planName={drivingPlan?.name}
              pileNumbers={drivingPlan?.revitMarksByLoadPoint}
              driving={isDesktop ? { ...pileDriving,
                setLocationStatusReason: (load_point_ids, reason) => {
                  if (readOnly || drivingSelectionDisabled) return false;
                  runCommand("driving.status", { load_point_ids, reason });
                  return true;
                },
              } : pileDriving}
              readOnly={readOnly}
              selectedLoadPointIds={ilp.displayState.selectedLoadPointIds}
              selectionDisabled={drivingSelectionDisabled}
              neighborhoodRecord={neighborhoodRecord}
              showStatusColors={showDrivingColors}
              onShowStatusColorsChange={setDrivingColorVisibility}
              locationStatuses={drivingLocationAssessments}
              onStatusChange={isDesktop ? (load_point_ids, status) =>
                runCommand("driving.status", { load_point_ids, status }) : pileDriving.setLocationStatuses}
              onNeighborhoodChange={changeDrivingNeighborhood}
              onSelect={selectAndFocusLoadPoints}
              onClose={() => { setDrivingInspection(null); setRightTaskPanel(null); }}
            /> : undefined}
            pileCapResult={pileCaps.result} pileCapPending={pileCaps.pending||ilp.running} pileCapError={pileCaps.error}
            onEditPileCap={(proposal, remove) => {
              if (ilp.running || projectState.cptSelectionEditDraft || projectState.loadPointLockDraft) return;
              if (isDesktop) runCommand("cap.edit", { proposal, remove: !!remove });
              else void pileCaps.edit(proposal, remove);
            }}
            onResetAllPileCaps={() => {
              if (ilp.running || projectState.cptSelectionEditDraft || projectState.loadPointLockDraft) return;
              if (isDesktop) runCommand("cap.reset");
              else void pileCaps.resetAll();
            }}
            columnLayouts={userSettings.preferences.pileOptionColumns}
            onColumnLayoutChange={(mode, layout) => {
              const next = patchUserSettings(userSettingsRef.current, {
                pileOptionColumns: { ...userSettingsRef.current.preferences.pileOptionColumns, [mode]: layout },
              });
              userSettingsRef.current = next;
              commitUserSettings(next);
            }}
            splitRatio={workspaceLayout.propertiesSplitRatio}
            selectionRows={workspaceLayout.selectionOverviewRows}
            selectionCollapsed={!tourActive && workspaceLayout.selectionOverviewCollapsed}
            onSelectionLayoutChange={patch => updateWorkspaceLayout({
              ...(patch.rows === undefined ? {} : { selectionOverviewRows: patch.rows }),
              ...(patch.collapsed === undefined ? {} : { selectionOverviewCollapsed: patch.collapsed }),
            })}
            onSplitRatioChange={propertiesSplitRatio => updateWorkspaceLayout({ propertiesSplitRatio })}
            ilpResult={<IlpOptimizationSettingsPanel
              groups={loadPointGroups.groups}
              newPlanName={ilp.newPlanName} onNewPlanNameChange={ilp.setNewPlanName}
              sections={userSettings.preferences.ilpSections}
              onToggleSection={section => commitUserSettings(patchUserSettings(userSettingsRef.current, {
                ilpSections: { ...userSettingsRef.current.preferences.ilpSections, [section]: !userSettingsRef.current.preferences.ilpSections[section] },
              }))}
              state={projectState} onChange={handleProjectStateChange}
              onRun={() => startSearch(false)} onRunLocal={() => startSearch(true)}
              onStop={() => isDesktop ? runCommand("optimization.stop", { run_id: ilp.getCurrentRunId() }) : ilp.stop()}
              onCancel={() => isDesktop ? runCommand("optimization.cancel", { run_id: ilp.getCurrentRunId() }) : ilp.cancel()}
              timeLimitSeconds={userSettings.preferences.optimizationTimeLimitSeconds}
              onTimeLimitChange={seconds=>commitUserSettings(patchUserSettings(userSettingsRef.current,{optimizationTimeLimitSeconds:seconds}))}
              hasBestSolution={!!ilp.progress?.best_solution} onClose={() => setRightTaskPanel(null)}
              running={ilp.running} stopping={ilp.stopping} cancelling={ilp.cancelling} disabled={ilp.disabled}
              runningPlanName={ilp.runningPlanName} onViewRunningPlan={() => {
                if (!ilp.runningPlanId) return;
                if (ilp.viewPlan(ilp.runningPlanId)) setActiveSourceKind(null);
                else activatePilePlan(ilp.runningPlanId);
              }}>
              {(ilp.running || ilp.notificationRun) && <IlpOptimizationResultPanel run={ilp.running?ilp:ilp.notificationRun!} currency={projectState.currencyCode}
                detailsOpen={false} onToggleDetails={() => {}} actionsEnabled={ilp.actionsAvailable}
                skipUnsolvableEnabled={projectState.ilpOptimizationSettings.skip_unsolvable_units}
                onEnableSkipUnsolvable={ilp.enableSkipUnsolvable} onApplyProposal={ilp.applyProposal} />}
              {(!ilp.running || !ilp.viewingRunPlan) && (!ilp.notificationRun || ilp.resultRun.outcome) &&
              <IlpOptimizationResultPanel
              detailsOpen={userSettings.preferences.ilpSections.result}
              onToggleDetails={() => commitUserSettings(patchUserSettings(userSettingsRef.current, {
                ilpSections: { ...userSettingsRef.current.preferences.ilpSections, result: !userSettingsRef.current.preferences.ilpSections.result },
              }))}
              run={ilp.resultRun} currency={ilp.resultCurrency} stale={ilp.resultStale} settings={ilp.resultSettings}
              planName={ilp.displayState.pilePlans.find(p=>p.id===ilp.displayState.activePilePlanId)?.name}
              actionsEnabled={ilp.actionsAvailable}
              skipUnsolvableEnabled={projectState.ilpOptimizationSettings.skip_unsolvable_units}
              onEnableSkipUnsolvable={ilp.enableSkipUnsolvable} onApplyProposal={ilp.applyProposal}
              />}</IlpOptimizationSettingsPanel>}
            state={ilp.displayState}
            cptEditPending={cptEditPending}
            onSaveCptSelection={saveCptSelection}
            onApplyCptMethod={applyCptSelectionMethod}
            loadPointGroups={loadPointGroups.groups}
            groupAssignmentAssessment={displayedGroupAssignmentAssessment}
            groupEditPending={groupEditPending || loadPointGroups.pending}
            onPreviewLoadPointGroupEdit={previewGroupEdit}
            onApplyLoadPointGroupEdit={async (action, ids = projectState.selectedLoadPointIds) => {
              if (!isDesktop || ids.length > 1000) return applyGroupEdit(action, ids);
              if (action === "group") runCommand("group.join", { load_point_ids: ids });
              else if (action === "ungroup") runCommand("group.separate", { load_point_id: ids[0] });
              else runCommand("group.reset");
            }}
            technicalAssignment={technicalAssignment}
            onStateChange={handleDisplayedStateChange}
            onSelectLoadPoints={selectAndFocusLoadPoints}
            pileAssignmentPending={readOnly || ilp.running || pileAssignmentPending
              || !hasCompletedLoadPointGroups
              || (projectState.loadPoints.length > 0 && loadPointGroups.groups.length === 0)}
            onApplyPileConfiguration={async (ids, configuration) => {
              if (!isDesktop || ids.length > 500) return applyGroupedPileConfiguration(ids, configuration);
              if (!ids.length) return;
              const plan_id = projectState.activePilePlanId;
              if (ids.length > 1) runCommand("pile.assignBatch", { plan_id, changes: ids.map(load_point_id => ({ load_point_id, configuration })) });
              else if (configuration) runCommand("pile.assign", { plan_id, load_point_id: ids[0], ...configuration });
              else runCommand("pile.clear", { plan_id, load_point_id: ids[0] });
            }}
            taskPanel={rightTaskPanel}
            onCloseTaskPanel={() => setRightTaskPanel(null)}
            onEditCosts={applyCostCatalogEdit}
            costUserDefaults={{
              profiles: userSettings.defaults.costProfiles,
              importDefaultName: userSettings.defaults.costImportDefaultName,
              onEdit: (edit) => editUserDefaults(patchCostProfiles(userSettingsRef.current, edit)),
              onLoad: loadCostCatalogDefault,
              onImportDefaultChange: (name) => commitUserSettings(patchCostImportDefault(userSettingsRef.current, name)),
            }}
            onLoadBuiltInCosts={() => {
              void loadCostCatalogDefault(builtInPileCosts);
            }}
          />}
        </div>
        {tourActive && <SampleProjectTour workspace={appShellRef.current} paused={backstageOpen || settingsOpen || projectInformationOpen || !!openReport || !!numbering}
          selectedLoadPointIds={ilp.displayState.selectedLoadPointIds}
          cptsByLoadPointId={ilp.displayState.selectedCptsByLoadPointId} onFocusLoadPoint={focusTourLoadPoint}
          onClose={() => { restoreTourFocus.current = true; setTourOpen(false); }} />}
        <StatusBar
          zoomPercent={projectState.viewport.scale * 100}
          message={statusMessage || (docsFile ? t(readOnly ? "supercloud.readOnly" : "supercloud.currentFile", { name: docsFile.name }) : "")}
        />
        </>}
      </div>
      <Backstage
        suspended={matchingSurface.active}
        open={backstageOpen}
        onClose={() => {
          setBackstageOpen(false);
          setOpenPanelRequested(false);
          setInitialImportSource(null);
        }}
        initialImportSource={initialImportSource}
        onShowStartScreen={!PLATFORM_BUILD ? () => setStartPage("home") : undefined}
        onNewProject={showNewProject}
        onOpenProject={chooseProject}
        onOpenSettings={() => setSettingsOpen(true)}
        commands={projectFileCommands}
        readOnly={readOnly}
        initialPanel={openPanelRequested ? "open" : undefined}
        docsOpenPanel={PLATFORM_BUILD ? <DocsOpenPanel host={siteHost} onOpen={async (id, reportError) => {
          if (await openDocsProject(id, reportError)) {
            setBackstageOpen(false);
            setOpenPanelRequested(false);
          }
        }} /> : undefined}
        loadPoints={projectState.loadPoints}
        cpts={projectState.cpts}
        availablePileConfigurations={availablePileConfigurations}
          activePilePlanName={activePilePlanName}
          activePilePlanId={projectState.activePilePlanId}
          getCadPileTypes={getCadPileTypes}
          defaultCurrencyCode={userSettings.preferences.defaultCurrencyCode}
        onImportPilePlan={importPilePlan}
        importPreviewContextKey={JSON.stringify(mcpProjectMarkerRef.current!.observe(projectState))}
        storedCptTransform={storedCptCoordinateTransform(projectState.importLog)}
        onPreviewProjectImport={async (mode, sources) => {
          if (isDesktop) return await execute("source.preview", {
            sources: mappedFiles(sources), refresh: mode === "refresh",
          }) as Awaited<ReturnType<typeof previewProjectImportCore>>;
          const marker = mcpProjectMarkerRef.current!.observe(projectStateRef.current);
          const currentProject = mode === "refresh" ? requireValidProjectDocument(await readProjectDocumentCore(await writeProjectDocumentCore(projectDraftFromState(projectStateRef.current)))).project : null;
          const result = await previewProjectImportCore({ sources, currentProject });
          const current = mcpProjectMarkerRef.current!.observe(projectStateRef.current);
          if (marker.project_instance_id !== current.project_instance_id || marker.project_revision !== current.project_revision) throw new Error(t("projectEdit.projectChanged"));
          return result;
        }}
        onPrepareLoadPointRefresh={async (sources, toleranceMm, decisions) => {
          if (isDesktop) return await execute("source.match", {
            sources: mappedFiles(sources), tolerance_mm: toleranceMm, decisions,
          }) as Awaited<ReturnType<typeof prepareLoadPointRefreshCore>>;
          const marker = mcpProjectMarkerRef.current!.observe(projectStateRef.current);
          const currentProject = requireValidProjectDocument(await readProjectDocumentCore(await writeProjectDocumentCore(projectDraftFromState(projectStateRef.current)))).project;
          const result = await prepareLoadPointRefreshCore({currentProject, sources, toleranceMm, decisions});
          const current = mcpProjectMarkerRef.current!.observe(projectStateRef.current);
          if (marker.project_instance_id !== current.project_instance_id || marker.project_revision !== current.project_revision) throw new Error(t("projectEdit.projectChanged"));
          return result;
        }}
        onRefreshSources={async (sources: ImportSourceInput[], selection?: LoadPointRefreshSelection) => {
          if (docsSession.file?.readOnly) return null;
          if (isDesktop) {
            if (selection && selection.contextKey !== JSON.stringify(mcpProjectMarkerRef.current!.observe(projectStateRef.current))) {
              throw new Error(t("projectEdit.projectChanged"));
            }
            return await execute("source.apply", { ...reviewedProject(getMarker()), sources: mappedFiles(sources), decisions: selection?.decisions }) as ImportSummary;
          }
          return applyProjectRefresh({
            context: () => JSON.stringify(mcpProjectMarkerRef.current!.observe(projectStateRef.current)),
            snapshot: async () => requireValidProjectDocument(await readProjectDocumentCore(
              await writeProjectDocumentCore(projectDraftFromState(projectStateRef.current)),
            )).project,
            refresh: refreshProjectFromFilesCore,
            install: refreshed => {
              defaultSelectionKeepsDirtyRef.current = true;
              commitProjectState(createInitialProjectState(refreshed.project, {
                initializeDefaultPiles: false,
              }, refreshed.keys));
              setIsDirty(true);
            },
            changed: () => new Error(t("projectEdit.projectChanged")),
          }, sources, selection);
        }}
        onDownloadProject={async () => { await guardSave(downloadProject); }}
        onExportCadDrawing={projectState.loadPoints.length > 0 ? exportCadDrawing : undefined}
        onOpenCadDrawing={import.meta.env.DEV && !isDesktop && projectState.loadPoints.length > 0
          ? (options, planId) => openCadStudioTab(() => generateCadFile("dwg", options, planId), {
            popupBlocked: t("backstage:exportPanel.cad.popupBlocked"),
            openFailed: t("backstage:exportPanel.cad.openFailed"),
          }) : undefined}
        onExportPilePlanXlsx={(pileSizeFormat,options) => exportPilePlan("xlsx", pileSizeFormat,options)}
        onExportPilePlanCsv={(pileSizeFormat,options) => exportPilePlan("csv", pileSizeFormat,options)}
        exportPlans={projectState.pilePlans.map(({id,name})=>({id,name}))}
        exportPlanId={exportPlanId}
        onExportPlanChange={id=>setExportPlanChoice({instance:exportMarker.project_instance_id,id})}
        exportPlan={exportPlanForPanel}
        exportContextKey={exportContextKey}
        exportOptions={userSettings.preferences.pilePlanExportOptions}
        onExportRevision={exportRevision}
        onExportOptionsChange={pilePlanExportOptions => {
          const next = patchUserSettings(userSettingsRef.current, { pilePlanExportOptions });
          userSettingsRef.current = next;
          commitUserSettings(next);
        }}
        pileSizeFormat={userSettings.preferences.pileSizeExportFormat}
        onPileSizeFormatChange={pileSizeExportFormat => {
          const next = patchUserSettings(userSettingsRef.current, { pileSizeExportFormat });
          userSettingsRef.current = next;
          commitUserSettings(next);
        }}
        onSaveProject={async () => { await projectActionRef.current?.(); }}
        onSaveProjectAs={async () => { await saveProjectAs(); }}
      />
      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        theme={hostPreferences.theme ?? userSettings.preferences.theme}
        workspaceAppearance={userSettings.preferences.workspaceAppearance}
        language={hostPreferences.language ?? userSettings.preferences.language}
        defaultCurrencyCode={userSettings.preferences.defaultCurrencyCode}
        openLastProjectOnStartup={PLATFORM_BUILD ? undefined : userSettings.preferences.openLastProjectOnStartup}
        onPreferencesChange={(preferences) => commitUserSettings(patchUserSettings(userSettings, preferences))}
        isDesktop={isDesktop}
        interfaceScalePercent={interfaceScalePercent}
        onInterfaceScalePreview={(scale) => { void applyDesktopInterfaceScale(scale); }}
        siteAssistant={PLATFORM_BUILD && !!siteHost}
        siteAssistantReadOnly={readOnly}
        mcpWriteEnabled={mcpWriteEnabled && !readOnly}
        onMcpWriteToggle={(enabled) => {
          mcpWriteEnabledRef.current = enabled;
          setMcpWriteEnabled(enabled);
        }}
      />
        {numbering && <PileNumberingDialog scope={numbering}
          current={canNumber && numberingScopeIsCurrent(projectState, numbering)}
          onClose={() => setNumbering(null)}
          onApply={(changes, request) => {
            if (!canNumber || !numberingScopeIsCurrent(projectStateRef.current, numbering)) return;
            if (isDesktop) {
              const { mode, start, prefix, suffix, selection, rule } = request;
              runCommand("pile.number", { mode, start, prefix, suffix, rule, ...(selection && { selection }) });
            } else commitProjectState(current => applyPileNumbers(current, numbering, changes), {
              kind: "pile-numbers", count: changes.length, pilePlanName: numbering.plan.name,
            });
            setNumbering(null);
          }}
        />}
        {openReport && <ProjectOpenReportDialog schema={openReport} readOnly={readOnly}
          onClose={() => setOpenReport(null)} onChooseAdvice={chooseOpenedAdvice} />}
        <ProjectInformationDialog
          open={projectInformationOpen}
          projectName={projectState.name}
          pileHeadLevelM={projectState.pileHeadLevelM}
          currencyCode={projectState.currencyCode}
          onClose={() => setProjectInformationOpen(false)}
          onSave={({ projectName, pileHeadLevelM, currencyCode }) => isDesktop
            ? execute("project.update", { name: projectName, pile_head_level_m: pileHeadLevelM, currency_code: currencyCode })
              .then(() => true, () => { showActionNotice(t("projectEdit.failed"), "error"); return false; })
            : applyValidatedProjectEdit((state) =>
            prepareProjectDocumentEdit(state, {
              kind: "project_properties", name: projectName,
              pile_head_level_m: pileHeadLevelM, currency_code: currencyCode,
            }))}
        />
      <UnsavedChangesDialog
        open={unsavedChangesOpen}
        isDesktop={isDesktop}
        isPlatform={PLATFORM_BUILD}
        saving={replacementSaving}
        saveError={replacementSaveError}
        onCancel={() => resolveProjectReplacement(false)}
        onDiscard={() => resolveProjectReplacement(true)}
        onSave={() => void saveBeforeProjectReplacement()}
      />
      {docsSaveAsOpen && <DocsSaveAsDialog
        suggestedName={docsFile && isProjectDestination(docsFile.name) ? docsFile.name : projectFileName(projectState.name)}
        onClose={() => setDocsSaveAsOpen(false)}
        onSave={async name => {
          if (await saveDocsProject(name)) setDocsSaveAsOpen(false);
          else throw new Error(t("supercloud.saveFailed"));
        }}
      />}
      {!PLATFORM_BUILD && <FeedbackDialog open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />}
    </LocationMatchingSurfaceContext.Provider></LoadDirectionProvider>
  );

  function beginExplorerResize(event: ReactPointerEvent<HTMLDivElement>) {
    event.preventDefault();
    const startWidth = explorerWidthRef.current;
    const layoutScale = appContentRef.current ? elementLayoutScale(appContentRef.current) : 1;
    const startX = screenToLocal(event.clientX, layoutScale);
    let currentWidth = startWidth;
    document.body.classList.add("is-resizing-panel");

    const handlePointerMove = (moveEvent: PointerEvent) => {
      currentWidth = Math.max(0, startWidth + screenToLocal(moveEvent.clientX, layoutScale) - startX);
      appContentRef.current?.style.setProperty("--explorer-width", `${currentWidth}px`);
      dispatchViewerLayoutChange();
    };
    const handlePointerUp = () => {
      const snapped = snapExplorerWidth(currentWidth);
      explorerWidthRef.current = snapped.width;
      appContentRef.current?.style.setProperty("--explorer-width", `${snapped.width}px`);
      dispatchViewerLayoutChange();
      updateWorkspaceLayout({ explorerVisible: snapped.visible, explorerWidth: snapped.width });
      document.body.classList.remove("is-resizing-panel");
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
  }

  function beginRightPanelResize(event: ReactPointerEvent<HTMLDivElement>) {
    event.preventDefault();
    const startWidth = rightPanelWidthRef.current;
    const layoutScale = appContentRef.current ? elementLayoutScale(appContentRef.current) : 1;
    const startX = screenToLocal(event.clientX, layoutScale);
    let currentWidth = startWidth;
    document.body.classList.add("is-resizing-panel");

    const handlePointerMove = (moveEvent: PointerEvent) => {
      currentWidth = Math.max(0, startWidth + startX - screenToLocal(moveEvent.clientX, layoutScale));
      appContentRef.current?.style.setProperty("--right-panel-width", `${currentWidth}px`);
      dispatchViewerLayoutChange();
    };
    const handlePointerUp = () => {
      const snapped = snapRightPanelWidth(currentWidth);
      rightPanelWidthRef.current = snapped.width;
      appContentRef.current?.style.setProperty("--right-panel-width", `${snapped.width}px`);
      dispatchViewerLayoutChange();
      updateWorkspaceLayout({ propertiesVisible: snapped.visible, propertiesWidth: snapped.width });
      document.body.classList.remove("is-resizing-panel");
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
  }
}

function dispatchViewerLayoutChange() {
  window.dispatchEvent(new Event(VIEWER_LAYOUT_CHANGE_EVENT));
}

