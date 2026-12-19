import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type {
  ChatMessage,
  IncidentEvent,
  IncidentStatus,
  MapMarker,
  Participant,
} from '@cockpit/protocol';

export interface StoredIncident {
  id: string;
  name: string;
  description: string;
  status: IncidentStatus;
  creatorId: string;
  creatorName: string;
  createdAt: number;
  endedAt?: number;
}

export interface IncidentDatabase {
  version: number;
  nextSeq: number;
  incidents: Record<string, StoredIncident>;
  participants: Record<string, Participant[]>;
  messages: Record<string, ChatMessage[]>;
  markers: Record<string, MapMarker[]>;
  events: Record<string, IncidentEvent[]>;
}

const EMPTY_DB = (): IncidentDatabase => ({
  version: 1,
  nextSeq: 1,
  incidents: {},
  participants: {},
  messages: {},
  markers: {},
  events: {},
});

/**
 * Atomic JSON file-backed repository.
 * Writes to a sibling temp file and renames atomically so crashes cannot corrupt state.
 */
export class IncidentStore {
  private db: IncidentDatabase;
  private readonly filePath: string | null;

  constructor(filePath?: string) {
    this.filePath = filePath ?? null;
    this.db = this.load();
  }

  private load(): IncidentDatabase {
    if (!this.filePath) return EMPTY_DB();
    try {
      const raw = readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<IncidentDatabase>;
      return {
        version: parsed.version ?? 1,
        nextSeq: typeof parsed.nextSeq === 'number' ? parsed.nextSeq : 1,
        incidents: parsed.incidents ?? {},
        participants: parsed.participants ?? {},
        messages: parsed.messages ?? {},
        markers: parsed.markers ?? {},
        events: parsed.events ?? {},
      };
    } catch {
      return EMPTY_DB();
    }
  }

  persist(): void {
    if (!this.filePath) return;
    mkdirSync(dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.db, null, 2), 'utf-8');
    renameSync(tmp, this.filePath);
  }

  nextSequence(): number {
    return this.db.nextSeq++;
  }

  get state(): IncidentDatabase {
    return this.db;
  }

  reset(): void {
    this.db = EMPTY_DB();
    this.persist();
  }
}
