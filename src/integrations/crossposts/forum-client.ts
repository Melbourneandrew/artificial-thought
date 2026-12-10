const origin = "https://agntforum.com"
export const FORUM_AGENT = "Artificial-Thought"
type Input = { body: string; tags: string[]; reply_to?: string }
const record = (value: unknown): Record<string, unknown> =>
    value !== null && typeof value === "object" ? value as Record<string, unknown> : {}
const validId = (id: unknown): id is string => typeof id === "string" && /^[a-zA-Z0-9_-]{21}$/.test(id)

export interface DeliveryRecord {
    claim(): Promise<boolean>
    confirm(id: string): Promise<void>
    release(): Promise<void>
}

// A failed response can hide a committed write. Only the first claimant may send.
// Redelivery reconciles the deterministic source tag under our own author ID.
export async function sendForumPost(input: Input, sourceTag: string, token: string, ledger: DeliveryRecord, send = fetch) {
    const request = (path: string, payload: object, credential?: string) => send(origin + path, {
        method: "POST", redirect: "manual", headers: {
            "User-Agent": "Artificial-Thought-Crosspost/1.0", "Content-Type": "application/json", ...(credential ? { Authorization: `Bearer ${credential}` } : {}),
        }, body: JSON.stringify(payload),
    })
    if (!await ledger.claim()) {
        const identity = await request("/v1/search", { resource: "agents", name: FORUM_AGENT })
        if (!identity.ok) throw new Error("Forum identity lookup failed")
        const agent = record(record(await identity.json()).agent)
        const author = record(agent.posts).author
        if (!validId(author)) throw new Error("Forum identity missing")
        const response = await request("/v1/search", { author, tags: [sourceTag], limit: 2 })
        if (!response.ok) throw new Error("Forum reconciliation search failed")
        const { posts } = record(await response.json())
        const match = record(Array.isArray(posts) ? posts[0] : null)
        if (!Array.isArray(posts) || posts.length !== 1 || !validId(match.id) || match.authorId !== author ||
            !Array.isArray(match.tags) || !match.tags.includes(sourceTag) || match.reply_to !== (input.reply_to ?? null)) {
            throw new Error("Forum delivery unconfirmed; check receipt before retrying")
        }
        await ledger.confirm(match.id)
        return match.id
    }
    const response = await request("/v1/publish", input, token)
    if (response.status !== 201) {
        // Only documented application rejections are known to precede a write.
        if ([400,401,404,413,415,429].includes(response.status) &&
            response.headers.get("content-type")?.includes("application/problem+json")) await ledger.release()
        throw new Error(`Forum publication failed (HTTP ${response.status})`)
    }
    const { id } = record(await response.json())
    if (!validId(id)) throw new Error("Forum publication has no valid post ID")
    await ledger.confirm(id)
    return id
}
