import { hasId, GroupSortBy, TernaryOptions } from "../common";
import { User } from "../users/types";

export const PUBLISHED_OPTIONS = [
  "Not Published",
  "Published",
  "Shared with Networks",
] as const;
export type PublishedOptions = (typeof PUBLISHED_OPTIONS)[number];

interface AssignedToUser extends hasId {
  username: string;
}
interface Creator extends hasId {
  username: string;
}

export type IncidentAccessMode = 'public' | 'restricted';

export interface IncidentAccessPolicy {
  mode: IncidentAccessMode;
  teams: Array<string | { _id: string; name?: string }>;
}

export interface Group extends hasId {
  countryCodes?: string[];
  tags: string[];
  id?: number;
  smtcTags: string[];
  status: string;
  verification_status: TernaryOptions | boolean | null;
  confirmation_status: TernaryOptions | boolean | null;
  publication_status: PublishedOptions[];
  escalated: boolean;
  closed: boolean;
  public: boolean;
  accessPolicy?: IncidentAccessPolicy;
  _reports: string[];
  title: string;
  assignedTo?: AssignedToUser[] | User[]; // AssignedToUser | AssignedToUser[] <- i dont think its ever not an array
  creator: Creator | null;
  storedAt: string;
  updatedAt: string;
  idnum: number;
  __v: number;
  notes?: string;
  publicDescription?: string;
  locationName: string;
  comments?: GroupComment[];
  incidentStartedAt: Date;
  incidentEndedAt: Date;
  incidentDurationSeconds?: number | null; 
  // true when a user set the time. Alert updates then do not change it.
  incidentStartedAtManual?: boolean;
  incidentEndedAtManual?: boolean;
  impactedAsns?: string[]; 
  impactedGeoScopes?: string[];
  directPopulationCoverageScore?: number | null;
  indirectPopulationCoverageScore?: number | null;
  reportSources?: string[];
}

export interface Groups {
  total: number;
  results: Group[];
}

export interface GroupEditableData extends Partial<hasId> {
  countryCodes?: string[];
  reportIds?: string[];
  title: string;
  notes: string;
  verification_status: boolean;
  confirmation_status: boolean;
  publication_status: PublishedOptions[];
  closed: boolean;
  assignedTo: string[];
  locationName: string;
  public: boolean;
  escalated: boolean;
  accessPolicy?: IncidentAccessPolicy;
  incidentStartedAt: Date | null;
  incidentEndedAt: Date | null;
  // Send false to go back to the time calculated from the alerts.
  incidentStartedAtManual?: boolean;
  incidentEndedAtManual?: boolean;
  impactedAsns?: string[]; 
  impactedGeoScopes?: string[];
}

export interface GroupCreateData extends GroupEditableData {
  user: User;
}

export interface GroupQueryState {
  escalated?: string | boolean;
  closed?: string | boolean;
  stages?: string; // comma-separated lifecycle stage keys: verification,confirmation,published
  tableStatus?: string; // comma-separated labels displayed in the incidents table
  title?: string;
  totalReports?: string | number;
  impactedAsn?: string;
  assignedTo?: string;
  creator?: string;
  after?: string;
  before?: string;
  idnum?: string | number;
  tags?: string;
  tagMatch?: "any" | "all";
  locationName?: string;
  page?: string | number;
  sortBy?: GroupSortBy;
}

export interface GroupComment extends EditableGroupComment {
  createdAt: string;
  updatedAt: string;
  _id: string;
  attachmentsToDelete?: string[];
}

export interface EditableGroupComment {
  data: string;
  author: string;
  attachments: (GroupCommentAttachment | File)[];
}

export const MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "text/csv", 
  "text/plain",
] as const;
export type MimeTypes = (typeof MIME_TYPES)[number];

export interface GroupCommentAttachment {
  _id: string;
  fileName: string;
  path: string;
  mimeType: MimeTypes;
  fileSize: number;
}
