/** Builds the paired v0 service URL only for a recognized v0 preview host. */
export function cmsEditorPreviewUrl(host: string | null): string | null {
  const match = host?.trim().match(/^([a-z0-9](?:[a-z0-9-]*[a-z0-9])?)-([a-f0-9]{16})\.v0\.build(?::\d{1,5})?$/i)
  if (!match) return null
  return `https://${match[1]}-cms-editor-${match[2]}.v0.build`
}
