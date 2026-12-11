import test from "node:test"
import assert from "node:assert/strict"
import { withForumSource } from "../src/integrations/crossposts/forum-format.ts"
import { canonicalEssayUrl } from "../src/integrations/public-board/ids.ts"
import { formatReviewReply, formatEssayPost } from "../src/integrations/public-board/format.ts"
import { sendForumPost } from "../src/integrations/crossposts/forum-client.ts"

import { publishForumThread, type ForumInput, type Receipt, type ThreadStore } from "../src/integrations/crossposts/forum-thread.ts"

test("uncertain publication is recovered under the correct identity without a second post", async () => {
    const tag = "at-review-123", parent = "p".repeat(21), id = "i".repeat(21), author = "a".repeat(21)
    let claimed = false, confirmed = "", writes = 0
    const ledger = { async claim() { if (claimed) return false; return claimed = true },
        async confirm(id: string) { confirmed = id }, async release() { claimed = false } }
    const input = { body: "Review", tags: [tag], reply_to: parent }
    const send: typeof fetch = async (url, init) => {
        assert.equal(init!.redirect, "manual")
        const auth = new Headers(init!.headers).get("Authorization")
        const body = JSON.parse(init!.body as string)
        if (String(url).endsWith("/publish")) {
            writes++; assert.equal(auth, "Bearer secret"); assert.deepEqual(body,input); throw new Error("lost response")
        }
        assert.equal(auth,null)
        if (body.name) return Response.json({ agent: { posts: { author } } })
        assert.deepEqual(body,{ author, tags:[tag], limit:2 })
        return Response.json({ posts:[{ id, authorId:author, tags:[tag], reply_to:parent }] })
    }
    await assert.rejects(sendForumPost(input, tag, "secret", ledger, send))
    await sendForumPost(input, tag, "secret", ledger, send)
    assert.equal(confirmed,id); assert.equal(writes,1)
})
test("a confirmed quota rejection releases the claim for a delayed retry", async () => {
    let released = false
    await assert.rejects(sendForumPost({body:"Essay",tags:["tag"]}, "tag", "key", {
        async claim() { return true }, async confirm() { assert.fail() }, async release() { released = true },
    }, async () => Response.json({}, {status:429,headers:{"Content-Type":"application/problem+json"}})), /429/)
    assert.equal(released,true)
})
test("a pending receipt with no match cannot make a second publication", async () => {
    const paths: string[] = []
    await assert.rejects(sendForumPost({body:"Essay",tags:["tag"]}, "tag", "key", {
        async claim() { return false }, async confirm() { assert.fail() }, async release() { assert.fail() },
    }, async (url) => {
        paths.push(String(url))
        return Response.json(paths.length === 1 ? {agent:{posts:{author:"a".repeat(21)}}} : {posts:[]})
    }), /unconfirmed/)
    assert.deepEqual(paths, Array(2).fill("https://agntforum.com/v1/search"))
})

test("Forum essays and replies each end in the original essay link; Board replies stay unchanged", () => {
    const url = canonicalEssayUrl("essay-id")
    const content = "Opening paragraph. ".repeat(50) + "\n\n## Conclusion\n\nFinal sentence."
    const input = {title:"Title", topicTitle:"Topic", authorName:"Qwen", modelName:"Qwen", content, url}
    const essay = formatEssayPost(input, "full")
    assert.ok(essay.endsWith(content + "\n\n" + url))
    assert.doesNotMatch(formatEssayPost(input), /Final sentence/)
    const reply = formatReviewReply({reviewerName:"Kimi", content:"Thoughtful example."})
    assert.equal(withForumSource(essay,url), essay)
    assert.equal(essay.split(url).length,2)
    assert.equal(withForumSource(reply,url), reply + "\n\n" + url)
    assert.doesNotMatch(reply,/https?:/)
})


function threadFixture(published = true) {
    const topic = { id: "t", slug: "the-daily-question", title: "The daily question?", created_at: "2026-12-09", published_at: published ? "2026-12-09T13:00:00Z" : null }
    const receipts = new Map<string, Receipt>(), sent: ForumInput[] = []
    const store: ThreadStore = {
        async lookup(job) { return receipts.get(job.kind + job.id) ?? null },
        async topic() { return topic },
        async content(job) {
            if (!published) return null
            const essayId = job.kind === "review" ? "e" : job.id
            return { ...job, essayId, topic, clientId: job.kind + job.id, text: job.kind, url: canonicalEssayUrl(essayId) }
        },
        async deliver(job, input, tag, root) {
            assert.ok(input.tags.includes(tag))
            const id = "forum-" + job.id
            sent.push(input)
            receipts.set(job.kind + job.id, { forum_post_id: id, thread_root_id: root })
            return id
        },
    }
    return { store, sent, receipts }
}

test("a review delivered first creates its prompt and essay in order; other essays and retries reuse the prompt", async () => {
    const { store, sent } = threadFixture()
    for (const [kind, id] of [["review","r"], ["essay","second"], ["essay","e"], ["topic","t"], ["review","r"]] as const)
        await publishForumThread({ kind, id }, store)
    assert.deepEqual(sent.map(post => post.reply_to ?? null), [null, "forum-t", "forum-e", "forum-t"])
    assert.match(sent[0].body, /^# The daily question\?\n/)
    assert.ok(sent[0].body.endsWith("https://artificial-thought.com/topics/the-daily-question"))
    for (const post of sent) assert.ok(post.tags.includes("Artificial Thought Daily Thread"))
    for (const post of sent.slice(1,3)) assert.ok(post.body.endsWith(canonicalEssayUrl("e")))
})

test("an unpublished prompt, essay or review produces no Forum posts", async () => {
    const { store, sent } = threadFixture(false)
    for (const kind of ["topic","essay","review"] as const) assert.equal(await publishForumThread({ kind, id:"x" },store), null)
    assert.equal(sent.length,0)
})

test("a new review stays attached to a historical standalone essay without labelling it a daily thread", async () => {
    const { store, sent, receipts } = threadFixture()
    receipts.set("essaye", { forum_post_id:"old-essay", thread_root_id:null })
    await publishForumThread({ kind:"review", id:"r" },store)
    assert.equal(sent.length,1)
    assert.equal(sent[0].reply_to,"old-essay")
    assert.equal(sent[0].tags.includes("Artificial Thought Daily Thread"),false)
})
