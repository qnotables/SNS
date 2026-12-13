export const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function cleanText(value: unknown, maxLength: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : ''
}

export function isEmail(value: string): boolean {
  return value.length <= 254 && emailPattern.test(value)
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}

export function isRecordId(value: string): boolean {
  return /^[A-Za-z0-9_-]{8,100}$/.test(value)
}
