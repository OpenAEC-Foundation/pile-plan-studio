import { lookForUpdate, startUpdate, type Newer } from "../../openaec-kit/update.ts";
import { useState, useEffect, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { IS_ALPHA_RELEASE, PRODUCT_INFO } from "../../productInfo.ts";
import { Button, IconButton, OpenAECProvider, Status } from "../../openaec/react/src/index";
import spriteUrl from "../../openaec/studioSprite.ts";
import "../../openaec/openaec-components.css";
import "./TitleBar.css";

interface TitleBarProps {
  projectAction?: () => void;
  projectActionKind: "save" | "download";
  projectActionDisabled?: boolean;
  hideProjectActions?: boolean;
  onNewProject?: () => void;
  onOpenProject?: () => void;
  hideFeedback?: boolean;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string;
  redoLabel: string;
  onUndo: () => void;
  onRedo: () => void;
  onSettingsClick?: () => void;
  onFeedbackClick?: () => void;
  interfaceScaleControl?: ReactNode;
}

function shortcutTip(label: string, keys: string) {
  return label.includes(keys) ? label : label + " (" + keys + ")";
}

export default function TitleBar({
  projectAction, projectActionKind, projectActionDisabled, hideProjectActions, hideFeedback, canUndo, canRedo, undoLabel, redoLabel,
  onUndo, onRedo, onNewProject, onOpenProject, onSettingsClick, onFeedbackClick, interfaceScaleControl,
}: TitleBarProps) {
  const { t } = useTranslation();
  const [update, setUpdate] = useState<Newer | null>(null);
  const [updating, setUpdating] = useState(false);
  useEffect(() => { void lookForUpdate().then(setUpdate).catch(() => {}); }, []);
  const projectActionLabel = t(projectActionKind === "save" ? "save" : "saveProjectDownload");
  const newProjectLabel = t("startScreen.newProject");
  const openProjectLabel = t("startScreen.openProject");

  return <OpenAECProvider sprite={spriteUrl}>
    <header className="oa-app titlebar titlebar-blueprint" role="banner" onKeyDown={event => {
      if (event.key === " " || event.key === "Enter") event.stopPropagation();
    }}>
      <div className="titlebar-left">
        <div className="titlebar-icon"><img src={`${import.meta.env.BASE_URL}pile-plan-studio-icon.png`} alt="" aria-hidden="true" /></div>
        <div className="titlebar-quick-access">
          {onNewProject && <IconButton className="titlebar-quick-btn" icon="file.new" label={newProjectLabel}
            data-oa-tip={undefined} data-tooltip={newProjectLabel} onClick={onNewProject} />}
          {onOpenProject && <IconButton className="titlebar-quick-btn" icon="file.open" label={openProjectLabel}
            data-oa-tip={undefined} data-tooltip={openProjectLabel} onClick={onOpenProject} />}
          {!hideProjectActions && <>
          <IconButton className="titlebar-quick-btn" icon="file.save" label={projectActionLabel} keys="Ctrl+S"
            data-oa-tip={undefined} data-tooltip={shortcutTip(projectActionLabel, "Ctrl+S")} onClick={projectAction} disabled={projectActionDisabled} />
          <IconButton className="titlebar-quick-btn" icon="edit.undo" label={undoLabel} keys="Ctrl+Z"
            disabled={!canUndo} onClick={onUndo} data-oa-tip={undefined}
            data-tooltip={canUndo ? shortcutTip(undoLabel, "Ctrl+Z") : undefined} />
          <IconButton className="titlebar-quick-btn" icon="edit.redo" label={redoLabel} keys="Ctrl+Y"
            disabled={!canRedo} onClick={onRedo} data-oa-tip={undefined}
            data-tooltip={canRedo ? shortcutTip(redoLabel, "Ctrl+Y") : undefined} />
          </>}
          <IconButton icon="ui.settings" className="titlebar-quick-btn titlebar-settings-button" label={t("preferences")}
            aria-keyshortcuts="Control+," data-oa-tip={undefined}
            data-tooltip={shortcutTip(t("preferences"), "Ctrl+,")} onClick={onSettingsClick} />
        </div>
      </div>
      <div className="titlebar-title">
        {update && <Button compact disabled={updating} onClick={async () => {
          setUpdating(true);
          try { await startUpdate(); }
          catch { window.alert(t("settings:mcp.updateFailed")); }
          finally { setUpdating(false); }
        }}>{t("settings:mcp.update", { version: update.latest })}</Button>}
        <span className="titlebar-name">{t("appName")}</span>
        <span className="titlebar-version" data-tooltip={t("engineeringDisclaimer")}
          aria-label={`v${PRODUCT_INFO.version}. ${t("engineeringDisclaimer")}`} tabIndex={0}>v{PRODUCT_INFO.version}</span>
        {IS_ALPHA_RELEASE && <span className="titlebar-release-badge">
          <Status tone="warning">{t("alphaLabel")}</Status>
        </span>}
      </div>
      <div className="titlebar-actions">
        <div className="titlebar-scale-anchor">{interfaceScaleControl}</div>
        {!hideFeedback && <Button kind="quiet" icon="ui.feedback" className="send-feedback-btn" onClick={onFeedbackClick}>
          <span>{t("sendFeedback")}</span>
        </Button>}
      </div>
    </header>
  </OpenAECProvider>;
}
