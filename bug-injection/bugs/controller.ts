import { BUG_DEFINITIONS, type BugDefinition, type BugId } from '../configuration/bugs.js';

export interface BugStatusEntry extends BugDefinition {
  enabled: boolean;
}

/**
 * Isolated bug-injection registry.
 * IMPORTANT: Testing engine (IncidentGuard) MUST NEVER read from or call this module.
 */
export class BugController {
  private active = new Set<BugId>();

  constructor(initialActive: string[] = []) {
    for (const raw of initialActive) {
      const id = raw.trim().toUpperCase() as BugId;
      if (BUG_DEFINITIONS.some((b) => b.id === id)) this.active.add(id);
    }
  }

  isEnabled(id: BugId): boolean {
    return this.active.has(id);
  }

  set(id: BugId, enabled: boolean): BugStatusEntry[] {
    if (!BUG_DEFINITIONS.some((b) => b.id === id)) {
      throw new Error(`Unknown bug id: ${id}`);
    }
    if (enabled) this.active.add(id);
    else this.active.delete(id);
    return this.list();
  }

  setMany(ids: BugId[]): BugStatusEntry[] {
    this.active.clear();
    for (const id of ids) {
      if (BUG_DEFINITIONS.some((b) => b.id === id)) this.active.add(id);
    }
    return this.list();
  }

  clearAll(): BugStatusEntry[] {
    this.active.clear();
    return this.list();
  }

  list(): BugStatusEntry[] {
    return BUG_DEFINITIONS.map((def) => ({
      ...def,
      enabled: this.active.has(def.id),
    }));
  }

  activeIds(): BugId[] {
    return [...this.active];
  }
}
