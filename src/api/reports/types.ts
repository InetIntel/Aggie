import type {
  hasId,
  VeracityOptions,
  MediaOptions,
  TernaryOptions,
} from "../common";

export interface Report extends hasId {
  canEdit?: boolean;
  veracity: VeracityOptions;
  smtcTags: string[];
  hasSMTCTags: boolean;
  read: boolean;
  _sources: string[];
  _media: MediaOptions[];
  _sourceNicknames: string[];
  asn?: string; // outage alerts (ioda/cloudflare), e.g. "as15169"; absent for social/region-scoped
  geoScope?: string; // outage alerts: the country or region the alert covers
  outageStartedAt?: string; // outage alerts
  outageEndedAt?: string | null; // null while the outage is still running
  isOutageOngoing?: boolean;
  escalated: boolean;
  _group?: string;
  addedToGroupAt?: string; // absent on reports linked before tracking existed
  addedToGroupBy?: (hasId & { username: string }) | null; // populated on incident report lists
  pinnedInGroupAt?: string; // set while pinned to the top of its incident's report list
  authoredAt: string;
  fetchedAt: string;
  content: string;
  author: string;
  metadata: BaseMetadata;
  url: string;
  storedAt: string;
  commentTo: string;
  notes: string;
  originalPost: string;
  irrelevant?: TernaryOptions;
  __v: number;
  aitags: GeneratedTags;
  aitagnames: string[];
  aitags_feedback: Record<string, unknown>[];
  red_flag: boolean;
}

export interface GeneratedTagValue {
  value: string | boolean;
  rationale: string | null;
}
export type GeneratedTags = Record<string, string | boolean>;

export interface IncidentReportCounts {
  total: number;
  visible: number;
  restricted: number;
}

export interface Reports {
  total: number;
  results: Report[];
  incidentReportCounts?: IncidentReportCounts;
}

export interface ReportQueryState {
  keywords?: string;
  network?: string;
  author?: string;
  groupId?: string;
  status?: string; // 'Read' or 'Unread'
  media?: string | string[]; // one platform, or several (serialized comma-separated)
  dataSources?: string[];
  entityLevel?: string[];
  countries?: string[];
  asns?: string[];
  regions?: string[];
  hideDuplicateASNs?: string; // 'true' or 'false'
  sourceId?: string;
  list?: string;
  reportIds?: string;
  before?: Date | string;
  after?: Date | string;
  outageAfter?: Date | string;
  outageBefore?: Date | string;
  tagNames?: string[];
  page?: number;
  batch?: boolean;
  irrelevant?: string;
  alerts?: boolean;
  ongoing?: string;
  sort?: string; // 'oldest' for oldest first; absent means newest first
  sortBy?: string;
}

// metadata typed
export interface BaseMetadata {
  imageText: any;
  junkipediaId: number;
  channelId: number;
  accountHandle: string;
  accountUrl: any;
  mediaUrl: string | null;
  attachments?: SocialAttachment[];
  actualStatistics: Statistics;
  rawAPIResponse: RawApiResponse;
  testingFlagForPotentialDeletion: boolean;
}

export interface SocialAttachment {
  type: string;
  imageKey?: string;
  thumbnailKey?: string;
  mimeType?: string | null;
  sourcePlatform?: string | null;
  imageUrl?: string;
  thumbnailUrl?: string;
}

// IODA signal series stored inline on the report (replaces the scraped chart SVG).
// Points are compact [unixSeconds, value|null] pairs; timestamps are reconstructed from
// each series' own step, so series with different steps coexist.
export type IodaChartPoint = [number, number | null];

export interface IodaChartSeries {
  datasource: string; // "bgp" | "ping-slash24" | "merit-nt"
  step: number; // seconds between points
  points: IodaChartPoint[];
}

// OONI alerts store the per-domain measurement counts they were raised against at
// metadata.rawAPIResponse.chart, so viewing one never calls OONI. The series is 14
// blocks of 24 hours counted back from where the alert's window ends (the last
// block is the alert's own window). Older stored charts have a "days" list of
// calendar days instead of "starts".
export interface OoniChartData {
  source: string;
  granularity?: string; // "hour": each block is the sum of hourly buckets
  blockHours?: number; // 24
  from: string; // start of the first block (ISO, UTC)
  until: string; // end of the last block (ISO, UTC)
  starts?: string[]; // start of each block (ISO, UTC)
  days?: string[]; // older shape: YYYY-MM-DD
  // Watched domains with a count per block. Stored as a list because MongoDB rejects
  // field names containing "."; charts saved before that was fixed (if any) are keyed
  // by domain name instead.
  domains: { domain: string; counts: number[] }[] | Record<string, number[]>;
  fetchedAt?: string;
}

export interface IodaChartData {
  from: number; // window fetched (unix seconds)
  until: number;
  entity: string; // "region/4442"
  series: IodaChartSeries[];
  // gtr-based predicted-normal band; null when the entity has no gtr data.
  predicted: {
    step: number;
    norm: IodaChartPoint[];
    sarima: IodaChartPoint[];
  } | null;
}

interface RawApiResponse {
  id: string;
  type: string;
  attributes: unknown;
  // IODA/Cloudflare chart: `image` is the media-storage key, `imageUrl` the served URL.
  // Legacy IODA reports carry `image`; new IODA reports carry `chart` (signal series).
  image?: string;
  imageUrl?: string;
  chart?: IodaChartData;
  // IODA/Cloudflare outage alerts: entityName is `${networkName} - ${entityScope}`.
  entityName?: string;
  entityScope?: string;
  [key: string]: any;
}
// i need to redo this...
export type Statistics =
  | TwitterStatistics
  | TiktokStatistics
  | FacebookStatistics
  | YoutubeStatistics;

export interface FacebookStatistics {
  sadCount: number;
  wowCount: number;
  careCount: number;
  hahaCount: number;
  likeCount: number;
  loveCount: number;
  angryCount: number;
  shareCount: number;
  commentCount: number;
  thankfulCount: number;
}
export interface TiktokStatistics {
  awemeId: string;
  diggCount: number;
  loseCount: number;
  playCount: number;
  shareCount: number;
  repostCount: number;
  collectCount: number;
  commentCount: number;
  forwardCount: number;
  downloadCount: number;
  loseCommentCount: number;
  whatsappShareCount: number;
}

export interface TwitterStatistics {
  like_count: number;
  view_count: string | number;
  reply_count: number;
  retweet_count: number;
}

export interface YoutubeStatistics {
  like_count: number;
  view_count: number | string;
  comment_count: number;
  dislike_count: number | null;
  favorite_count: number;
}
