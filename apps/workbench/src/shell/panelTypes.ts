import type { ComponentType } from "react";

/**
 * Each panel's definition.ts augments these maps. The registry imports every
 * definition, so the union is complete without a central list of panel types.
 */
export interface PanelTypeMap {}
export type PanelType = keyof PanelTypeMap;

export interface PanelConfigMap {}
export type PanelConfigFor<K extends PanelType> = PanelConfigMap[K];

export type PanelConfigUnion = {
  [K in PanelType]: { type: K; config: PanelConfigMap[K] };
}[PanelType];

export type PanelInstance = {
  id: string;
  title: string;
} & PanelConfigUnion;

export interface PanelProps {
  instance: PanelInstance;
  /** True while this panel is Dockview's active pane; window shortcuts may act. */
  active?: boolean;
}

export interface PanelDefinition<K extends PanelType = PanelType> {
  type: K;
  title: string;
  defaultConfig: PanelConfigMap[K];
  component: ComponentType<PanelProps>;
  /**
   * Optional warm-up for a pane another pane opens often, so the first open
   * does not wait for the lazy chunk.
   */
  preload?: () => Promise<unknown>;
}
