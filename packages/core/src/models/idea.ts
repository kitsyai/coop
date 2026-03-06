import type { IdeaStatus } from "./enums";

export interface Idea {
  id: string;
  title: string;
  created: string;
  author: string;
  status: IdeaStatus;
  tags: string[];
  source: string;
  linked_tasks: string[];
}
