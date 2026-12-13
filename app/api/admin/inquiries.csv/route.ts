import { NextResponse } from 'next/server'
import { desc, isNull } from 'drizzle-orm'
import { denied } from '@/lib/admin-response'
import { recordAudit } from '@/lib/audit'
import { authorize } from '@/lib/authz'
import { db } from '@/lib/db'
import { inquiries } from '@/lib/db/schema'

function csvCell(value: unknown) {
  const text = value instanceof Date ? value.toISOString() : String(value ?? '')
  // Prefixing formula characters stops spreadsheet apps from executing submitted text.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return `"${safe.replace(/"/g, '""')}"`
}

export async function GET() {
  const result = await authorize('inquiries:export')
  if ('status' in result) return denied(result.status)

  const rows = await db.select().from(inquiries).where(isNull(inquiries.deletedAt)).orderBy(desc(inquiries.createdAt)).limit(5000)
  await recordAudit(result.staff, { action: 'inquiry.export', targetType: 'inquiry', metadata: { rows: rows.length } })

  const columns = ['id', 'created_at', 'inquiry_type', 'name', 'email', 'phone', 'city', 'subject', 'need', 'role', 'skills', 'availability', 'heard_from', 'message'] as const
  const csv = [columns.join(','), ...rows.map((row) => [row.id, row.createdAt, row.inquiryType, row.name, row.email, row.phone, row.city, row.subject, row.need, row.role, row.skills, row.availability, row.heardFrom, row.message].map(csvCell).join(','))].join('\r\n')

  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="inquiries-${new Date().toISOString().slice(0, 10)}.csv"`,
      'Cache-Control': 'no-store',
    },
  })
}
