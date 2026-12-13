export function parsePendingMigrations(output: string) {
  return output
    .split(/\r?\n/)
    .flatMap((line) => {
      const match = line.match(/^Would apply (.+)$/)
      return match ? [match[1]] : []
    })
}

export function assertProductionMigrationApproval(pending: string[], approval: string | undefined) {
  if (!pending.length) return

  const approvedNames = (approval ?? '').split(',').map((name) => name.trim()).filter(Boolean)
  const uniqueApprovedNames = [...new Set(approvedNames)].sort()
  const expectedNames = [...pending].sort()
  if (approvedNames.length !== uniqueApprovedNames.length || uniqueApprovedNames.join('\n') !== expectedNames.join('\n')) {
    throw new Error(
      `Production migrations are blocked. Pending files: ${expectedNames.join(', ')}. After creating the backup and approving the list, set PRODUCTION_MIGRATION_APPROVAL in the Vercel Production environment to exactly these comma-separated filenames. No migration was applied.`,
    )
  }
}
