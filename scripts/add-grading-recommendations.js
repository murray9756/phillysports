import Anthropic from "@anthropic-ai/sdk";
import { MongoClient } from "mongodb";

const anthropic = new Anthropic();
const client = new MongoClient(process.env.MONGODB_URI);
await client.connect();
const cards = client.db("phillysports").collection("cards");

// Get all murray44 RAW cards only (title ends with "Raw")
const list = await cards.find({
  ownerUsername: "murray44",
  title: /Raw$/i,
  "gradingAdvice.recommendation.expectedGrade.mostLikely": { $exists: true },
  "gradingAdvice.recommendation.shouldGrade": { $exists: false }
}).toArray();

console.log("Adding recommendations to", list.length, "cards\n");

const GRADING_COST = 30; // PSA economy

let ok = 0, errs = 0;

for (let i = 0; i < list.length; i++) {
  const card = list[i];
  const grade = card.gradingAdvice?.recommendation?.expectedGrade?.mostLikely || 7;

  try {
    const r = await anthropic.messages.create({
      model: "claude-sonnet-5-6",
      max_tokens: 1024,
      thinking: { type: "adaptive" },
      output_config: { effort: "low" },
      messages: [{ role: "user", content: [
        { type: "text", text: `Sports card grading ROI analysis.

Card: ${card.title}
Year: ${card.attributes?.year || "unknown"}
Expected PSA grade: ${grade}
Grading cost: $${GRADING_COST}

Estimate the PSA 10 market value for this card and whether grading makes financial sense.

Reply ONLY with JSON (no markdown):
{"psa10Value": <number 1-10000>, "shouldGrade": <true/false>, "reason": "<20 words max>"}

Use 0 for psa10Value if card has no meaningful graded market. Consider: player popularity, rookie status, set desirability, vintage premium.` }
      ]}]
    });

    const txt = r.content.find(c => c.type === "text")?.text || "";
    const match = txt.match(/\{[^}]+\}/);
    if (!match) throw new Error("No JSON: " + txt.slice(0, 50));

    const data = JSON.parse(match[0]);
    const psa10 = Number(data.psa10Value) || 0;
    const should = Boolean(data.shouldGrade);
    const reason = String(data.reason || "").slice(0, 100);

    // Calculate ROI
    const expectedValue = grade >= 10 ? psa10 : grade >= 9 ? psa10 * 0.4 : grade >= 8 ? psa10 * 0.15 : psa10 * 0.05;
    const roi = expectedValue > 0 ? Math.round((expectedValue - GRADING_COST) / GRADING_COST * 100) : -100;

    await cards.updateOne({ _id: card._id }, { $set: {
      "gradingAdvice.recommendation.shouldGrade": should,
      "gradingAdvice.recommendation.estimatedPSA10Value": psa10,
      "gradingAdvice.recommendation.expectedValueAtGrade": Math.round(expectedValue),
      "gradingAdvice.recommendation.gradingCost": GRADING_COST,
      "gradingAdvice.recommendation.roi": roi,
      "gradingAdvice.recommendation.valueRationale": reason,
      "gradingAdvice.recommendation.analyzedAt": new Date().toISOString()
    }});

    ok++;
    const symbol = should ? "✓" : "✗";
    console.log(i+1, "/", list.length, symbol, "PSA10=$" + psa10, "Grade=" + grade, card.title?.slice(0, 40));
  } catch (e) {
    errs++;
    console.log(i+1, "/", list.length, "ERR:", e.message?.slice(0, 50));
  }
}

console.log("\n=== DONE ===");
console.log("Analyzed:", ok);
console.log("Errors:", errs);
await client.close();
