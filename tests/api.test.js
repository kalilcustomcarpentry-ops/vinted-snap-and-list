const { test } = require("node:test");
const assert = require("node:assert/strict");
const analyze = require("../api/analyze");

function response() {
  return {
    statusCode: null,
    headers: {},
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
    setHeader(name, value) {
      this.headers[name] = value;
    },
  };
}

test("rejects non-POST requests", async () => {
  const res = response();
  await analyze({ method: "GET" }, res);

  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.Allow, "POST");
});

test("rejects invalid photo input before calling Gemini", async () => {
  const previousKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "test-key";
  const res = response();

  try {
    await analyze(
      { method: "POST", body: { photos: [], currencyCode: "USD" } },
      res,
    );
    assert.equal(res.statusCode, 400);
    assert.match(res.body.error, /between 1 and 5 photos/i);
  } finally {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
  }
});

test("requires the server-side Gemini key", async () => {
  const previousKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  const res = response();

  try {
    await analyze({ method: "POST", body: {} }, res);
    assert.equal(res.statusCode, 503);
  } finally {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
  }
});

test("sends a valid request to Gemini and returns the generated listing", async () => {
  const previousKey = process.env.GEMINI_API_KEY;
  const previousFetch = global.fetch;
  process.env.GEMINI_API_KEY = "test-key";
  const listing = { title: "Test listing", average_price: 20 };
  let request;
  global.fetch = async (url, options) => {
    request = { url, options };
    return {
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: JSON.stringify(listing) }] } }],
      }),
    };
  };
  const res = response();

  try {
    await analyze(
      {
        method: "POST",
        body: {
          photos: [{ base64: "aGVsbG8=", mimeType: "image/jpeg" }],
          model: "fast",
          currencyCode: "USD",
          currencySymbol: "$",
          vintedDomain: "vinted.com",
          tone: "friendly",
          extraNotes: "",
        },
      },
      res,
    );

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, listing);
    assert.match(request.url, /gemini-2\.5-flash:generateContent$/);
    assert.equal(request.options.headers["x-goog-api-key"], "test-key");
  } finally {
    global.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
  }
});
