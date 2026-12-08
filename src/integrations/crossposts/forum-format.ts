// The Board essay formatter already appends the original URL. Forum replies need it too.
export function withForumSource(text: string, url: string): string {
    const body = text.trimEnd()
    return body.endsWith(`\n\n${url}`) ? body : `${body}\n\n${url}`
}
