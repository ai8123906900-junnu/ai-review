import { Hono } from "hono";
import { requireAuth } from "../lib/middleware/require-auth";
import { getDB } from "../db/client";
import { card, user } from '../db/schema'
import { eq } from "drizzle-orm";

const cardApi = new Hono<{ Bindings: { DB: D1Database; GROQ_API_KEY: string; } }>();

cardApi.get('/get-all', requireAuth, async (c) => {
  try {
    const authUser = c.get("user");
    const db = getDB(c.env.DB);
    const userData = await db
      .select({
        id: user.id
      })
      .from(user)
      .where(eq(user.email, authUser.email))
      .get();

    if (!userData) return c.json({ error: "Unauthorized" });

    const cards = await db.select({
      id: card.id,
      slug: card.slug,
      details: card.details
    })
      .from(card)
      .where(eq(card.owner, userData.id));

    return c.json({ cards }, 201)

  } catch (error) {
    console.error(error);
    c.json({ error: "Internal server error" }, { status: 500 });
  }
});


cardApi.post('/create-one', requireAuth, async (c) => {
  try {
    const authUser = c.get("user");
    const db = getDB(c.env.DB);

    const userData = await db
      .select({
        id: user.id
      })
      .from(user)
      .where(eq(user.email, authUser.email))
      .get();

    if (!userData) return c.json({ error: "Unauthorized" });

    const { details, slug } = await c.req.json();

    const existingCard = await db
      .select({
        slug: card.slug
      })
      .from(card)
      .where(eq(card.slug, slug));

    let newSlug = "";

    if (existingCard.length > 0) {
      const randomDigits = Math.floor(100 + Math.random() * 900);
      newSlug = `${slug}-${randomDigits}`;
    } else {
      newSlug = slug;
    }



    const expiryDate = Date.now() + 1 * 24 * 60 * 60 * 1000;

    const [newCard] = await db
      .insert(card)
      .values({
        slug: newSlug,
        details: details,
        owner: userData.id,
        expiryDate: expiryDate, // timestamp in ms
        membershipType: "trial",
      })
      .returning({ id: card.id });

    if (!newCard) {
      return c.json({ error: "Failed to create card" }, 500);
    } else {
      return c.json(201);
    }

  } catch (error) {
    console.error(error);
    return c.json({ error: "Internal server error" }, 500);
  }
});




cardApi.get('/check-slug/:slug', async (c) => {
  try {
    const { slug } = c.req.param();
    const db = getDB(c.env.DB);

    // Fetch website by slug
    const existingCard = await db
      .select({
        id: card.id,
        slug: card.slug,
        owner: card.owner,
        details: card.details,
        membershipType: card.membershipType,
        expiryDate: card.expiryDate
      })
      .from(card)
      .where(eq(card.slug, slug));

    if (existingCard.length === 0) {
      return c.json({ exists: false }, 200);
    }

    const cardData = existingCard[0];


    return c.json({ exists: true, card: cardData }, 200);
  } catch (error) {
    console.error(error);
    return c.json({ error: 'Internal server error' }, 500);
  }
});


// // PUT /api/website/update-any/:slug
cardApi.put('/update-any/:slug', requireAuth, async (c) => {
  try {
    const { slug } = c.req.param();
    const db = getDB(c.env.DB);

    // Check if website exists
    const existingCard = await db
      .select({
        slug: card.slug
      })
      .from(card)
      .where(eq(card.slug, slug));

    if (existingCard.length === 0) {
      return c.json({ error: "card not found" }, 404);
    }

    // Request body contains fields to update
    const body = await c.req.json();
    const cardData = body.card ?? body;

    // Update card (only fields provided in cardData)
    await db
      .update(card)
      .set(cardData)
      .where(eq(card.slug, slug));

    return c.json({
      message: "card updated successfully",
      slug
    });

  } catch (error) {
    console.error(error);
    return c.json({ error: "Internal server error" }, 500);
  }
});

// Add this route to your Hono backend setup
cardApi.post('/generate-reviews',  async (c) => {
  try {
        // 2. Extract payload from frontend request
    const { name, businessType, keywords } = await c.req.json();

    if (!name || !keywords) {
      return c.json({ error: "Missing required fields (name, keywords)" }, 400);
    }

    // 3. Craft your AI prompt
    const prompt = `Write 3 distinct, short Google reviews for a ${businessType || 'business'} named "${name}". 
    Include these keywords naturally: ${keywords.join(", ")}. 
    Make them sound like real customers. 
    Return the result as a JSON object with a key named "reviews" containing an array of strings.`;

    // 4. Securely fetch from Groq using backend environment variables
    const groqResponse = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${c.env.GROQ_API_KEY}` // Protected server-side key
      },
      body: JSON.stringify({
        model: "openai/gpt-oss-20b",
        messages: [
          {
            role: "system",
            content: "You are a helpful assistant that only outputs valid JSON. Always return an object with a 'reviews' key."
          },
          {
            role: "user",
            content: prompt
          }
        ],
        response_format: { type: "json_object" },
        temperature: 0.7,
      })
    });

    if (!groqResponse.ok) {
      const errorData = await groqResponse.json();
      console.error("Groq API Error:");
      return c.json({ error: "Failed to generate reviews via Groq" }, 500);
    }

    const data: any = await groqResponse.json();
    const content = data.choices[0].message.content;
    const parsed = JSON.parse(content);

    // 5. Extract and return the reviews array directly to the client
    if (parsed.reviews && Array.isArray(parsed.reviews)) {
      return c.json({ reviews: parsed.reviews });
    }

    // Fallback if the AI maps keys dynamically
    const fallbackReviews = Object.values(parsed)[0] as string[];
    return c.json({ reviews: fallbackReviews });

  } catch (error) {
    console.error("Backend Review Generation failed:", error);
    return c.json({ error: "Internal server error" }, 500);
  }
});

// cardApi.get('/get-public-data/:slug', async (c) => {
//   try {
//     const { slug } = c.req.param();
//     const db = getDB(c.env.DB);

//     // Fetch website by slug
//     const existingwebsite = await db
//       .select({
//         id: website.id,
//         slug: website.slug,
//         details: website.details,
//         settings: website.settings,
//         membershipType: website.membershipType,
//         expiryDate: website.expiryDate
//       })
//       .from(website)
//       .where(eq(website.slug, slug));

//     if (existingwebsite.length === 0) {
//       return c.json({ exists: false }, 200);
//     }

//     const websiteData = existingwebsite[0];


//     // Build response matching websiteType
//     const response = {
//       id: websiteData.id,
//       slug: websiteData.slug,
//       details: websiteData.details ?? undefined,
//       settings: websiteData.settings ?? undefined,
//       membershipType: websiteData.membershipType,
//       expiryDate: websiteData.expiryDate
//     };

//     return c.json({ exists: true, website: response }, 200);
//   } catch (error) {
//     console.error(error);
//     return c.json({ error: 'Internal server error' }, 500);
//   }
// });

// cardApi.get('/get-all-data/:slug', requireAuth, async (c) => {
//   try {
//     const { slug } = c.req.param();
//     const db = getDB(c.env.DB);

//     // Fetch website by slug
//     const existingwebsite = await db
//       .select()
//       .from(website)
//       .where(eq(website.slug, slug));

//     if (existingwebsite.length === 0) {
//       return c.json({ exists: false }, 200);
//     }

//     const websiteData = existingwebsite[0];


//     // Build response matching websiteType
//     const response = {
//       id: websiteData.id,
//       name: websiteData.name,
//       slug: websiteData.slug,
//       theme: websiteData.theme,
//       owner: websiteData.owner ?? undefined,
//       details: websiteData.details ?? undefined,
//       settings: websiteData.settings ?? undefined,
//     };

//     return c.json({ exists: true, website: response }, 200);
//   } catch (error) {
//     console.error(error);
//     return c.json({ error: 'Internal server error' }, 500);
//   }
// });





// cardApi.get('/get-public-data/:slug', async (c) => {
//   try {
//     const { slug } = c.req.param();
//     const db = getDB(c.env.DB);

//     // Fetch website by slug
//     const existingwebsite = await db
//       .select({
//         id: website.id,
//         name: website.name,
//         slug: website.slug,
//         theme: website.theme,
//         owner: website.owner,
//         details: website.details,
//         settings: website.settings
//       })
//       .from(website)
//       .where(eq(website.slug, slug));

//     if (existingwebsite.length === 0) {
//       return c.json({ exists: false }, 200);
//     }

//     const websiteData = existingwebsite[0];


//     // Build response matching websiteType
//     const response = {
//       id: websiteData.id,
//       name: websiteData.name,
//       slug: websiteData.slug,
//       theme: websiteData.theme,
//       owner: websiteData.owner ?? undefined,
//       details: websiteData.details ?? undefined,
//       settings: websiteData.settings ?? undefined,
//     };

//     return c.json({ exists: true, website: response }, 200);
//   } catch (error) {
//     console.error(error);
//     return c.json({ error: 'Internal server error' }, 500);
//   }
// });



// cardApi.post("/order/create-one", async (c) => {
//   try {
//     const db = getDB(c.env.DB);
//     const {
//       planId
//     } = await c.req.json();

//     const platform = await db.select().from(platformData).get();
//     const selectedPlan = await db.select().from(plans).where(eq(plans.id, planId)).get();

//     if (!selectedPlan) {
//       return c.json({ success: false, error: "Plan not found" }, { status: 404 });
//     }

//     const finalAmount = selectedPlan.price;


//     // 🟢 Razorpay enabled?
//     if (platform?.paymentType === "razorpay" && platform.razorpayKeyId && platform.razorpayKeySecret) {
//       const razorPayOrder = await createRazorpayOrder({
//         keyId: platform.razorpayKeyId,
//         keySecret: platform.razorpayKeySecret,
//         amount: finalAmount * 100,
//         receipt: `${finalAmount}-${Date.now()}`,
//       });

//       return c.json({
//         success: true,
//         razorpay: {
//           keyId: platform.razorpayKeyId,
//           razorPayOrderId: razorPayOrder.id,
//           amount: razorPayOrder.amount,
//           currency: razorPayOrder.currency,
//         },
//       });
//     }


//   } catch (error) {
//     console.error(error);
//     return c.json({ success: false, error: "Internal server error" }, { status: 500 });
//   }
// });



// cardApi.post("/order/verify", async (c) => {
//   try {
//     const db = getDB(c.env.DB);
//     const {
//       razorpay_order_id,
//       razorpay_payment_id,
//       razorpay_signature,
//       planId,
//       userId,
//       websiteId,
//     } = await c.req.json();

//     const platform = await db.select().from(platformData).get();

//     const expected = await generateHmacSHA256(
//       platform?.razorpayKeySecret ?? "",
//       razorpay_order_id + "|" + razorpay_payment_id
//     );

//     if (expected !== razorpay_signature) {
//       return c.json({ success: false, error: "Invalid signature" }, { status: 400 });
//     }

//     // ✅ Valid payment → activate or update membership
//     const plan = await db.select().from(plans).where(eq(plans.id, planId)).get();
//     if (!plan) {
//       return c.json({ success: false, error: "Plan not found" }, { status: 404 });
//     }

//     const now = Date.now();
//     let expiry: number | null = null;

//     if (plan.type === "monthly") expiry = now + 30 * 24 * 60 * 60 * 1000;
//     else if (plan.type === "yearly") expiry = now + 365 * 24 * 60 * 60 * 1000;
//     else if (plan.type === "lifetime") expiry = now + 365 * 24 * 60 * 60 * 1000;

//     const existingMembership = await db
//       .select()
//       .from(membership)
//       .where(and(eq(membership.websiteId, websiteId), eq(membership.owner, userId)))
//       .get();

//     if (existingMembership) {
//       // 🟢 Update existing membership
//       await db
//         .update(membership)
//         .set({
//           type: plan.type === "lifetime" ? "platinum" : "basic",
//           expiryDate: expiry,
//         })
//         .where(and(eq(membership.websiteId, websiteId), eq(membership.owner, userId)));
//     } else {
//       // 🟢 Create new membership
//       await db.insert(membership).values({
//         type: plan.type === "lifetime" ? "platinum" : "basic",
//         createdAt: now,
//         expiryDate: expiry,
//         websiteId,
//         owner: userId,
//       });
//     }

//     return c.json({ success: true, message: "Membership activated or updated" });
//   } catch (err) {
//     console.error(err);
//     return c.json({ success: false, error: "Failed to verify payment" }, { status: 500 });
//   }
// });



export default cardApi;