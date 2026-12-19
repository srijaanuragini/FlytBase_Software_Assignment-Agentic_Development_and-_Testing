import { Router } from 'express';
import type { BugId } from '../../../bug-injection/configuration/bugs.js';
import type { BugController } from '../../../bug-injection/bugs/controller.js';

export interface BugRouterHooks {
  onBugChange?: (activeIds: BugId[]) => void;
}

export function bugAdminRouter(bugs: BugController, hooks: BugRouterHooks = {}): Router {
  const r = Router();

  r.get('/', (_req, res) => {
    res.json({ bugs: bugs.list(), active: bugs.activeIds() });
  });

  r.post('/', (req, res) => {
    try {
      const b = req.body ?? {};
      let list;
      if (Array.isArray(b.active)) {
        list = bugs.setMany(b.active.map((x: unknown) => String(x).toUpperCase() as BugId));
      } else if (typeof b.id === 'string') {
        list = bugs.set(b.id.toUpperCase() as BugId, Boolean(b.enabled));
      } else {
        return res.status(400).json({ error: 'Provide { id, enabled } or { active: BugId[] }' });
      }
      hooks.onBugChange?.(bugs.activeIds());
      return res.json({ bugs: list, active: bugs.activeIds() });
    } catch (e) {
      return res.status(400).json({ error: (e as Error).message });
    }
  });

  r.delete('/', (_req, res) => {
    const list = bugs.clearAll();
    hooks.onBugChange?.(bugs.activeIds());
    res.json({ bugs: list, active: bugs.activeIds() });
  });

  return r;
}
