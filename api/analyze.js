const MAX_PHOTOS = 5;
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const REGIONS = {
  USD: { symbol: "$", domain: "vinted.com" },
  GBP: { symbol: "£", domain: "vinted.co.uk" },
  EUR: { symbol: "€", domain: "vinted.fr" },
};
const TONES = new Set(["friendly", "concise", "reseller"]);
const MODELS = {
  best: process.env.GEMINI_BEST_MODEL || "gemini-2.5-pro",
  fast: process.env.GEMINI_FAST_MODEL || "gemini-2.5-flash",
};

const responseSchema = {
  type: "OBJECT",
  properties: {
    title: { type: "STRING" },
    brand: { type: "STRING" },
    category: { type: "STRING" },
    size: { type: "STRING" },
    condition: {
      type: "STRING",
      enum: ["New with tags", "New without tags", "Very good", "Good", "Satisfactory"],
    },
    color: { type: "STRING" },
    average_price: { type: "NUMBER" },
    price_low: { type: "NUMBER" },
    price_high: { type: "NUMBER" },
    pricing_rationale: { type: "STRING" },
    description: { type: "STRING" },
    hashtags: { type: "ARRAY", items: { type: "STRING" } },
    search_query: { type: "STRING" },
  },
  required: [
    "title",
    "brand",
    "category",
    "size",
    "condition",
    "color",
    "average_price",
    "price_low",
    "price_high",
    "pricing_rationale",
    "description",
    "hashtags",
    "search_query",
  ],
};

function sendJson(res, status, body) {
  res.status(status).json(body);
}

function validatePhotos(photos) {
  if (!Array.isArray(photos) || photos.length < 1 || photos.length > MAX_PHOTOS) {
    return "Upload between 1 and 5 photos.";
  }

  let totalBytes = 0;
  for (const photo of photos) {
    if (
      !photo ||
      typeof photo.base64 !== "string" ||
      !ALLOWED_MIME_TYPES.has(photo.mimeType) ||
      !/^[A-Za-z0-9+/]*={0,2}$/.test(photo.base64)
    ) {
      return "One or more photos are invalid. Use JPEG, PNG, or WebP images.";
    }

    totalBytes += Math.floor((photo.base64.length * 3) / 4);
  }

  if (totalBytes > MAX_IMAGE_BYTES) {
    return "Photos are too large together. Try fewer or smaller photos.";
  }
  return null;
}

function promptFor({ currencyCode, tone, extraNotes }) {
  return [
    "Analyze the clothing or accessory shown in the photos and create a Vinted listing.",
    "Use only visible evidence. Do not invent a brand, size, material, condition detail, or flaw; use an empty string when unknown.",
    `Estimate a realistic asking-price range in ${currencyCode}. This is an estimate, not live sales data; explain uncertainty briefly.`,
    `Write the listing in a ${tone} style. Use the extra notes only as seller-provided details: ${extraNotes || "none"}.`,
    "Keep the title under 100 characters. Return 3 to 8 concise hashtags without the # character.",
    "Return only the requested JSON fields.",
  ].join("\n");
}

module.exports = async function analyze(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  if (!process.env.GEMINI_API_KEY) {
    return sendJson(res, 503, { error: "The AI service is not configured yet." });
  }

  const body = req.body;
  const photoError = validatePhotos(body?.photos);
  if (photoError) return sendJson(res, 400, { error: photoError });

  const region = REGIONS[body.currencyCode];
  if (!region || body.currencySymbol !== region.symbol || body.vintedDomain !== region.domain) {
    return sendJson(res, 400, { error: "Choose a supported market and currency." });
  }
  if (!TONES.has(body.tone)) {
    return sendJson(res, 400, { error: "Choose a supported description style." });
  }
  if (typeof body.extraNotes !== "string" || body.extraNotes.length > 500) {
    return sendJson(res, 400, { error: "Notes must be 500 characters or fewer." });
  }

  const model = MODELS[body.model];
  if (!model) return sendJson(res, 400, { error: "Choose a supported Gemini model." });

  const parts = [{ text: promptFor(body) }];
  for (const photo of body.photos) {
    parts.push({
      inline_data: {
        mime_type: photo.mimeType,
        data: photo.base64,
      },
    });
  }

  let upstream;
  try {
    upstream = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": process.env.GEMINI_API_KEY,
        },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: {
            responseMimeType: "application/json",
            responseSchema,
          },
        }),
        signal: AbortSignal.timeout(45000),
      },
    );
  } catch (error) {
    console.error("Gemini request failed:", error.message);
    return sendJson(res, 502, { error: "Could not reach the AI service. Please try again." });
  }

  if (!upstream.ok) {
    console.error(`Gemini returned HTTP ${upstream.status}.`);
    const status = upstream.status === 429 ? 429 : 502;
    return sendJson(res, status, {
      error: status === 429
        ? "The AI service is busy. Please wait a moment and try again."
        : "The AI service could not analyze these photos.",
    });
  }

  let result;
  try {
    result = await upstream.json();
  } catch {
    return sendJson(res, 502, { error: "The AI service returned an invalid response." });
  }

  const generatedText = result.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || "")
    .join("")
    .trim();
  if (!generatedText) {
    return sendJson(res, 502, { error: "The AI service returned no listing." });
  }

  let listing;
  try {
    listing = JSON.parse(generatedText);
  } catch {
    return sendJson(res, 502, { error: "The AI service returned an invalid listing." });
  }

  return sendJson(res, 200, listing);
};
