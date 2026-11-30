import { Hono } from "hono";
import { requireAuth } from "../lib/middleware/require-auth";
import { getDB } from "../db/client";
import { card, feedback } from '../db/schema'
import { eq, desc, sql } from "drizzle-orm";

const feedbackApi = new Hono<{ Bindings: { DB: D1Database; JWT_SECRET: string; CF_PROJECT_NAME: string; CF_ACCOUNT_ID: string; CF_API_TOKEN: string; UPLOADTHING_SECRET: string; VERCEL_TOKEN: string; } }>();
feedbackApi.get('/get-all', requireAuth, async (c) => {
    try {
        const db = getDB(c.env.DB);
        const slug = c.req.query('slug');
        const page = Number(c.req.query('page')) || 1;
        const limit = Number(c.req.query('limit')) || 10;
        const offset = (page - 1) * limit;

        if (!slug) return c.json({ error: "Slug required" }, 400);

        // 1. Resolve slug to Card ID
        const cardData = await db
            .select({ id: card.id })
            .from(card)
            .where(eq(card.slug, slug))
            .get();

        if (!cardData) return c.json({ error: "Card not found" }, 404);

        // 2. Get total count for metadata
        const totalResult = await db
            .select({ count: sql`count(*)` })
            .from(feedback)
            .where(eq(feedback.cardId, cardData.id))
            .get();

        const totalItems = Number(totalResult?.count ?? 0);

        // 3. Fetch paginated feedback
        const feedbacks = await db
            .select()
            .from(feedback)
            .where(eq(feedback.cardId, cardData.id))
            .limit(limit)
            .offset(offset)
            .orderBy(desc(feedback.createdAt));

        return c.json({
            data: feedbacks,
            meta: {
                totalItems,
                totalPages: Math.ceil(totalItems / limit),
                currentPage: page
            }
        });
    } catch (error) {
        console.error(error);
        return c.json({ error: "Internal server error" }, 500);
    }
});


feedbackApi.delete('/delete/:id', requireAuth, async (c) => {
    try {
        const db = getDB(c.env.DB);
        const id = c.req.param('id');

        if (!id) return c.json({ error: "ID required" }, 400);

        await db.delete(feedback).where(eq(feedback.id, Number(id)));

        return c.json({ success: true, message: "Feedback deleted" });
    } catch (error) {
        return c.json({ error: "Delete failed" }, 500);
    }
});

feedbackApi.post('/create-one/:slug', async (c) => {
    try {
        const db = getDB(c.env.DB);
        const { details } = await c.req.json();

        const slug = c.req.param('slug');
        if (!slug) return c.json({ error: "Slug required" }, 400);

        // 1. Resolve slug to Card ID
        const [cardData] = await db
            .select({ id: card.id })
            .from(card)
            .where(eq(card.slug, slug))

        if (!cardData) return c.json({ error: "Card not found" }, 404);

        const [newRecord] = await db.insert(feedback).values({
            cardId: Number(cardData.id),
            details: details, // Ensure your schema handles this as a JSON string or object
            createdAt: Date.now(),
        }).returning({ id: feedback.id });

        return c.json({ success: true, id: newRecord.id }, 201);
    } catch (error) {
        console.error(error);
        return c.json({ error: "Failed to submit feedback" }, 500);
    }
});

export default feedbackApi;