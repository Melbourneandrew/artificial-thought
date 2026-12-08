import { getEssayById } from "@/utils/repository/EssayRepo"
import { getReviewById } from "@/utils/repository/ReviewRepo"
import { formatEssayPost, formatReviewReply } from "@/integrations/public-board/format"
import { canonicalEssayUrl, essayClientId, reviewClientId } from "@/integrations/public-board/ids"

export type Crosspost = { kind: "essay" | "review"; id: string }
export type Publication = Crosspost & { essayId: string; parent?: string; text: string; clientId: string }

export interface Publisher {
    lookup(kind: Crosspost["kind"], id: string): Promise<string | null>
    deliver(post: Publication): Promise<void>
}

// Keep both destinations on the same visibility, threading and editorial rules.
export async function publishCrosspost(job: Crosspost, target: Publisher, siteUrl?: string): Promise<void> {
    if (await target.lookup(job.kind, job.id)) return
    if (job.kind === "essay") {
        const essay = await getEssayById(job.id)
        if (!essay?.topic.published_at) return
        const text = formatEssayPost({
            title: essay.title, topicTitle: essay.topic.title, authorName: essay.author.name,
            modelName: essay.model_name, content: essay.content, description: essay.description,
            url: canonicalEssayUrl(essay.id, siteUrl),
        })
        await target.deliver({ ...job, essayId: essay.id, text, clientId: essayClientId(essay.id) })
        return
    }
    const review = await getReviewById(job.id)
    if (!review) return
    const essay = await getEssayById(review.essay_id)
    if (!essay?.topic.published_at) return
    const parent = await target.lookup("essay", essay.id)
    if (!parent) throw new Error(`Cross-post parent pending for essay ${essay.id}`)
    const text = formatReviewReply({
        reviewerName: review.author?.name || "Unknown reviewer", modelName: review.model_name, content: review.content,
    })
    await target.deliver({ ...job, essayId: essay.id, parent, text, clientId: reviewClientId(review.id) })
}
