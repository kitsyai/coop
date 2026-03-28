import type { TaskType } from "./enums";

export interface Track {
  id: string;
  short_id?: string;
  name: string;
  capacity_profiles: string[];
  constraints?: {
    max_concurrent_tasks?: number;
    allowed_types?: TaskType[];
  };
  dependencies?: {
    upstream?: string[];
    downstream?: string[];
  };
}
