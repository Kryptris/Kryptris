/** The allowed range of each number setting; the settings schema and the forms share it. */
export const SETTINGS_RANGES = {
  attachmentMaxBytes: { min: 1_048_576, max: 1_073_741_824 },
  backupRotationDaily: { min: 0, max: 365 },
  backupRotationWeekly: { min: 0, max: 104 },
  backupRotationMonthly: { min: 0, max: 120 },
  auditMaxEvents: { min: 100, max: 100_000 },
  auditRetentionDays: { min: 1, max: 3_650 },
} as const;
