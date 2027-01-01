import Anthropic from "@anthropic-ai/sdk";
import { MongoClient } from "mongodb";

const anthropic = new Anthropic();
const client = new MongoClient(process.env.MONGODB_URI);
await client.connect();
const cards = client.db("phillysports").collection("cards");

const list = await cards.find({
  ownerUsername: "murray44",
  "images.front.renditions.md": { $exists: true },
  "gradingAdvice.recommendation.expectedGrade.probabilities": { $exists: false }
}).limit(5).toArray();

console.log("Testing", list.length, "cards...\n");

for (const card of list) {
  const url = card.images.front.renditions.md;
  console.log("Card:", card.title?.slice(0,50));

  try {
    const res = await fetch(url);
    console.log("Fetch:", res.status, res.statusText);

    if (res.status !== 200) {
      console.log("FETCH FAILED\n");
      continue;
    }

    const buf = await res.arrayBuffer();
    console.log("Size:", buf.byteLength, "bytes");

    const b64 = Buffer.from(buf).toString("base64");

    // claude-sonnet-5-6 with adaptive thinking and low effort
    const r = await anthropic.messages.create({
      model: "claude-sonnet-5-6",
      max_tokens: 1024,
      thinking: { type: "adaptive" },
      output_config: { effort: "low" },
      messages: [{ role: "user", content: [
        { type: "image", source: { type: "base64", media_type: "image/webp", data: b64 }},
        { type: "text", text: "Sports card condition. Reply ONLY with 5 numbers 1-10 separated by commas: centering,corners,edges,surface,likelyPSAgrade. Example: 8,7,8,9,8" }
      ]}]
    });

    console.log("Full response:", JSON.stringify(r.content, null, 2));
    const txt = r.content.find(c => c.type === "text")?.text || "";
    console.log("Response:", txt);
    const nums = txt.match(/\d+/g);
    console.log("Numbers:", nums);
    console.log("");
  } catch (e) {
    console.log("ERROR:", e.message);
    console.log("");
  }
}

await client.close();
