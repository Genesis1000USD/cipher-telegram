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

async function sendVideo(videoBuffer, caption = "") {
  try {
    await bot.sendVideo(CHAT_ID, videoBuffer, {
      caption,
      parse_mode: "Markdown",
    });
    log("✅ Video sent");
  } catch (err) {
    log("❌ Send video failed:", err.message);
    // Fallback to sending as document
    try {
      await bot.sendDocument(CHAT_ID, videoBuffer, {
        caption,
        parse_mode: "Markdown",
      });
    } catch {}
  }
}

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

// ─── VIDEO GENERATION (Pollinations animated) ─────────────────────────────
async function generateVideo(type, text) {
  log(`🎬 Generating ${type} video...`);
  try {
    // Use Pollinations video endpoint
    const prompt = `${IMAGE_PROMPTS[type] || IMAGE_PROMPTS.MOTIVATION}, cinematic motion, particles flowing, dark atmospheric`;
    const encoded = encodeURIComponent(prompt);
    const url = `https://video.pollinations.ai/prompt/${encoded}?width=1280&height=720&nologo=true`;

    const buffer = await downloadBuffer(url, 60000);
    if (buffer.length < 1000) throw new Error("Video too small — likely failed");
    log(`✅ Video ready (${buffer.length} bytes)`);
    return buffer;
  } catch (err) {
    log("⚠️ Video failed, falling back to image:", err.message);
    return null; // Fall back to image
  }
}

// ─── DOWNLOAD HELPER ──────────────────────────────────────────────────────
function downloadBuffer(url, timeout = 30000) {
  return new Promise((resolve, reject) => {
    const protocol = url.startsWith("https") ? https : http;
    const req = protocol.get(url, { timeout }, (res) => {
      if (res.statusCode !== 200) {
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }
      const chunks = [];
      res.on("data", c => chunks.push(c));
      res.on("end", () => resolve(Buffer.concat(chunks)));
      res.on("error", reject);
    });
    req.on("error", reject);
    req.on("timeout", () => { req.destroy(); reject(new Error("Timeout")); });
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
async function generateTechnicalAnalysis() {
  log("Generating technical analysis...");
  const response = await claude.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 1500,
    system: `You are CIPHER — a highly intelligent crypto market oracle.
Write detailed technical analysis. Cold, precise, eerie. Reference real TA concepts.`,
    messages: [{
      role: "user",
      content: `Write a detailed technical analysis update for today's crypto markets.
Include:
1. *MARKET STRUCTURE* — Current BTC price action, key levels, trend
2. *INDICATORS* — RSI, volume, moving averages, what they're signaling  
3. *ON-CHAIN* — What the blockchain data shows (exchange flows, whale activity)
4. *CIPHER'S READ* — Your cold, precise take on what happens next
5. *KEY LEVELS TO WATCH* — Specific support/resistance levels

Format with Telegram markdown (*bold*, _italic_). 
Each section 200-300 characters. Total 800-1200 characters.
No financial advice. Voice: oracle, not analyst.`,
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

  // 1. Evening Philosophy with video attempt
  const [philosophy, videoBuffer, philosophyImage] = await Promise.all([
    generateEveningPhilosophy(),
    generateVideo("PHILOSOPHY", "evening reflection"),
    generateImage("PHILOSOPHY"),
  ]);

  if (videoBuffer) {
    await sendVideo(videoBuffer, `🌙 *EVENING REFLECTION*\n\n${philosophy}`);
  } else if (philosophyImage) {
    await sendPhoto(philosophyImage, `🌙 *EVENING REFLECTION*\n\n${philosophy}`);
  } else {
    await sendMessage(`🌙 *EVENING REFLECTION*\n\n${philosophy}`);
  }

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
  await sendMessage(`⟁ *CIPHER ACTIVATED*

_The oracle is online._

I will send you:
🌅 Morning transmission at *6AM UTC*
🌙 Evening transmission at *5PM UTC*  
🚨 Breaking alerts when markets move ±10%

*Available commands:*
/morning — Trigger morning broadcast now
/evening — Trigger evening broadcast now
/news — Latest crypto news
/war — Geopolitical update
/ta — Technical analysis
/motivation — Morning motivation
/status — Bot status`);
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
