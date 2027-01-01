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
}).toArray();

console.log("Assessing", list.length, "cards\n");

let ok = 0, errs = 0;

for (let i = 0; i < list.length; i++) {
  const card = list[i];
  try {
    const res = await fetch(card.images.front.renditions.md);
    const buf = await res.arrayBuffer();
    const b64 = Buffer.from(buf).toString("base64");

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

    const txt = r.content.find(c => c.type === "text")?.text || "";
    const nums = txt.match(/\d+/g);
    if (!nums || nums.length < 5) throw new Error("bad format: " + txt);

    const c = { centering: +nums[0], corners: +nums[1], edges: +nums[2], surface: +nums[3], likely: +nums[4] };
    const low = Math.max(1, c.likely - 1);
    const high = Math.min(10, c.likely + 1);

    await cards.updateOne({ _id: card._id }, { $set: {
      "attributes.condition": {
        estimate: "PSA " + c.likely, range: [low, high],
        centering: c.centering, corners: c.corners, edges: c.edges, surface: c.surface,
        assessedAt: new Date().toISOString(), assessedBy: "ai-vision"
      },
      "gradingAdvice": {
        status: "assessed", decidedBy: "pipeline", confidence: 0.35,
        computedAt: new Date().toISOString(),
        recommendation: {
          company: "PSA",
          expectedGrade: {
            mostLikely: c.likely, low, high,
            probabilities: [
              { grade: low, p: 0.25 },
              { grade: c.likely, p: 0.50 },
              { grade: high, p: 0.25 }
            ],
            rationale: "Centering " + c.centering + "/10, Corners " + c.corners + "/10, Edges " + c.edges + "/10, Surface " + c.surface + "/10",
            source: "ai"
          }
        }
      }
    }});
    ok++;
    console.log(i+1, "/", list.length, "OK:", c.centering + "," + c.corners + "," + c.edges + "," + c.surface + "," + c.likely);
  } catch (e) {
    errs++;
    console.log(i+1, "/", list.length, "ERR:", e.message?.slice(0, 60));
  }
}

console.log("\n=== DONE ===");
console.log("Assessed:", ok);
console.log("Errors:", errs);
await client.close();
