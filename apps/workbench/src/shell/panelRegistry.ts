import type {
  PanelDefinition,
  PanelInstance,
  PanelType,
} from "./panelTypes";

/**
 * Panels self-register: every `src/panels/<dir>/definition.ts` exports one
 * definition with its type, title, default config, and lazy component. The
 * eager glob loads only the small definition modules; panel code stays behind
 * `lazyPanel`, so the initial bundle does not grow. Adding a directory is
 * picked up on the next transform (restart the dev server or test run if the
 * glob is cached).
 */
const modules = import.meta.glob<{ definition: PanelDefinition }>(
  "../panels/**/definition.ts",
  { eager: true },
);

// Definitions register in directory order; duplicate types are a build error.
const definitions = new Map<string, PanelDefinition>();
for (const [path, module] of Object.entries(modules)) {
  const definition = module.definition;
  if (!definition) {
    throw new Error(`Panel definition ${path} must export a definition.`);
  }
  if (definitions.has(definition.type)) {
    throw new Error(`Duplicate panel definition for ${definition.type}.`);
  }
  definitions.set(definition.type, definition);
}

export const PANEL_REGISTRY = Object.fromEntries(definitions) as Record<
  PanelType,
  PanelDefinition
>;

export const PANEL_TYPES = Object.keys(PANEL_REGISTRY) as PanelType[];

export interface CreatePanelOptions {
  id?: string;
  title?: string;
  config?: PanelInstance["config"];
}

export function createPanelInstance(
  type: PanelType,
  options: CreatePanelOptions = {},
): PanelInstance {
  const definition = PANEL_REGISTRY[type];
  return {
    id: options.id ?? crypto.randomUUID(),
    type,
    title: options.title ?? definition.title,
    config: options.config ?? definition.defaultConfig,
  } as PanelInstance;
}

export function isPanelType(value: string): value is PanelType {
  return (PANEL_TYPES as readonly string[]).includes(value);
}

// Panel definitions self-register through the glob above.
