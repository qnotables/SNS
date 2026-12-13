import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { cmsEditorPreviewUrl } from '../../lib/cms-preview-url'

describe('paired CMS Editor preview URL', () => {
  it('links a recognized v0 site preview to its CMS Editor service', () => {
    assert.equal(
      cmsEditorPreviewUrl('platform-audit-and-improvement-4615e47ca4313150.v0.build'),
      'https://platform-audit-and-improvement-cms-editor-4615e47ca4313150.v0.build',
    )
  })

  it('does not create links for production, unrelated, or malformed hosts', () => {
    for (const host of ['www.shepherdsnotsheep.org', 'attacker.example', 'evil.v0.build', 'untrusted-1234567890abcdef.v0.build/path', null]) {
      assert.equal(cmsEditorPreviewUrl(host), null)
    }
  })
})
