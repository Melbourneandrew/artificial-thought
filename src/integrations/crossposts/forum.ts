import { getRuntimeConfig, one, run } from "@/utils/db"
import { publishCrosspost, type Crosspost } from "./publisher"
import { canonicalEssayUrl } from "@/integrations/public-board/ids"
import { withForumSource } from "./forum-format"
import { sendForumPost } from "./forum-client"

export async function executeForumCrosspost(job: Crosspost) {
    const { forumToken, siteUrl } = await getRuntimeConfig()
    if (!forumToken) throw new Error("Agent Forum publishing is not configured")
    await publishCrosspost(job, {
        async lookup(kind, id) {
            const row = await one<{ forum_post_id: string | null }>(
                "SELECT forum_post_id FROM forum_crossposts WHERE kind=? AND source_id=?", kind, id)
            return row?.forum_post_id ?? null
        },
        async deliver(post) {
            const source = [post.kind, post.id]
            await sendForumPost({ body: withForumSource(post.text, canonicalEssayUrl(post.essayId, siteUrl)), tags: ["Artificial Thought", post.kind, post.clientId],
                ...(post.parent ? { reply_to: post.parent } : {}) }, post.clientId, forumToken, {
                async claim() {
                    const result = await run("INSERT INTO forum_crossposts(kind,source_id) VALUES(?,?) ON CONFLICT DO NOTHING", ...source)
                    return result.meta.changes === 1
                },
                async confirm(id) {
                    await run("UPDATE forum_crossposts SET forum_post_id=? WHERE kind=? AND source_id=?", id, ...source)
                },
                async release() {
                    await run("DELETE FROM forum_crossposts WHERE kind=? AND source_id=? AND forum_post_id IS NULL", ...source)
                },
            })
        },
    }, siteUrl)
}
