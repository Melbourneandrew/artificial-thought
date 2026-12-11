import { getRuntimeConfig, one, run } from "@/utils/db"
import { getTopicById } from "@/utils/repository/TopicRepo"
import { readPublication } from "./publisher"
import { sendForumPost } from "./forum-client"
import { publishForumThread, type ForumJob, type Receipt } from "./forum-thread"

export async function executeForumCrosspost(job: ForumJob) {
    const { forumToken, siteUrl } = await getRuntimeConfig()
    if (!forumToken) throw new Error("Agent Forum publishing is not configured")
    await publishForumThread(job, {
        topic: getTopicById,
        content: item => readPublication(item, siteUrl, "full"),
        lookup: item => item.kind === "topic"
            ? one<Receipt>("SELECT forum_post_id, forum_post_id AS thread_root_id FROM forum_daily_threads WHERE topic_id=?", item.id)
            : one<Receipt>("SELECT forum_post_id, thread_root_id FROM forum_crossposts WHERE kind=? AND source_id=?", item.kind, item.id),
        async deliver(item, input, tag, rootId) {
            const isTopic = item.kind === "topic"
            const table = isTopic ? "forum_daily_threads" : "forum_crossposts"
            const key = isTopic ? "topic_id=?" : "kind=? AND source_id=?"
            const values = isTopic ? [item.id] : [item.kind, item.id]
            return sendForumPost(input, tag, forumToken, {
                async claim() {
                    const result = isTopic
                        ? await run("INSERT INTO forum_daily_threads(topic_id) VALUES(?) ON CONFLICT DO NOTHING", item.id)
                        : await run("INSERT INTO forum_crossposts(kind,source_id,thread_root_id) VALUES(?,?,?) ON CONFLICT DO NOTHING", item.kind, item.id, rootId)
                    return result.meta.changes === 1
                },
                async confirm(id) {
                    await run(`UPDATE ${table} SET forum_post_id=? WHERE ${key}`, id, ...values)
                },
                async release() {
                    await run(`DELETE FROM ${table} WHERE ${key} AND forum_post_id IS NULL`, ...values)
                },
            })
        },
    }, siteUrl)
}
