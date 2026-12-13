import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { sanitizeNewsMarkdown } from '../../lib/news-content'

describe('published News Markdown', () => {
  it('keeps normal formatting and HTTPS links', () => {
    const html = sanitizeNewsMarkdown('# Update\n\nA **verified** update with [a resource](https://example.org/resource).')
    assert.match(html, /<h1>Update<\/h1>/)
    assert.match(html, /<strong>verified<\/strong>/)
    assert.match(html, /href="https:\/\/example.org\/resource"/)
    assert.match(html, /rel="nofollow noopener noreferrer"/)
  })

  it('removes script elements from raw HTML', () => {
    const html = sanitizeNewsMarkdown('<script>window.__cmsXss = true</script>')
    assert.doesNotMatch(html, /<script|__cmsXss/i)
  })

  it('keeps uploaded images but strips event handlers', () => {
    const html = sanitizeNewsMarkdown('<img src="/v0-cms/news/photo.png" onerror="alert(1)" alt="Photo">')
    assert.match(html, /<img[^>]+alt="Photo"/)
    assert.doesNotMatch(html, /onerror/i)
  })

  it('strips javascript URL schemes from links', () => {
    const html = sanitizeNewsMarkdown('<a href="javascript:alert(1)">unsafe</a>')
    assert.doesNotMatch(html, /javascript:/i)
    assert.match(html, />unsafe<\/a>/)
  })
})
