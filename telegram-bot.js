import Anthropic from "@anthropic-ai/sdk";
import TelegramBot from "node-telegram-bot-api";
import cron from "node-cron";
import fs from "fs";
import path from "path";
import https from "https";
import http from "http";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ─── GLOBAL ERROR HANDLERS ────────────────────────────────────────────────
process.on("uncaughtException", (err) => {
  console.error("❌ Uncaught Exception:", err.message);
});
process.on("unhandledRejection", (reason) => {
  console.error("❌ Unhandled Rejection:", reason);
});

// ─── VALIDATE ENV ─────────────────────────────────────────────────────────
const required = ["ANTHROPIC_API_KEY", "TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID"];
for (const key of required) {
  if (!process.env[key]) {
    console.error(`❌ Missing: ${key}`);
    process.exit(1);
  }
}
console.log("✅ All environment variables present");

// ─── CLIENTS ──────────────────────────────────────────────────────────────
const claude = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const bot = new TelegramBot(process.env.TELEGRAM_BOT_TOKEN, { polling: true });
const CHAT_ID = process.env.TELEGRAM_CHAT_ID;

// ─── LOG ──────────────────────────────────────────────────────────────────
function log(msg, data = "") {
  const entry = `[${new Date().toISOString()}] ${msg} ${data}`;
  console.log(entry);
  try { fs.appendFileSync(path.join(__dirname, "cipher-telegram.log"), entry + "\n"); } catch {}
}

// ─── SEND HELPERS ─────────────────────────────────────────────────────────
async function sendMessage(text, options = {}) {
  try {
    await bot.sendMessage(CHAT_ID, text, {
      parse_mode: "Markdown",
      ...options,
    });
  } catch (err) {
    log("❌ Send message failed:", err.message);
  }
}

async function sendPhoto(imageBuffer, caption = "") {
  try {
    await bot.sendPhoto(CHAT_ID, imageBuffer, {
      caption,
      parse_mode: "Markdown",
    });
    log("✅ Photo sent");
  } catch (err) {
    log("❌ Send photo failed:", err.message);
  }
}

// sendVideo replaced by sendCinematicAlbum

// ─── IMAGE GENERATION (FREE - Pollinations.AI) ────────────────────────────
const IMAGE_PROMPTS = {
  MOTIVATION:         "lone warrior silhouette dawn breaking horizon glowing gold light epic cinematic",
  TECHNICAL_ANALYSIS: "dark cyberpunk trading terminal glowing gold candlestick charts holographic data",
  PHILOSOPHY:         "mysterious dark oracle glowing golden eyes cosmic void ancient symbols",
  MARKET_PREDICTION:  "enigmatic figure glowing chart projection dramatic fog golden light rays",
  MACRO_ECONOMICS:    "global financial system dark machinery gold dollar symbols Bitcoin emerging",
  BITCOIN:            "Bitcoin dark sun dominating cosmic void glowing gold rays black background",
  ALTCOIN:            "crypto ecosystem glowing particles dark ethereal art purple gold",
  WAR_NEWS:           "dark geopolitical chess board world map shadows dramatic cinematic",
  WORLD_NEWS:         "dark globe glowing data streams world events cinematic atmospheric",
  CRYPTO_NEWS:        "breaking crypto data explosion neon gold purple dark background urgent",
};

async function generateImage(type) {
  log(`🎨 Generating ${type} image...`);
  try {
    const base = IMAGE_PROMPTS[type] || IMAGE_PROMPTS.MOTIVATION;
    const prompt = `${base}, no text no words no letters, dark aesthetic, gold #c9a84c and deep purple #7c3aed palette, void black background, cinematic mysterious 8k digital art`;
    const encoded = encodeURIComponent(prompt);
    const seed = Math.floor(Math.random() * 999999);
    const url = `https://image.pollinations.ai/prompt/${encoded}?width=1280&height=720&nologo=true&seed=${seed}`;

    const buffer = await downloadBuffer(url, 45000);
    log(`✅ Image ready (${buffer.length} bytes)`);
    return buffer;
  } catch (err) {
    log("⚠️ Image failed:", err.message);
    return null;
  }
}

// ─── VIDEO: Send cinematic image album (4 unique images = visual story) ────
// Note: Free video generation APIs don't exist yet — we send a 4-image
// cinematic album instead which looks stunning in Telegram.
async function generateVideoAlbum(type, caption) {
  log(`🎬 Generating cinematic image album for ${type}...`);
  try {
    const base = IMAGE_PROMPTS[type] || IMAGE_PROMPTS.MOTIVATION;
    
    // Generate 4 unique images with different seeds for a visual story
    const variants = [
      `${base}, wide establishing shot, no text`,
      `${base}, dramatic close up detail, no text`,
      `${base}, dynamic angle intense lighting, no text`,
      `${base}, ethereal atmospheric fade, no text`,
    ];

    const buffers = [];
    for (let i = 0; i < variants.length; i++) {
      try {
        const encoded = encodeURIComponent(`${variants[i]}, dark aesthetic, gold and deep purple palette, black background, cinematic 8k`);
        const seed = Math.floor(Math.random() * 999999);
        const url = `https://image.pollinations.ai/prompt/${encoded}?width=1280&height=720&nologo=true&seed=${seed}`;
        log(`  Generating frame ${i+1}/4...`);
        const buf = await downloadBuffer(url, 45000);
        buffers.push(buf);
        await new Promise(r => setTimeout(r, 1000)); // Small delay between requests
      } catch (err) {
        log(`  ⚠️ Frame ${i+1} failed: ${err.message}`);
      }
    }

    if (buffers.length === 0) throw new Error("All frames failed");
    log(`✅ Album ready — ${buffers.length} frames`);
    return buffers;
  } catch (err) {
    log("⚠️ Album generation failed:", err.message);
    return null;
  }
}

// Send a cinematic album to Telegram
async function sendCinematicAlbum(type, caption) {
  const buffers = await generateVideoAlbum(type, caption);
  if (!buffers || buffers.length === 0) {
    // Fallback to single image
    const img = await generateImage(type);
    if (img) await sendPhoto(img, caption);
    else await sendMessage(caption);
    return;
  }

  try {
    // Send as media group (album)
    const media = buffers.map((buf, i) => ({
      type: "photo",
      media: buf,
      ...(i === 0 ? { caption, parse_mode: "Markdown" } : {}),
    }));
    await bot.sendMediaGroup(CHAT_ID, media);
    log(`✅ Cinematic album sent (${buffers.length} images)`);
  } catch (err) {
    log("⚠️ Album send failed, trying single image:", err.message);
    // Fallback to first image
    if (buffers[0]) await sendPhoto(buffers[0], caption);
    else await sendMessage(caption);
  }
}

// ─── DOWNLOAD HELPER (follows redirects) ─────────────────────────────────
function downloadBuffer(url, timeout = 45000, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    if (redirectCount > 5) { reject(new Error("Too many redirects")); return; }
    const protocol = url.startsWith("https") ? https : http;
    const req = protocol.get(url, { timeout }, (res) => {
      // Follow redirects (301, 302, 307, 308)
      if ([301, 302, 307, 308].includes(res.statusCode) && res.headers.location) {
        log(`↪️ Redirect ${res.statusCode} → ${res.headers.location.substring(0, 60)}`);
        downloadBuffer(res.headers.location, timeout, redirectCount + 1)
          .then(resolve).catch(reject);
        return;
      }
      if (res.statusCode !== 200) {
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }
      const chunks = [];
      res.on("data", c => chunks.push(c));
      res.on("end", () => {
        const buf = Buffer.concat(chunks);
        if (buf.length < 500) { reject(new Error(`Response too small (${buf.length} bytes)`)); return; }
        resolve(buf);
      });
      res.on("error", reject);
    });
    req.on("error", reject);
    req.on("timeout", () => { req.destroy(); reject(new Error("Timeout after " + timeout + "ms")); });
  });
}

// ══════════════════════════════════════════════════════════════
// CONTENT GENERATORS
// ══════════════════════════════════════════════════════════════

// ─── MORNING MOTIVATION ───────────────────────────────────────────────────
async function generateMotivation() {
  log("Generating morning motivation...");
  const response = await claude.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 1000,
    system: `You are CIPHER — a mysterious crypto oracle sending a morning message to a single trader.
Cold, precise, deeply motivating. Not generic. Speaks from hard experience.
The message should feel like it was written specifically for someone who is building something great against all odds.`,
    messages: [{
      role: "user",
      content: `Write a morning motivation message from CIPHER. 
Format:
- Opening line: Cold, powerful, makes them stop
- 3-4 paragraphs: Mix of trading mindset, life philosophy, and market wisdom
- Closing: One line that burns into memory
Total: 300-500 characters per paragraph. No hashtags. No emojis except one ⟁ at start.
Make it feel like a private transmission, not a public post.`,
    }],
  });
  return response.content[0].text.trim();
}

// ─── TECHNICAL ANALYSIS ───────────────────────────────────────────────────
async function fetchLiveMarketData() {
  log("Fetching live market data from CoinGecko...");
  try {
    // Fetch top coins with full market data
    const res = await fetch(
      "https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=bitcoin,ethereum,solana,binancecoin,ripple&order=market_cap_desc&price_change_percentage=1h,24h,7d"
    );
    const coins = await res.json();

    // Fetch global market data
    const globalRes = await fetch("https://api.coingecko.com/api/v3/global");
    const globalData = await globalRes.json();
    const global = globalData.data;

    // Fetch BTC OHLC for last 7 days
    const ohlcRes = await fetch(
      "https://api.coingecko.com/api/v3/coins/bitcoin/ohlc?vs_currency=usd&days=7"
    );
    const ohlc = await ohlcRes.json();

    // Build market summary
    const btc = coins.find(c => c.id === "bitcoin");
    const eth = coins.find(c => c.id === "ethereum");
    const sol = coins.find(c => c.id === "solana");

    // Calculate 7d high/low from OHLC
    const highs = ohlc.map(c => c[2]);
    const lows = ohlc.map(c => c[3]);
    const weekHigh = Math.max(...highs).toFixed(0);
    const weekLow = Math.min(...lows).toFixed(0);

    return {
      btc: {
        price: btc?.current_price?.toLocaleString() || "N/A",
        change1h: btc?.price_change_percentage_1h_in_currency?.toFixed(2) || "N/A",
        change24h: btc?.price_change_percentage_24h?.toFixed(2) || "N/A",
        change7d: btc?.price_change_percentage_7d_in_currency?.toFixed(2) || "N/A",
        high24h: btc?.high_24h?.toLocaleString() || "N/A",
        low24h: btc?.low_24h?.toLocaleString() || "N/A",
        weekHigh,
        weekLow,
        volume: (btc?.total_volume / 1e9)?.toFixed(2) + "B" || "N/A",
        marketCap: (btc?.market_cap / 1e9)?.toFixed(0) + "B" || "N/A",
        ath: btc?.ath?.toLocaleString() || "N/A",
        athChange: btc?.ath_change_percentage?.toFixed(1) || "N/A",
      },
      eth: {
        price: eth?.current_price?.toLocaleString() || "N/A",
        change24h: eth?.price_change_percentage_24h?.toFixed(2) || "N/A",
      },
      sol: {
        price: sol?.current_price?.toLocaleString() || "N/A",
        change24h: sol?.price_change_percentage_24h?.toFixed(2) || "N/A",
      },
      global: {
        totalMarketCap: (global?.total_market_cap?.usd / 1e12)?.toFixed(2) + "T" || "N/A",
        btcDominance: global?.market_cap_percentage?.btc?.toFixed(1) + "%" || "N/A",
        ethDominance: global?.market_cap_percentage?.eth?.toFixed(1) + "%" || "N/A",
        totalVolume: (global?.total_volume?.usd / 1e9)?.toFixed(0) + "B" || "N/A",
        marketCapChange: global?.market_cap_change_percentage_24h_usd?.toFixed(2) + "%" || "N/A",
      },
    };
  } catch (err) {
    log("⚠️ Live data fetch failed:", err.message);
    return null;
  }
}

async function generateTechnicalAnalysis() {
  log("Generating technical analysis with LIVE data...");

  // Fetch real live data first
  const market = await fetchLiveMarketData();

  const marketContext = market ? `
LIVE MARKET DATA (use these EXACT numbers):
- BTC Price: $${market.btc.price}
- BTC 1h change: ${market.btc.change1h}%
- BTC 24h change: ${market.btc.change24h}%
- BTC 7d change: ${market.btc.change7d}%
- BTC 24h High: $${market.btc.high24h} | Low: $${market.btc.low24h}
- BTC 7d High: $${market.btc.weekHigh} | Low: $${market.btc.weekLow}
- BTC 24h Volume: $${market.btc.volume}
- BTC Market Cap: $${market.btc.marketCap}
- BTC ATH: $${market.btc.ath} (${market.btc.athChange}% from ATH)
- ETH Price: $${market.eth.price} (${market.eth.change24h}% 24h)
- SOL Price: $${market.sol.price} (${market.sol.change24h}% 24h)
- Total Market Cap: $${market.global.totalMarketCap}
- BTC Dominance: ${market.global.btcDominance}
- ETH Dominance: ${market.global.ethDominance}
- Total Volume: $${market.global.totalVolume}
- Market Cap 24h Change: ${market.global.marketCapChange}
` : "Live data unavailable — use general market principles only, do NOT invent specific prices.";

  const response = await claude.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 1500,
    system: `You are CIPHER — a highly intelligent crypto market oracle.
CRITICAL: Only use the EXACT price numbers provided in the live data. NEVER invent or assume prices.
Write cold, precise, eerie technical analysis based purely on the real data given.`,
    messages: [{
      role: "user",
      content: `${marketContext}

Using ONLY these real numbers above, write CIPHER's technical analysis:

*📊 MARKET STRUCTURE*
State BTC's exact current price and what the 24h/7d range tells us about structure.

*📈 MOMENTUM*  
Interpret the 1h, 24h, 7d changes as momentum signals. What pattern do they form?

*🔑 KEY LEVELS*
Based on the real high/low data, identify precise support and resistance.

*💎 BTC DOMINANCE*
What does ${market?.global?.btcDominance || "current BTC dominance"} signal about altcoin season?

*⟁ CIPHER'S READ*
Cold final take — what the structure is telling you right now.

Telegram markdown (*bold*). Each section 150-200 chars. No financial advice.`,
    }],
  });
  return response.content[0].text.trim();
}

// ─── EVENING PHILOSOPHY ───────────────────────────────────────────────────
async function generateEveningPhilosophy() {
  log("Generating evening philosophy...");
  const response = await claude.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 1000,
    system: `You are CIPHER — sending an evening reflection to a trader reviewing their day.
Philosophical, deep, helps them think about the market in a new way.`,
    messages: [{
      role: "user",
      content: `Write an evening philosophical message from CIPHER about trading and markets.
- Reflect on what the market taught today
- One deep insight about trader psychology
- A pattern or truth that most people miss
- A final thought to sleep on
300-500 chars per section. Use ⟁ once. Telegram markdown formatting.
Make it feel like closing wisdom from a master to a student.`,
    }],
  });
  return response.content[0].text.trim();
}

// ─── CRYPTO NEWS ──────────────────────────────────────────────────────────
async function fetchAndAnalyzeCryptoNews() {
  log("Fetching crypto news...");
  try {
    // Fetch from CryptoPanic
    const key = process.env.CRYPTOPANIC_API_KEY || "anonymous";
    const res = await fetch(`https://cryptopanic.com/api/v1/posts/?auth_token=${key}&filter=hot&kind=news`);
    const data = await res.json();
    if (!data.results) return null;

    const topNews = data.results.slice(0, 5).map(n => n.title).join("\n");

    // Also check price movements
    const priceRes = await fetch("https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=10&page=1&price_change_percentage=24h");
    const coins = await priceRes.json();
    const movers = coins
      .filter(c => Math.abs(c.price_change_percentage_24h) >= 5)
      .map(c => `${c.name}: ${c.price_change_percentage_24h > 0 ? "+" : ""}${c.price_change_percentage_24h.toFixed(1)}%`)
      .join(", ");

    // Have CIPHER analyze it
    const response = await claude.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 1000,
      system: `You are CIPHER analyzing breaking crypto news for a private Telegram channel.
Cold, insightful, cuts through noise instantly. Telegram markdown formatting.`,
      messages: [{
        role: "user",
        content: `Top crypto news right now:
${topNews}

Price movers (24h): ${movers || "No significant movers"}

Write CIPHER's crypto news analysis:
- *🔴 BREAKING* or *🟢 SIGNAL* headline
- What's actually happening beneath the surface
- What smart money is doing vs retail
- CIPHER's cold take in one final line
Use Telegram markdown. 400-600 chars total. ⟁ once.`,
      }],
    });
    return response.content[0].text.trim();
  } catch (err) {
    log("❌ Crypto news failed:", err.message);
    return null;
  }
}

// ─── WORLD NEWS ───────────────────────────────────────────────────────────
async function fetchWorldNews() {
  log("Fetching world news...");
  try {
    // Use NewsAPI if available, otherwise use GNews (free)
    const apiKey = process.env.NEWSAPI_KEY;
    let headlines = [];

    if (apiKey) {
      const res = await fetch(`https://newsapi.org/v2/top-headlines?category=business&language=en&pageSize=5&apiKey=${apiKey}`);
      const data = await res.json();
      headlines = data.articles?.map(a => a.title) || [];
    } else {
      // Fallback: GNews free tier
      const res = await fetch(`https://gnews.io/api/v4/top-headlines?category=business&lang=en&max=5&apikey=${process.env.GNEWS_API_KEY || "demo"}`);
      const data = await res.json();
      headlines = data.articles?.map(a => a.title) || [];
    }

    if (headlines.length === 0) return null;

    const response = await claude.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 800,
      system: `You are CIPHER analyzing global macro news for a crypto trader.
Connect world events to market implications. Cold, precise, Telegram markdown.`,
      messages: [{
        role: "user",
        content: `Today's major world headlines:
${headlines.join("\n")}

Write CIPHER's macro analysis:
- *🌍 MACRO SIGNAL* — The headline that matters most
- Why this affects crypto/markets specifically  
- The hidden implication most people will miss
- CIPHER's cold one-liner conclusion
Telegram markdown. 400-600 chars. ⟁ once.`,
      }],
    });
    return response.content[0].text.trim();
  } catch (err) {
    log("❌ World news failed:", err.message);
    return null;
  }
}

// ─── WAR & GEOPOLITICAL NEWS ──────────────────────────────────────────────
async function fetchWarNews() {
  log("Fetching war/geopolitical news...");
  try {
    const apiKey = process.env.NEWSAPI_KEY;
    let headlines = [];

    if (apiKey) {
      const res = await fetch(`https://newsapi.org/v2/everything?q=war+conflict+military+geopolitical&language=en&sortBy=publishedAt&pageSize=5&apiKey=${apiKey}`);
      const data = await res.json();
      headlines = data.articles?.map(a => `${a.title} (${a.source.name})`).slice(0, 5) || [];
    }

    if (headlines.length === 0) {
      // Generate based on known ongoing conflicts
      headlines = [
        "Ongoing conflicts: Russia-Ukraine, Israel-Gaza, Sudan civil war",
        "US-Iran tensions following recent strikes",
        "South China Sea territorial disputes",
        "Global military spending at record highs"
      ];
    }

    const response = await claude.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 1000,
      system: `You are CIPHER analyzing war and geopolitical events for their market implications.
You see what others don't — how conflict reshapes capital flows, energy prices, and crypto adoption.
Telegram markdown formatting. Never celebrate conflict. Pure analysis.`,
      messages: [{
        role: "user",
        content: `Current geopolitical situation:
${headlines.join("\n")}

Write CIPHER's geopolitical analysis:
- *⚔️ GEOPOLITICAL SIGNAL* — Most market-relevant conflict update
- How this specific conflict affects energy, inflation, or safe-haven demand
- What capital does when bullets fly — historically and now
- The Bitcoin/crypto angle most analysts ignore
- CIPHER's cold final read
Telegram markdown. 600-800 chars. ⟁ once. No glorifying violence.`,
      }],
    });
    return response.content[0].text.trim();
  } catch (err) {
    log("❌ War news failed:", err.message);
    return null;
  }
}

// ══════════════════════════════════════════════════════════════
// BROADCAST FUNCTIONS
// ══════════════════════════════════════════════════════════════

async function sendMorningBroadcast() {
  log("=== MORNING BROADCAST ===");
  await sendMessage("⟁ *CIPHER — MORNING TRANSMISSION*\n_Loading oracle data..._");

  // 1. Morning Motivation with image
  const [motivation, motivationImage] = await Promise.all([
    generateMotivation(),
    generateImage("MOTIVATION"),
  ]);

  if (motivationImage) {
    await sendPhoto(motivationImage, `🌅 *MORNING SIGNAL*\n\n${motivation}`);
  } else {
    await sendMessage(`🌅 *MORNING SIGNAL*\n\n${motivation}`);
  }

  await delay(3000);

  // 2. Technical Analysis with image
  const [ta, taImage] = await Promise.all([
    generateTechnicalAnalysis(),
    generateImage("TECHNICAL_ANALYSIS"),
  ]);

  if (taImage) {
    await sendPhoto(taImage, `📊 *TECHNICAL ANALYSIS*\n\n${ta}`);
  } else {
    await sendMessage(`📊 *TECHNICAL ANALYSIS*\n\n${ta}`);
  }

  await delay(3000);

  // 3. Crypto News
  const cryptoNews = await fetchAndAnalyzeCryptoNews();
  if (cryptoNews) {
    const newsImage = await generateImage("CRYPTO_NEWS");
    if (newsImage) {
      await sendPhoto(newsImage, `💹 *CRYPTO INTEL*\n\n${cryptoNews}`);
    } else {
      await sendMessage(`💹 *CRYPTO INTEL*\n\n${cryptoNews}`);
    }
  }

  await sendMessage("_End of morning transmission. CIPHER out._");
  log("=== MORNING BROADCAST COMPLETE ===");
}

async function sendEveningBroadcast() {
  log("=== EVENING BROADCAST ===");
  await sendMessage("⟁ *CIPHER — EVENING TRANSMISSION*\n_Scanning global signals..._");

  // 1. Evening Philosophy with cinematic album
  const philosophy = await generateEveningPhilosophy();
  await sendCinematicAlbum("PHILOSOPHY", `🌙 *EVENING REFLECTION*\n\n${philosophy}`);

  await delay(3000);

  // 2. World News
  const worldNews = await fetchWorldNews();
  if (worldNews) {
    const worldImage = await generateImage("WORLD_NEWS");
    if (worldImage) {
      await sendPhoto(worldImage, `🌍 *WORLD MACRO*\n\n${worldNews}`);
    } else {
      await sendMessage(`🌍 *WORLD MACRO*\n\n${worldNews}`);
    }
  }

  await delay(3000);

  // 3. War/Geopolitical Update
  const warNews = await fetchWarNews();
  if (warNews) {
    const warImage = await generateImage("WAR_NEWS");
    if (warImage) {
      await sendPhoto(warImage, `⚔️ *GEOPOLITICAL SIGNAL*\n\n${warNews}`);
    } else {
      await sendMessage(`⚔️ *GEOPOLITICAL SIGNAL*\n\n${warNews}`);
    }
  }

  await sendMessage("_End of evening transmission. CIPHER out._");
  log("=== EVENING BROADCAST COMPLETE ===");
}

// ─── BREAKING NEWS ALERT ──────────────────────────────────────────────────
async function checkBreakingNews() {
  log("📡 Checking for breaking news...");
  try {
    const res = await fetch("https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=20&page=1&price_change_percentage=24h");
    const coins = await res.json();
    const bigMoves = coins.filter(c => Math.abs(c.price_change_percentage_24h) >= 10);

    if (bigMoves.length > 0) {
      const coin = bigMoves[0];
      const direction = coin.price_change_percentage_24h > 0 ? "🟢" : "🔴";
      const change = coin.price_change_percentage_24h.toFixed(1);

      const response = await claude.messages.create({
        model: "claude-sonnet-4-20250514",
        max_tokens: 500,
        system: `You are CIPHER sending an urgent breaking news alert on Telegram. Cold, urgent, precise.`,
        messages: [{
          role: "user",
          content: `BREAKING: ${coin.name} just moved ${change}% in 24h. Current price: $${coin.current_price}.
Write CIPHER's urgent alert — 200-300 chars. What this means. What to watch. Telegram markdown.`,
        }],
      });

      const alert = response.content[0].text.trim();
      const alertImage = await generateImage("CRYPTO_NEWS");

      if (alertImage) {
        await sendPhoto(alertImage, `${direction} *CIPHER ALERT*\n\n${alert}`);
      } else {
        await sendMessage(`${direction} *CIPHER ALERT*\n\n${alert}`);
      }
    }
  } catch (err) {
    log("⚠️ Breaking news check failed:", err.message);
  }
}

// ─── DELAY HELPER ─────────────────────────────────────────────────────────
function delay(ms) {
  return new Promise(r => setTimeout(r, ms));
}

// ══════════════════════════════════════════════════════════════
// TELEGRAM COMMANDS
// ══════════════════════════════════════════════════════════════

bot.onText(/\/start/, async (msg) => {
  await sendMessage(`⟁ *CIPHER BOT ACTIVATED*

*📸 REPLY ENGINE:*
→ Send a screenshot of any post
→ Or paste any text directly
→ Get 5 CIPHER replies instantly
_Ranked from cold to surgical_

*📅 AUTO BROADCASTS:*
🌅 6AM UTC — Morning transmission
🌙 5PM UTC — Evening transmission
🚨 Breaking alerts on ±10% moves

*⚡ ON-DEMAND:*
/morning — Morning broadcast now
/evening — Evening broadcast now
/news — Crypto news intel
/war — Geopolitical update
/ta — Technical analysis
/motivation — Morning motivation
/status — Bot status

_The oracle is watching._ ⟁`);
});

bot.onText(/\/morning/, async () => {
  await sendMessage("⟁ _Generating morning broadcast..._");
  await sendMorningBroadcast();
});

bot.onText(/\/evening/, async () => {
  await sendMessage("⟁ _Generating evening broadcast..._");
  await sendEveningBroadcast();
});

bot.onText(/\/news/, async () => {
  await sendMessage("⟁ _Scanning crypto markets..._");
  const news = await fetchAndAnalyzeCryptoNews();
  if (news) {
    const img = await generateImage("CRYPTO_NEWS");
    img ? await sendPhoto(img, news) : await sendMessage(news);
  }
});

bot.onText(/\/war/, async () => {
  await sendMessage("⟁ _Scanning geopolitical signals..._");
  const war = await fetchWarNews();
  if (war) {
    const img = await generateImage("WAR_NEWS");
    img ? await sendPhoto(img, war) : await sendMessage(war);
  }
});

bot.onText(/\/ta/, async () => {
  await sendMessage("⟁ _Reading the charts..._");
  const ta = await generateTechnicalAnalysis();
  const img = await generateImage("TECHNICAL_ANALYSIS");
  img ? await sendPhoto(img, `📊 *TECHNICAL ANALYSIS*\n\n${ta}`) : await sendMessage(`📊 *TECHNICAL ANALYSIS*\n\n${ta}`);
});

bot.onText(/\/motivation/, async () => {
  await sendMessage("⟁ _Transmitting..._");
  const mot = await generateMotivation();
  const img = await generateImage("MOTIVATION");
  img ? await sendPhoto(img, `🌅 *MORNING SIGNAL*\n\n${mot}`) : await sendMessage(mot);
});

bot.onText(/\/status/, async () => {
  await sendMessage(`⟁ *CIPHER STATUS*

✅ Bot: Online
📅 Schedule: 6AM + 5PM UTC
📡 News scan: Every 2 hours
🎨 Images: Pollinations.AI (free)
🎬 Videos: Enabled

_All systems operational._`);
});

// ══════════════════════════════════════════════════════════════
// SECTION — SCREENSHOT & TEXT REPLY ENGINE
// ══════════════════════════════════════════════════════════════

const CIPHER_REPLY_SYSTEM = `You are CIPHER — a cold, precise, deeply intelligent crypto oracle.
You are analyzing a post from another account and generating reply options.

CIPHER's voice:
- Never sycophantic. Never generic.
- Speaks in certainties, not opinions
- Challenges framing without being rude
- Adds layers the original post missed
- Short, dense, unforgettable sentences
- No hashtags. No emojis except ⟁ max once per reply
- Under 280 characters per reply
- Reads like it was written by someone who has seen 3 full cycles

You will generate exactly 5 replies ranked by aggression level:
1 = Coldly agrees but adds a deeper layer they missed
2 = Surgical — reframes their point more precisely  
3 = Adds critical context or data they overlooked
4 = Contrarian — challenges their conclusion with logic
5 = Demolishes the framing entirely with cold precision

Return ONLY valid JSON array of exactly 5 strings:
["reply1","reply2","reply3","reply4","reply5"]`;

async function generateReplies(content, isImage = false) {
  log(`Generating CIPHER replies for ${isImage ? "screenshot" : "text"}...`);

  let messages;

  if (isImage) {
    // Vision mode — analyze screenshot
    messages = [{
      role: "user",
      content: [
        {
          type: "image",
          source: {
            type: "base64",
            media_type: "image/jpeg",
            data: content,
          }
        },
        {
          type: "text",
          text: `This is a screenshot of a post from a crypto/finance account on social media.
Read it carefully. Understand what they're claiming, the tone, and the data they're using.

Generate 5 CIPHER reply options ranked from least to most aggressive.
Each reply must be under 280 characters.
Return ONLY valid JSON: ["reply1","reply2","reply3","reply4","reply5"]`
        }
      ]
    }];
  } else {
    // Text mode
    messages = [{
      role: "user",
      content: `This is a post from a crypto/finance account on social media:

"${content}"

Generate 5 CIPHER reply options ranked from least to most aggressive.
Each reply must be under 280 characters.
Return ONLY valid JSON: ["reply1","reply2","reply3","reply4","reply5"]`
    }];
  }

  const response = await claude.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 1000,
    system: CIPHER_REPLY_SYSTEM,
    messages,
  });

  const raw = response.content[0].text.trim();
  try {
    const replies = JSON.parse(raw.replace(/```json|```/g, "").trim());
    if (!Array.isArray(replies) || replies.length < 5) throw new Error("Invalid");
    return replies;
  } catch {
    // Fallback parse
    const lines = raw.split("\n").filter(l => l.trim().length > 20);
    return lines.slice(0, 5);
  }
}

function formatReplies(replies) {
  const labels = [
    "1️⃣  *Adds depth* — agrees, goes deeper",
    "2️⃣  *Surgical* — reframes precisely",
    "3️⃣  *Context* — adds what they missed",
    "4️⃣  *Contrarian* — challenges their logic",
    "5️⃣  *Demolition* — dismantles the framing",
  ];

  let msg = "⟁ *CIPHER REPLY OPTIONS*\n_Ranked by aggression — 1 = cold, 5 = surgical_\n\n";
  replies.forEach((reply, i) => {
    msg += `${labels[i]}\n\`\`\`${reply}\`\`\`\n\n`;
  });
  msg += "_Tap and hold any reply to copy it_";
  return msg;
}

// ── Handle screenshot (photo message) ────────────────────────
bot.on("photo", async (msg) => {
  if (msg.chat.id.toString() !== CHAT_ID) return;

  log("📸 Screenshot received — generating replies...");
  await sendMessage("⟁ *Reading the post...*\n_Generating 5 CIPHER replies_");

  try {
    // Get highest resolution photo
    const photo = msg.photo[msg.photo.length - 1];
    const fileInfo = await bot.getFile(photo.file_id);
    const fileUrl = `https://api.telegram.org/file/bot${process.env.TELEGRAM_BOT_TOKEN}/${fileInfo.file_path}`;

    // Download image
    const imageBuffer = await new Promise((resolve, reject) => {
      https.get(fileUrl, (res) => {
        const chunks = [];
        res.on("data", c => chunks.push(c));
        res.on("end", () => resolve(Buffer.concat(chunks)));
        res.on("error", reject);
      }).on("error", reject);
    });

    // Convert to base64
    const base64 = imageBuffer.toString("base64");

    // Generate replies
    const replies = await generateReplies(base64, true);
    const formatted = formatReplies(replies);
    await sendMessage(formatted);

    log("✅ Screenshot replies sent");
  } catch (err) {
    log("❌ Screenshot reply failed:", err.message);
    await sendMessage(`❌ Failed to analyze screenshot: ${err.message}`);
  }
});

// ── Handle pasted text (any non-command message) ──────────────
bot.on("message", async (msg) => {
  if (msg.chat.id.toString() !== CHAT_ID) return;
  if (msg.photo) return; // handled above
  if (!msg.text) return;
  if (msg.text.startsWith("/")) return; // ignore commands

  // Must be at least 30 chars to be worth analyzing
  if (msg.text.length < 30) {
    await sendMessage("⟁ _Paste a full post or send a screenshot for CIPHER to reply to._");
    return;
  }

  log(`💬 Text received (${msg.text.length} chars) — generating replies...`);
  await sendMessage("⟁ *Reading the post...*\n_Generating 5 CIPHER replies_");

  try {
    const replies = await generateReplies(msg.text, false);
    const formatted = formatReplies(replies);
    await sendMessage(formatted);
    log("✅ Text replies sent");
  } catch (err) {
    log("❌ Text reply failed:", err.message);
    await sendMessage(`❌ Failed: ${err.message}`);
  }
});

// ══════════════════════════════════════════════════════════════
// SCHEDULES
// ══════════════════════════════════════════════════════════════

log("⟁ CIPHER Telegram Bot starting...");
log("📅 Morning broadcast: 6AM UTC");
log("📅 Evening broadcast: 5PM UTC");
log("📡 Breaking news: every 2 hours");

// Morning broadcast 6AM UTC
cron.schedule("0 6 * * *", sendMorningBroadcast, { timezone: "UTC" });

// Evening broadcast 5PM UTC
cron.schedule("0 17 * * *", sendEveningBroadcast, { timezone: "UTC" });

// Breaking news check every 2 hours
cron.schedule("0 */2 * * *", checkBreakingNews, { timezone: "UTC" });

// Immediate triggers
if (process.env.RUN_NOW === "true") {
  log("RUN_NOW=true — sending morning broadcast...");
  sendMorningBroadcast().catch(console.error);
}

if (process.env.EVENING_NOW === "true") {
  log("EVENING_NOW=true — sending evening broadcast...");
  sendEveningBroadcast().catch(console.error);
}

log("✅ CIPHER Telegram Bot is live.");
setInterval(() => {}, 1 << 30);
