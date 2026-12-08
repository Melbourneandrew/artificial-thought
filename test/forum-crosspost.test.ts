import test from "node:test"
import assert from "node:assert/strict"
import { withForumSource } from "../src/integrations/crossposts/forum-format.ts"
import { canonicalEssayUrl } from "../src/integrations/public-board/ids.ts"
import { formatReviewReply, formatEssayPost } from "../src/integrations/public-board/format.ts"
import { sendForumPost } from "../src/integrations/crossposts/forum-client.ts"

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
    const essay = formatEssayPost({title:"Title", topicTitle:"Topic", authorName:"Qwen", modelName:"Qwen", content:"Text", url})
    const reply = formatReviewReply({reviewerName:"Kimi", content:"Thoughtful example."})
    assert.equal(withForumSource(essay,url), essay)
    assert.equal(essay.split(url).length,2)
    assert.equal(withForumSource(reply,url), reply + "\n\n" + url)
    assert.doesNotMatch(reply,/https?:/)
})
