"use client";

import { FaImage, FaMagnifyingGlass, FaWandMagicSparkles } from "react-icons/fa6";
import AvatarSelector from "../../avatars/AvatarSelector";
import ModeSelector from "../shared/ModeSelector";
import TokenDisplay from "../shared/TokenDisplay";
import type { useWorkspace } from "../hooks/useWorkspace";

interface AiToolsPanelProps {
    workspace: ReturnType<typeof useWorkspace>;
    /** Se llama al elegir una herramienta (en celular vuelve a la conversación). */
    onToolSelect?: () => void;
}

/**
 * Pie de la columna izquierda del Tablero de trabajo: Herramientas IA, avatar
 * activo, modo de Cubito y tokens.
 */
export default function AiToolsPanel({ workspace, onToolSelect }: AiToolsPanelProps) {
    const { activeModule, selectedStudioIds, imageModeOn } = workspace;
    const isInModule = activeModule === "valuacion" || activeModule === "match";
    const isBusy = workspace.isChatProcessing || workspace.isGeneratingImage;
    const isImageMode = !isInModule && (imageModeOn || selectedStudioIds.length > 0);

    const openModule = (module: "valuacion" | "match") => {
        if (activeModule !== module) {
            if (isInModule) workspace.resetWorkspace();
            workspace.setActiveModule(module);
        }
        onToolSelect?.();
    };

    const toggleImageMode = () => {
        if (isImageMode) {
            workspace.setImageModeOn(false);
            workspace.clearStudioSelection();
        } else {
            if (isInModule) workspace.resetWorkspace();
            workspace.setImageModeOn(true);
        }
        onToolSelect?.();
    };

    const tools = [
        {
            label: "Generar imagen",
            icon: <FaImage size={16} className="text-secondary" />,
            isActive: isImageMode,
            onClick: toggleImageMode,
        },
        {
            label: "Valuación IA",
            icon: <FaWandMagicSparkles size={16} className="text-orange-600" />,
            isActive: activeModule === "valuacion",
            onClick: () => openModule("valuacion"),
        },
        {
            label: "Match IA",
            icon: <FaMagnifyingGlass size={16} className="text-purple-600" />,
            isActive: activeModule === "match",
            onClick: () => openModule("match"),
        },
    ];

    return (
        <div className="border-t border-divider p-3 space-y-2">
            <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide">
                Herramientas IA
            </p>
            <div className="grid grid-cols-2 gap-2">
                {tools.map((tool) => (
                    <button
                        key={tool.label}
                        type="button"
                        onClick={tool.onClick}
                        aria-pressed={tool.isActive}
                        className={`flex flex-col items-center gap-1 p-2 rounded-xl border-2 text-xs font-semibold text-gray-800 dark:text-gray-200 transition-all hover:shadow-md ${tool.isActive
                            ? "border-service bg-orange-50 dark:bg-slate-700"
                            : "border-default-200 dark:border-slate-600 bg-white dark:bg-slate-800"
                            }`}
                    >
                        {tool.icon}
                        {tool.label}
                    </button>
                ))}
            </div>
            <AvatarSelector
                selectedAvatarId={workspace.selectedAvatarId}
                onSelect={workspace.setSelectedAvatarId}
                isDisabled={isBusy}
            />
            <ModeSelector activeMode={workspace.activeMode} onModeChange={workspace.setActiveMode} />
            <TokenDisplay tokenStatus={workspace.tokenStatus} />
        </div>
    );
}
