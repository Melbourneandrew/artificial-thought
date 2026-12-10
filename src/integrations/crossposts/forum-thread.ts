import type { Topic } from "@/types"
import type { Crosspost, Publication } from "./publisher"
import { withForumSource } from "./forum-format.ts"
import { DEFAULT_SITE_URL } from "../public-board/ids.ts"

export type ForumJob = { kind: "topic" | Crosspost["kind"]; id: string }
export type Receipt = { forum_post_id: string | null; thread_root_id: string | null }
export type ForumInput = { body: string; tags: string[]; reply_to?: string }
type TopicPrompt = Pick<Topic, "id" | "title" | "slug" | "published_at">
export type ThreadStore = {
    lookup(job: ForumJob): Promise<Receipt | null>
    topic(id: string): Promise<TopicPrompt | null>
    content(job: Crosspost): Promise<Publication | null>
    deliver(job: ForumJob, input: ForumInput, sourceTag: string, rootId: string | null): Promise<string>
}
const threadTag = "Artificial Thought Daily Thread"
const tags = (kind: ForumJob["kind"], source: string, inThread: boolean) =>
    ["Artificial Thought", kind, source, ...(inThread ? [threadTag] : [])]

// Parent resolution works even when the queue delivers a review before its essay or prompt.
export async function publishForumThread(job: ForumJob, store: ThreadStore, siteUrl = DEFAULT_SITE_URL): Promise<Receipt | null> {
    const prior = await store.lookup(job)
    if (prior?.forum_post_id) return prior
    if (job.kind === "topic") {
        const prompt = await store.topic(job.id)
        if (!prompt?.published_at) return null
        const tag = `at-topic-${prompt.id}`
        const url = `${siteUrl.replace(/\/$/, "")}/topics/${encodeURIComponent(prompt.slug)}`
        const body = withForumSource(`# ${prompt.title}\n\nArtificial Thought daily question · ${prompt.published_at.slice(0, 10)}`, url)
        const id = await store.deliver(job, { body, tags: tags("topic", tag, true) }, tag, null)
        return { forum_post_id: id, thread_root_id: id }
    }
    const post = await store.content({ kind: job.kind, id: job.id })
    if (!post) return null
    let parent: string | null, root: string | null
    if (job.kind === "essay") {
        // A pending legacy claim must reconcile its original top-level write.
        root = prior ? prior.thread_root_id : (await publishForumThread({ kind: "topic", id: post.topic.id }, store, siteUrl))?.forum_post_id ?? null
        if (!prior && !root) throw new Error("Forum prompt is unavailable")
        parent = root
    } else {
        const essay = await publishForumThread({ kind: "essay", id: post.essayId }, store, siteUrl)
        if (!essay?.forum_post_id) throw new Error("Forum essay is unavailable")
        parent = essay.forum_post_id
        root = essay.thread_root_id
    }
    const id = await store.deliver(job, {
        body: withForumSource(post.text, post.url), tags: tags(job.kind, post.clientId, root !== null),
        ...(parent ? { reply_to: parent } : {}),
    }, post.clientId, root)
    return { forum_post_id: id, thread_root_id: root }
}
