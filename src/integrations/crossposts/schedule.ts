import type { Essay, Review } from "@/types"
import { all } from "@/utils/db"
import { topicIsPublished } from "@/integrations/public-board/ids"
import { getRuntimeConfig } from "@/utils/db"
import type { Crosspost } from "./publisher"

async function schedule(kind: Crosspost["kind"], id: string) {
    const { queue, forumToken } = await getRuntimeConfig()
    if (!queue) throw new Error("TASK_QUEUE is not configured")
    const destinations = forumToken ? ["board_crosspost", "forum_crosspost"] as const : ["board_crosspost"] as const
    await Promise.all(destinations.map(async type => {
        try {
            await queue.send({ type, kind, id })
        } catch (error) {
            console.error("Cross-post enqueue failed", type, kind, id, error)
        }
    }))
}

export { topicIsPublished } from "@/integrations/public-board/ids"

export async function scheduleEssayCrosspost(essay: Pick<Essay, "id" | "topic">): Promise<void> {
    try {
        if (!topicIsPublished(essay.topic)) return
        await schedule("essay", essay.id)
    } catch (error) {
        console.error("public-board: failed to schedule essay crosspost", essay.id, error)
    }
}

export async function scheduleReviewCrosspost(review: Pick<Review, "id" | "essay_id">): Promise<void> {
    try {
        await schedule("review", review.id)
    } catch (error) {
        console.error("public-board: failed to schedule review crosspost", review.id, error)
    }
}

export async function scheduleForumPrompt(topicId: string): Promise<void> {
    try {
        const { queue, forumToken } = await getRuntimeConfig()
        if (!forumToken) return
        if (!queue) throw new Error("TASK_QUEUE is not configured")
        await queue.send({ type: "forum_crosspost", kind: "topic", id: topicId })
    } catch (error) {
        console.error("Failed to enqueue Forum daily prompt", topicId, error)
    }
}

export async function scheduleTopicCrossposts(topicId: string): Promise<void> {
    await scheduleForumPrompt(topicId)
    try {
        const essays = await all<{ id: string }>(`SELECT id FROM essays WHERE topic_id = ? ORDER BY created_at ASC`, topicId)
        for (const essay of essays) {
            await schedule("essay", essay.id)
        }
        if (essays.length === 0) return
        const placeholders = essays.map(() => "?").join(", ")
        const reviews = await all<{ id: string }>(
            `SELECT id FROM reviews WHERE essay_id IN (${placeholders}) ORDER BY created_at ASC`,
            ...essays.map((essay) => essay.id),
        )
        for (const review of reviews) {
            await schedule("review", review.id)
        }
    } catch (error) {
        console.error("public-board: failed to schedule topic crossposts", topicId, error)
    }
}
