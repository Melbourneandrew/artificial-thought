import type { BoardCrosspostMessage } from "@/utils/bindings"
import { BoardApiError, createBoardClient } from "@/integrations/public-board/client"
import { getBoardRuntimeConfig } from "@/integrations/public-board/config"
import { getEssayCrosspost, getReviewCrosspost, saveEssayCrosspost, saveReviewCrosspost } from "./repo"
import { publishCrosspost } from "@/integrations/crossposts/publisher"

export async function executeBoardCrosspost(message: BoardCrosspostMessage): Promise<void> {
    const config = await getBoardRuntimeConfig()
    if (!config) return
    const api = createBoardClient(config)
    try {
        await publishCrosspost(message, {
            async lookup(kind, id) {
                const record = await (kind === "essay" ? getEssayCrosspost : getReviewCrosspost)(id)
                return record?.board_message_id ?? null
            },
            async deliver(post) {
                if (post.parent) {
                    const result = await api.reply(post.parent, post.text, post.clientId)
                    await saveReviewCrosspost(post.id, post.essayId, result.id, post.clientId)
                } else {
                    const result = await api.post(config.channel, post.text, post.clientId)
                    await saveEssayCrosspost(post.id, result.id, post.clientId)
                }
            },
        }, config.siteUrl)
    } catch (error) {
        if (!(error instanceof BoardApiError) || error.retryable) throw error
        console.error("public-board: rejected", message.kind, message.id, error.status)
    }
}
