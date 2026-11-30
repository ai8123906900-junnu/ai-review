// app/api/admin/cards/route.ts
import { Hono } from 'hono'
import { eq, desc, count, gt, lt, and, sql, or, ilike } from 'drizzle-orm'
import { getDB } from '../db/client';
import { user, platformData, plans, card } from '../db/schema';

const adminApi = new Hono<{ Bindings: { DB: D1Database; JWT_SECRET: string } }>();

adminApi.get('/all-cards', async (c) => {
  try {
    const db = getDB(c.env.DB)

    // Query params
    const page = Number(c.req.query('page') ?? 1)
    const limit = Number(c.req.query('limit') ?? 5) // Changed to 5 as per frontend
    const offset = (page - 1) * limit

    /* ---------------- COUNT QUERY ---------------- */
    const totalCountResult = await db
      .select({ count: sql<number>`count(*)` })
      .from(card)

    const totalItems = totalCountResult[0]?.count ?? 0
    const totalPages = Math.ceil(totalItems / limit)

    /* ---------------- MAIN QUERY ---------------- */
    const cards = await db
      .select({
        id: card.id,
        owner: card.owner,
        slug: card.slug,
        createdAt: card.createdAt,
        user: {
          id: user.id,
          email: user.email
        },
        membershipType: card.membershipType,
        expiryDate: card.expiryDate
      })
      .from(card)
      .leftJoin(user, eq(card.owner, user.id))
      .orderBy(desc(card.createdAt))
      .limit(limit)
      .offset(offset)

    return c.json(
      {
        cards,
        pagination: {
          currentPage: page,
          totalPages,
          totalItems,
          hasNextPage: page < totalPages,
          hasPrevPage: page > 1,
          limit
        }
      },
      200
    )
  } catch (error) {
    console.error('Error fetching cards:', error)
    return c.json({ error: 'Internal server error' }, 500)
  }
})


// PUT /api/admin/cards/:cardId/membership - Update membership for a card
adminApi.put('/cards/:cardId/membership', async (c) => {
  try {
    const cardId = parseInt(c.req.param('cardId'))
    const { membershipType, expiryDate } = await c.req.json()

    if (!cardId ||!membershipType || !expiryDate) {
      return c.json({ error: 'Missing required fields' }, 400)
    }

    const db = getDB(c.env.DB)

       await db
        .update(card)
        .set({
          membershipType: membershipType,
          expiryDate: expiryDate,
        })
        .where(eq(card.id, cardId))

   

    return c.json({ success: true, message: 'Membership updated successfully' }, 200)
  } catch (error) {
    console.error('Error updating membership:', error)
    return c.json({ error: 'Internal server error' }, 500)
  }
})


adminApi.get('/platform-data', async (c) => {
  try {
    const db = getDB(c.env.DB)

    const data = await db
      .select()
      .from(platformData)
      .limit(1)

    // If no data exists, return default structure
    if (data.length === 0) {
      const defaultData = {
        id: 0,
        paymentType: "whatsapp" as const,
        whatsapp: "",
        adminEmail: "",
        razorpayKeyId: "",
        razorpayKeySecret: "",
      }
      return c.json(defaultData, 200)
    }

    return c.json(data[0], 200)
  } catch (error) {
    console.error('Error fetching platform data:', error)
    return c.json({ error: 'Internal server error' }, 500)
  }
})

// PUT /api/admin/platform-data - Update platform data
adminApi.put('/platform-data', async (c) => {
  try {
    const updateData = await c.req.json()

    const db = getDB(c.env.DB)

    // Check if data exists
    const existingData = await db
      .select()
      .from(platformData)
      .limit(1)

    let result;

    if (existingData.length > 0) {
      // Update existing data
      result = await db
        .update(platformData)
        .set({
          paymentType: updateData.paymentType,
          whatsapp: updateData.whatsapp,
          adminEmail: updateData.adminEmail,
          razorpayKeyId: updateData.razorpayKeyId,
          razorpayKeySecret: updateData.razorpayKeySecret,
        })
        .where(eq(platformData.id, existingData[0].id))
    } else {
      // Insert new data
      result = await db.insert(platformData).values({
        paymentType: updateData.paymentType,
        whatsapp: updateData.whatsapp,
        adminEmail: updateData.adminEmail,
        razorpayKeyId: updateData.razorpayKeyId,
        razorpayKeySecret: updateData.razorpayKeySecret,
      })
    }

    return c.json({ success: true, message: 'Platform data updated successfully' }, 200)
  } catch (error) {
    console.error('Error updating platform data:', error)
    return c.json({ error: 'Internal server error' }, 500)
  }
})


// GET /api/admin/plans - Get all plans
adminApi.get('/plans', async (c) => {
  try {
    const db = getDB(c.env.DB)

    const allPlans = await db
      .select()
      .from(plans)
      .orderBy(desc(plans.createdAt))

    // Parse features from JSON string to array
    const plansWithParsedFeatures = allPlans.map(plan => ({
      ...plan,
      features: plan.features ? JSON.parse(plan.features) : []
    }))

    return c.json(plansWithParsedFeatures, 200)
  } catch (error) {
    console.error('Error fetching plans:', error)
    return c.json({ error: 'Internal server error' }, 500)
  }
})

// POST /api/admin/plans - Create new plan
adminApi.post('/plans', async (c) => {
  try {
    const { name, description, price, originalPrice, type, features, cta, popular } = await c.req.json()

    if (!name || !description || price === undefined) {
      return c.json({ error: 'Missing required fields' }, 400)
    }

    const db = getDB(c.env.DB)

 await db.insert(plans).values({
      name,
      description,
      price,
      originalPrice: originalPrice || 0,
      type: type || 'monthly',
      features: JSON.stringify(features || []),
      cta: cta || 'Get Plan',
      popular: popular || false,
    })

    return c.json({ success: true, message: 'Plan created successfully' }, 201)
  } catch (error) {
    console.error('Error creating plan:', error)
    return c.json({ error: 'Internal server error' }, 500)
  }
})

// PUT /api/admin/plans/:id - Update plan
adminApi.put('/plans/:id', async (c) => {
  try {
    const planId = parseInt(c.req.param('id'))
    const { name, description, price, originalPrice, type, features, cta, popular } = await c.req.json()

    if (!planId) {
      return c.json({ error: 'Plan ID is required' }, 400)
    }

    const db = getDB(c.env.DB)

    // Check if plan exists
    const existingPlan = await db
      .select()
      .from(plans)
      .where(eq(plans.id, planId))
      .limit(1)

    if (existingPlan.length === 0) {
      return c.json({ error: 'Plan not found' }, 404)
    }

    await db
      .update(plans)
      .set({
        name,
        description,
        price,
        originalPrice: originalPrice || price,
        type: type || 'monthly',
        features: JSON.stringify(features || []),
        cta: cta || 'Get Plan',
        popular: popular || false,
      })
      .where(eq(plans.id, planId))

    return c.json({ success: true, message: 'Plan updated successfully' }, 200)
  } catch (error) {
    console.error('Error updating plan:', error)
    return c.json({ error: 'Internal server error' }, 500)
  }
})

// DELETE /api/admin/plans/:id - Delete plan
adminApi.delete('/plans/:id', async (c) => {
  try {
    const planId = parseInt(c.req.param('id'))

    if (!planId) {
      return c.json({ error: 'Plan ID is required' }, 400)
    }

    const db = getDB(c.env.DB)

    // Check if plan exists
    const existingPlan = await db
      .select()
      .from(plans)
      .where(eq(plans.id, planId))
      .limit(1)

    if (existingPlan.length === 0) {
      return c.json({ error: 'Plan not found' }, 404)
    }

    await db
      .delete(plans)
      .where(eq(plans.id, planId))

    return c.json({ success: true, message: 'Plan deleted successfully' }, 200)
  } catch (error) {
    console.error('Error deleting plan:', error)
    return c.json({ error: 'Internal server error' }, 500)
  }
})


adminApi.get('/stats', async (c) => {
  try {
    const db = getDB(c.env.DB)

    // Get total users count
    const totalUsersResult = await db
      .select({ count: count() })
      .from(user)

    const totalUsers = totalUsersResult[0]?.count || 0

    // Get total cards count
    const totalcardResult = await db
      .select({ count: count() })
      .from(card)

    const totalcards = totalcardResult[0]?.count || 0




    const stats = {
      totalUsers,
      totalcards
    }

    return c.json(stats, 200)
  } catch (error) {
    console.error('Error fetching dashboard stats:', error)
    return c.json({ error: 'Internal server error' }, 500)
  }
})
export default adminApi