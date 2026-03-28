import type { IdeaStatus } from "./enums";

export interface Idea {
  id: string;
  short_id?: string;
  title: string;
  created: string;
  aliases?: string[];
  author: string;
  status: IdeaStatus;
  tags: string[];
  source: string;
  linked_tasks: string[];
}
