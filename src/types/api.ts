export type UserRole = 'STUDENT' | 'ADMIN' | 'SUPER_ADMIN';

export interface ApiOkEnvelope<T> {
  ok: true;
  requestId: string;
  serverTime: string;
  data: T;
}

export interface ApiErrorEnvelope {
  ok: false;
  requestId: string | null;
  serverTime: string;
  error: {
    code: string;
    message: string;
  };
}

export type ApiEnvelope<T> = ApiOkEnvelope<T> | ApiErrorEnvelope;

export interface PingResponse {
  app: string;
  version: string;
  serverTime: string;
  timezone: string;
  configured?: boolean;
  echo?: string | null;
}

export interface StudentUser {
  studentId: string;
  rollNumber: string;
  name: string;
  active: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface AdminUser {
  adminId: string;
  username: string;
  displayName: string;
  role: 'ADMIN' | 'SUPER_ADMIN';
  active: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface SessionState {
  token: string;
  expiresAt: string;
  type: 'student' | 'admin';
  role: UserRole;
  user: StudentUser | AdminUser;
}

export interface LoginResult<U> {
  token: string;
  expiresAt: string;
  user: U;
}

export interface SessionCheckResult {
  type: 'student' | 'admin';
  id: string;
  role: UserRole;
  name: string;
}

export interface PublicationInfo {
  publicationId: string;
  questionsSha256: string;
  answersSha256: string;
  questionCount: number;
  baseUrl: string;
}

export type StudentExamState =
  | 'UPCOMING'
  | 'AVAILABLE'
  | 'IN_PROGRESS'
  | 'SUBMITTED'
  | 'CLOSED'
  | 'DISABLED'
  | 'PREPARING';

export interface StudentExamItem {
  scheduleId: string;
  testId: string;
  title: string;
  durationMin: number;
  opensAt: string;
  closesAt: string;
  instructions: string;
  state: StudentExamState;
  eligible: boolean;
  reason: string;
  attemptId: string | null;
  attemptDeadlineAt: string | null;
  publication: PublicationInfo | null;
}

export interface StartExamResponse {
  attemptId: string;
  startedAt: string;
  deadlineAt: string;
  serverTime: string;
  resumed: boolean;
  durationMin: number;
  publication: PublicationInfo;
}

export interface CategoryScore {
  correct: number;
  total: number;
}

export interface SubmissionReceipt {
  submissionId: string;
  testId: string;
  testTitle?: string;
  studentName: string;
  rollNumber: string;
  submittedAt: string;
  score: number;
  totalMarks: number;
  percentage: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  categoryBreakdown: Record<string, CategoryScore>;
  submissionStatus: 'ACCEPTED' | 'LATE' | string;
  gradingSource: 'client' | string;
  verificationStatus: 'unverified' | string;
}

export interface SubmitExamResponse {
  duplicate: boolean;
  receipt: SubmissionReceipt | null;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface IntegrationStatus {
  github: {
    tokenConfigured: boolean;
    repo: string;
    branch: string;
    check?: {
      ok: boolean;
      error?: string;
      canPush?: boolean;
      defaultBranch?: string;
      at?: string;
      message?: string;
    };
  };
  discord: {
    submission: boolean;
    security: boolean;
    system: boolean;
  };
  drive: {
    configured: boolean;
    ok: boolean;
    error?: string;
  };
  sheets: {
    configured: boolean;
    ok: boolean;
    error?: string;
  };
}

export interface AuditEntry {
  timestamp: string;
  actorType: string;
  actorId: string;
  action: string;
  target: string;
  outcome: string;
  detail: string;
}

export interface DashboardResponse {
  totals: {
    students: number;
    activeStudents: number;
    examinations: number;
    draftTests: number;
    scheduledTests: number;
    publishedTests: number;
    completedExaminations: number;
    submissions: number;
  };
  recentActivity: AuditEntry[];
  integrations: IntegrationStatus;
  status: string;
  serverTime: string;
  version: string;
}

export interface ValidationIssue {
  code: string;
  message: string;
  question: number | null;
}

export interface ValidationSummary {
  title: string;
  questionCount: number;
  durationMin: number | null;
  categories: Record<string, number>;
  types: { mcq: number; fillup: number };
}

export interface ValidationResult {
  ok: boolean;
  checkedAt?: string;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  summary: ValidationSummary | null;
}

export interface TestSummary {
  testId: string;
  title: string;
  status: 'DRAFT' | 'VALIDATED' | 'ARCHIVED';
  version: number;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
  validation: {
    ok: boolean;
    checkedAt?: string;
    errors: number;
    warnings: number;
    summary: ValidationSummary | null;
  } | null;
  questionsSha256: string;
  answersSha256: string;
  locked: boolean;
}

export interface TestDetail extends Omit<TestSummary, 'validation'> {
  questionsText: string;
  answersText: string;
  instructions: string;
  validation: ValidationResult | null;
}

export interface PreviewQuestion {
  number: number;
  type: 'mcq' | 'fillup';
  category: string;
  stem: string;
  options: Record<string, string>;
}

export interface PublicationRecord {
  publicationId: string;
  testId: string;
  scheduleId: string | null;
  title: string;
  status: 'PUBLISHING' | 'PUBLISHED' | 'FAILED';
  startedAt: string;
  publishedAt?: string;
  failedAt?: string;
  by: string;
  questionsSha256: string;
  answersSha256: string;
  questionCount: number;
  durationMin: number | null;
  visible: boolean;
  visibleAt?: string;
  commitSha?: string;
  treeSha?: string;
  parentSha?: string;
  error?: string;
}

export type ScheduleStatus =
  | 'SCHEDULED'
  | 'PUBLISHING'
  | 'PUBLISH_FAILED'
  | 'PUBLISHED'
  | 'AVAILABLE'
  | 'CLOSED'
  | 'CANCELLED'
  | 'ARCHIVED';

export interface ScheduleRecord {
  scheduleId: string;
  testId: string;
  testTitle: string;
  opensAt: string;
  closesAt: string;
  opensAtIst: string;
  closesAtIst: string;
  durationMin: number;
  enabled: boolean;
  status: ScheduleStatus;
  publicationId: string | null;
  publishRetries: number;
  lastError: string | null;
  createdAt: string;
  createdBy: string;
  history: Array<{ at: string; from: string; to: string; by: string }>;
}

export interface ResultRecord {
  submissionId: string;
  attemptId: string;
  testId: string;
  publicationId: string;
  studentId: string;
  rollNumber: string;
  studentName: string;
  submittedAt: string;
  score: number;
  totalMarks: number;
  percentage: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  timeTaken: number;
  gradingSource: string;
  verificationStatus: string;
  submissionStatus: string;
  categoryBreakdown: Record<string, CategoryScore>;
}

export interface ResultDetailResponse {
  submission: ResultRecord;
  attempt: Record<string, unknown> | null;
  publication: {
    publicationId: string;
    commitSha?: string;
    publishedAt?: string;
  } | null;
  note: string;
}

export interface AnalyticsResponse {
  totalSubmissions: number;
  activeStudents: number;
  tests: Array<{
    testId: string;
    title: string;
    submissions: number;
    averagePercentage: number;
    minPercentage: number;
    maxPercentage: number;
    distribution: number[];
    participationRate: number | null;
    submissionRate: number | null;
  }>;
  categories: Array<{
    category: string;
    correct: number;
    total: number;
    accuracy: number;
  }>;
  trend: Array<{ date: string; submissions: number }>;
  note: string;
}

export interface ExportCsvResponse {
  filename: string;
  mimeType: string;
  rows: number;
  content: string;
}

export interface SystemSettings {
  publishLeadMin: number;
  notificationsEnabled: boolean;
  defaultInstructions: string;
  timezone: string;
  version: string;
}

export interface BackupRecord {
  backupId: string;
  kind: string;
  file: string;
  createdAt: string;
  size: number;
}

export interface BackupValidationResult {
  valid: boolean;
  problems: string[];
  meta?: Record<string, unknown>;
  stores?: string[];
  resultRows?: number;
}

export interface StudentHistoryResponse {
  student: StudentUser;
  attempts: Array<{
    attemptId: string;
    scheduleId: string;
    testId: string;
    status: string;
    startedAt: string;
    deadlineAt: string;
    submittedAt: string | null;
    submissionId: string | null;
  }>;
  results: ResultRecord[];
  eligibility: Array<{
    scheduleId: string;
    testTitle: string;
    status: string;
    eligible: boolean;
    attemptStatus: string;
  }>;
}
