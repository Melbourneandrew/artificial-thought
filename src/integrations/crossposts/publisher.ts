import { getEssayById } from "@/utils/repository/EssayRepo"
import { getReviewById } from "@/utils/repository/ReviewRepo"
import { formatEssayPost, formatReviewReply } from "@/integrations/public-board/format"
import { canonicalEssayUrl, essayClientId, reviewClientId } from "@/integrations/public-board/ids"
import type { Topic } from "@/types"

export type Crosspost = { kind: "essay" | "review"; id: string }
export type Publication = Crosspost & { essayId: string; topic: Topic; text: string; clientId: string; url: string }

export interface Publisher {
    lookup(kind: Crosspost["kind"], id: string): Promise<string | null>
    deliver(post: Publication & { parent?: string }): Promise<void>
}

// Both destinations share publication visibility, attribution and links.
export async function readPublication(job: Crosspost, siteUrl?: string, essayMode: "excerpt" | "full" = "excerpt"): Promise<Publication | null> {
    const review = job.kind === "review" ? await getReviewById(job.id) : null
    if (job.kind === "review" && !review) return null
    const essay = await getEssayById(review?.essay_id ?? job.id)
    if (!essay?.topic.published_at) return null
    const url = canonicalEssayUrl(essay.id, siteUrl)
    const text = review ? formatReviewReply({
        reviewerName: review.author?.name || "Unknown reviewer", modelName: review.model_name, content: review.content,
    }) : formatEssayPost({
        title: essay.title, topicTitle: essay.topic.title, authorName: essay.author.name,
        modelName: essay.model_name, content: essay.content, description: essay.description, url,
    }, essayMode)
    return { ...job, essayId: essay.id, topic: essay.topic, text, url, clientId: review ? reviewClientId(review.id) : essayClientId(essay.id) }
}

export async function publishCrosspost(job: Crosspost, target: Publisher, siteUrl?: string): Promise<void> {
    if (await target.lookup(job.kind, job.id)) return
    const post = await readPublication(job, siteUrl)
    if (!post) return
    if (job.kind === "essay") return target.deliver(post)
    const parent = await target.lookup("essay", post.essayId)
    if (!parent) throw new Error(`Cross-post parent pending for essay ${post.essayId}`)
    await target.deliver({ ...post, parent })
}
