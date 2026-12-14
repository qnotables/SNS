import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { newsPrSubmissionSchema, serializeNewsMarkdown } from '../../lib/news-pr-content'

const validContent = {
  title: 'A "quoted" update',
  description: 'A short, public update.',
  date: '2026-12-14',
  status: 'draft' as const,
  tags: ['community', 'news'],
  category: 'Community' as const,
  author: 'Shepherds Not Sheep',
  featured: true,
  relatedLinks: [{ label: 'Resources', url: 'https://www.shepherdsnotsheep.org/resources' }],
}

describe('Production News PR content', () => {
  it('serializes validated metadata as YAML-compatible frontmatter', () => {
    const markdown = serializeNewsMarkdown(validContent, '## Update\n\nA verified change.')
    assert.match(markdown, /^---\ntitle: "A \\\"quoted\\\" update"/)
    assert.match(markdown, /relatedLinks: \[\{"label":"Resources","url":"https:\/\/www\.shepherdsnotsheep\.org\/resources"\}\]/)
    assert.ok(markdown.endsWith('## Update\n\nA verified change.\n'))
  })

  it('rejects unsafe slugs, image schemes, and empty Markdown bodies', () => {
    assert.equal(newsPrSubmissionSchema.safeParse({ mode: 'create', slug: '../escape', content: validContent, body: 'body' }).success, false)
    assert.equal(newsPrSubmissionSchema.safeParse({ mode: 'create', slug: 'safe-slug', content: { ...validContent, image: 'javascript:alert(1)' }, body: 'body' }).success, false)
    assert.equal(newsPrSubmissionSchema.safeParse({ mode: 'create', slug: 'safe-slug', content: validContent, body: '   ' }).success, false)
  })

  it('rejects unexpected submission fields', () => {
    const result = newsPrSubmissionSchema.safeParse({ mode: 'update', slug: 'community-update', content: validContent, body: 'Body', path: 'README.md' })
    assert.equal(result.success, false)
  })
})
