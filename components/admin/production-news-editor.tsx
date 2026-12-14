'use client'

import { useState, type FormEvent } from 'react'
import Link from 'next/link'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldSet, FieldLegend } from '@/components/ui/field'
import type { NewsEditorContent } from '@/lib/news-pr-content'

type InitialEntry = { slug: string; content: NewsEditorContent; body: string }
type Props = { mode: 'create' | 'update'; initial: InitialEntry | null; submissionEnabled: boolean }
type Feedback = { kind: 'success' | 'error'; message: string; pullRequestUrl?: string; pullRequestNumber?: number }

const categories: NewsEditorContent['category'][] = [
  'Organizational update',
  'Program development',
  'Veteran resources',
  'Community',
  'Announcement',
]
const controlClassName = 'min-h-10 w-full rounded-sm border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50'

function blankContent(): NewsEditorContent {
  return {
    title: '',
    status: 'draft',
    tags: [],
    category: 'Organizational update',
    author: 'Shepherds Not Sheep',
    featured: false,
    relatedLinks: [],
  }
}

function parseRelatedLinks(value: string) {
  return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
    const separator = line.indexOf('|')
    if (separator < 1) return { label: line, url: '' }
    return { label: line.slice(0, separator).trim(), url: line.slice(separator + 1).trim() }
  })
}

export function ProductionNewsEditor({ mode, initial, submissionEnabled }: Props) {
  const [slug, setSlug] = useState(initial?.slug ?? '')
  const [content, setContent] = useState<NewsEditorContent>(initial?.content ?? blankContent())
  const [body, setBody] = useState(initial?.body ?? '')
  const [tagsText, setTagsText] = useState((initial?.content.tags ?? []).join(', '))
  const [relatedLinksText, setRelatedLinksText] = useState((initial?.content.relatedLinks ?? []).map((link) => `${link.label} | ${link.url}`).join('\n'))
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [submitting, setSubmitting] = useState(false)

  function setField<K extends keyof NewsEditorContent>(key: K, value: NewsEditorContent[K]) {
    setContent((current) => ({ ...current, [key]: value }))
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting || !submissionEnabled) return
    setSubmitting(true)
    setFeedback(null)

    try {
      const response = await fetch('/api/admin/news/pull-request', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          mode,
          slug,
          content: {
            ...content,
            description: content.description?.trim() || undefined,
            date: content.date?.trim() || undefined,
            image: content.image?.trim() || undefined,
            imageAlt: content.imageAlt?.trim() || undefined,
            tags: tagsText.split(',').map((tag) => tag.trim()).filter(Boolean),
            relatedLinks: parseRelatedLinks(relatedLinksText),
          },
          body,
        }),
      })
      const result = await response.json().catch(() => null) as { error?: string; pullRequestNumber?: number; pullRequestUrl?: string } | null
      if (!response.ok || !result?.pullRequestUrl || !result.pullRequestNumber) {
        setFeedback({ kind: 'error', message: result?.error ?? 'The pull request could not be created.' })
        return
      }
      setFeedback({
        kind: 'success',
        message: 'The pull request is ready for review. The public site changes only after it is merged.',
        pullRequestNumber: result.pullRequestNumber,
        pullRequestUrl: result.pullRequestUrl,
      })
    } catch {
      setFeedback({ kind: 'error', message: 'The pull request could not be created. Check your connection and try again.' })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {submissionEnabled ? (
        <Alert role="note" className="border-border bg-card">
          <AlertTitle>Review before publishing</AlertTitle>
          <AlertDescription>
            Submissions create a pull request in the public GitHub repository. The branch and draft text are visible on GitHub before merge. Do not include private veteran, donor, or staff information. Use an HTTPS image URL or an existing uploaded image; production uploads are not enabled.
          </AlertDescription>
        </Alert>
      ) : (
        <Alert role="note" className="border-border bg-card">
          <AlertTitle>Preview-only editor</AlertTitle>
          <AlertDescription>Form changes stay in this browser and cannot create a GitHub pull request. Production submissions are enabled only on the live site.</AlertDescription>
        </Alert>
      )}

      {feedback && (
        <Alert role={feedback.kind === 'error' ? 'alert' : 'status'} variant={feedback.kind === 'error' ? 'destructive' : 'default'}>
          <AlertTitle>{feedback.kind === 'error' ? 'Could not submit the post' : 'Pull request created'}</AlertTitle>
          <AlertDescription>
            {feedback.message}
            {feedback.pullRequestUrl && feedback.pullRequestNumber ? (
              <span className="mt-2 block">
                <Link href={feedback.pullRequestUrl} target="_blank" rel="noreferrer" className="font-semibold text-primary underline underline-offset-4">
                  Review pull request #{feedback.pullRequestNumber}
                </Link>
              </span>
            ) : null}
          </AlertDescription>
        </Alert>
      )}

      <form onSubmit={submit} className="flex flex-col gap-6" aria-busy={submitting}>
        <FieldSet className="border border-border bg-card p-5 sm:p-6">
          <FieldLegend variant="label">Post details</FieldLegend>
          <FieldDescription>Prepare the metadata and Markdown body for a reviewable GitHub pull request.</FieldDescription>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="news-slug">URL slug</FieldLabel>
              <input id="news-slug" className={controlClassName} value={slug} onChange={(event) => setSlug(event.target.value)} readOnly={mode === 'update'} required maxLength={80} pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="community-update" />
              <FieldDescription>Use lowercase letters, numbers, and hyphens. The slug is fixed when editing an existing post.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="news-title">Title</FieldLabel>
              <input id="news-title" className={controlClassName} value={content.title} onChange={(event) => setField('title', event.target.value)} required maxLength={160} />
            </Field>
            <Field>
              <FieldLabel htmlFor="news-description">Description</FieldLabel>
              <textarea id="news-description" className={`${controlClassName} min-h-20 resize-y`} value={content.description ?? ''} onChange={(event) => setField('description', event.target.value || undefined)} maxLength={400} />
              <FieldDescription>Short summary shown in News & Updates previews.</FieldDescription>
            </Field>
            <div className="flex flex-col gap-4 sm:flex-row">
              <Field className="flex-1">
                <FieldLabel htmlFor="news-date">Publication date</FieldLabel>
                <input id="news-date" type="date" className={controlClassName} value={content.date ?? ''} onChange={(event) => setField('date', event.target.value || undefined)} />
              </Field>
              <Field className="flex-1">
                <FieldLabel htmlFor="news-status">Site visibility after merge</FieldLabel>
                <select id="news-status" className={controlClassName} value={content.status} onChange={(event) => setField('status', event.target.value as NewsEditorContent['status'])}>
                  <option value="draft">Draft</option>
                  <option value="published">Published</option>
                </select>
              </Field>
            </div>
            <div className="flex flex-col gap-4 sm:flex-row">
              <Field className="flex-1">
                <FieldLabel htmlFor="news-category">Category</FieldLabel>
                <select id="news-category" className={controlClassName} value={content.category} onChange={(event) => setField('category', event.target.value as NewsEditorContent['category'])}>
                  {categories.map((category) => <option key={category} value={category}>{category}</option>)}
                </select>
              </Field>
              <Field className="flex-1">
                <FieldLabel htmlFor="news-author">Author</FieldLabel>
                <input id="news-author" className={controlClassName} value={content.author} onChange={(event) => setField('author', event.target.value)} required maxLength={100} />
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="news-tags">Tags</FieldLabel>
              <input id="news-tags" className={controlClassName} value={tagsText} onChange={(event) => setTagsText(event.target.value)} placeholder="community, resources" />
              <FieldDescription>Separate tags with commas, up to 12 tags.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="news-image">Image URL</FieldLabel>
              <input id="news-image" className={controlClassName} value={content.image ?? ''} onChange={(event) => setField('image', event.target.value || undefined)} maxLength={2048} placeholder="https://example.org/image.jpg" />
              <FieldDescription>Use an HTTPS URL or an existing `/v0-cms/` asset.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="news-image-alt">Image description</FieldLabel>
              <input id="news-image-alt" className={controlClassName} value={content.imageAlt ?? ''} onChange={(event) => setField('imageAlt', event.target.value || undefined)} maxLength={240} />
            </Field>
            <Field>
              <FieldLabel htmlFor="news-links">Related links</FieldLabel>
              <textarea id="news-links" className={`${controlClassName} min-h-24 resize-y`} value={relatedLinksText} onChange={(event) => setRelatedLinksText(event.target.value)} placeholder={'VA resources | https://www.va.gov/\nGet help | https://www.shepherdsnotsheep.org/get-help'} />
              <FieldDescription>One link per line, formatted as label | HTTPS URL.</FieldDescription>
            </Field>
            <Field orientation="horizontal">
              <input id="news-featured" type="checkbox" className="size-4 accent-primary" checked={content.featured} onChange={(event) => setField('featured', event.target.checked)} />
              <FieldLabel htmlFor="news-featured">Feature this post on the News & Updates page</FieldLabel>
            </Field>
          </FieldGroup>
        </FieldSet>

        <FieldSet className="border border-border bg-card p-5 sm:p-6">
          <FieldLegend variant="label">Markdown body</FieldLegend>
          <FieldDescription>Write the public article in Markdown. The site sanitizes rendered content, but keep source links and claims factual.</FieldDescription>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="news-body">Article text</FieldLabel>
              <textarea id="news-body" className={`${controlClassName} min-h-72 resize-y leading-relaxed`} value={body} onChange={(event) => setBody(event.target.value)} required maxLength={50_000} placeholder={'## A clear update\n\nWrite the article here. Use Markdown for headings, lists, and links.'} />
              <FieldDescription>At most 50,000 characters. This creates a GitHub pull request; it does not publish directly.</FieldDescription>
            </Field>
          </FieldGroup>
        </FieldSet>

        <Button type="submit" size="lg" className="self-start" disabled={submitting || !submissionEnabled}>
          {submitting ? 'Creating pull request…' : !submissionEnabled ? 'Production only' : mode === 'update' ? 'Submit update for review' : 'Submit post for review'}
        </Button>
      </form>
    </div>
  )
}
