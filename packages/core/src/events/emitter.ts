import type { CoopEvent, CoopEventType, EventByType } from "./events";

type EventHandler<TEvent extends CoopEvent = CoopEvent> = (event: TEvent) => void;

/**
 * Minimal typed synchronous event emitter for core domain events.
 * [SPEC: Architecture v2.0 §14]
 */
export class CoopEventEmitter {
  private handlers = new Map<CoopEventType, Set<EventHandler>>();

  on<TType extends CoopEventType>(
    eventType: TType,
    handler: (event: EventByType[TType]) => void,
  ): () => void {
    const existing = this.handlers.get(eventType) ?? new Set<EventHandler>();
    existing.add(handler as EventHandler);
    this.handlers.set(eventType, existing);
    return () => {
      const bucket = this.handlers.get(eventType);
      if (!bucket) return;
      bucket.delete(handler as EventHandler);
      if (bucket.size === 0) {
        this.handlers.delete(eventType);
      }
    };
  }

  emit(event: CoopEvent): void {
    const listeners = this.handlers.get(event.type);
    if (!listeners || listeners.size === 0) return;
    for (const listener of listeners) {
      listener(event);
    }
  }
}
