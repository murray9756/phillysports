/**
 * Grading advice: is it worth sending a raw card to a grading company? Pure functions.
 *
 * Contributed by the founding collector. Expected value over the likely grades, minus the raw value and the cost of
 * grading. All four rules must be met, otherwise the advice is "not graded": raw value, confidence, expected gain,
 * and the chance of at least breaking even.
 *
 * FEES are PLACEHOLDERS (as of 2026-12-12). Grading companies change them often: check them before relying on
 * "should be graded".
 */

import { cents, isNum } from './valuation.js';

const RULES = { minNetGain: 25, minGainPerCost: 1, minChance: 0.6, minRawValue: 10, minConfidence: 0.35, minGradedValues: 2 };

const FEES_AS_OF = '2026-12-12';
const SHIPPING = 10; // per card
/** [tier, fee, highest declared value (null = no limit)], cheapest first */
const FEES = {
    PSA: {
        url: 'https://www.psacard.com/pricing',
        tiers: [['Value', 33, 500], ['Value Plus', 50, 500], ['Value Max', 65, 1000], ['Regular', 80, 1500], ['Express', 150, 2500], ['Super Express', 300, 5000], ['Walk-Through', 500, 10000], ['Premium (estimate)', 1000, null]]
    },
    SGC: { url: 'https://gosgc.com/', tiers: [['Standard (placeholder)', 20, 1500], ['Express (placeholder)', 75, null]] },
    BGS: { url: 'https://www.beckett.com/grading', tiers: [['Base (placeholder)', 25, 1000], ['Express (placeholder)', 100, null]] },
    CGC: { url: 'https://www.cgccards.com/', tiers: [['Bulk/Standard (placeholder)', 20, 1000], ['Express (placeholder)', 75, null]] }
};

export function gradingCost(company, declaredValue) {
    const name = Object.hasOwn(FEES, company) ? company : 'PSA';
    const { url, tiers } = FEES[name];
    const [tier, fee] = tiers.find(([, , most]) => most === null || declaredValue <= most);
    const insurance = Math.max(1, declaredValue / 100);
    return {
        company: name, tier, fee, shipping: SHIPPING, insurance: cents(insurance), total: cents(fee + SHIPPING + insurance),
        currency: 'USD', asOf: FEES_AS_OF, verifyBeforeUse: true, url
    };
}

/** Likely grades from a condition estimate such as { estimate: 'VG-EX 4', range: [3, 6] }: nearer to the estimate = more likely. */
export function gradeFromCondition(condition) {
    const range = condition?.range;
    if (!Array.isArray(range) || !isNum(range[0]) || !isNum(range[1])) return null;
    const low = Math.max(1, Math.floor(range[0]));
    const high = Math.min(10, Math.ceil(range[1]));
    if (low > high) return null;
    let mostLikely = Number(/(\d{1,2}(?:\.5)?)(?!.*\d)/.exec(String(condition.estimate ?? ''))?.[1] ?? NaN);
    if (!(mostLikely >= low && mostLikely <= high)) mostLikely = Math.round((low + high) / 2);
    const weights = [];
    for (let grade = low; grade <= high; grade++) weights.push({ grade, w: 1 / (1 + Math.abs(grade - mostLikely)) });
    const sum = weights.reduce((n, x) => n + x.w, 0);
    return {
        mostLikely, low, high, probabilities: weights.map(({ grade, w }) => ({ grade, p: cents(w / sum) })),
        confidence: cents((isNum(condition.confidence) ? condition.confidence : 0.3) * 0.8), source: 'condition-estimate',
        rationale: `derived from the photo condition estimate${condition.estimate ? ` "${condition.estimate}"` : ''}`
    };
}

/** Sold value at a grade: as found, between two known grades, or the nearest known one (never above the highest). */
export function valueAtGrade(grade, points, rawValue) {
    const known = points.filter((p) => isNum(p.grade) && isNum(p.value)).sort((a, b) => a.grade - b.grade);
    const hit = known.find((p) => p.grade === grade);
    if (hit) return { value: hit.value, basis: 'sold' };
    if (grade < known[0].grade) return { value: Math.min(known[0].value, rawValue), basis: 'assumed-raw' };
    const above = known.find((p) => p.grade > grade);
    if (!above) return { value: known[known.length - 1].value, basis: 'capped' };
    const below = known[known.indexOf(above) - 1];
    return { value: below.value + (above.value - below.value) * (grade - below.grade) / (above.grade - below.grade), basis: 'interpolated' };
}

function decide(m) {
    const usd = (v) => `$${v.toFixed(2)}`;
    const no = (rationale) => ({ status: 'not-graded', rationale });
    if (m.rawValue < RULES.minRawValue) return no(`raw value ${usd(m.rawValue)} is below the ${usd(RULES.minRawValue)} floor; grading rarely pays`);
    if (m.confidence < RULES.minConfidence) return no(`assessment confidence ${m.confidence} is below ${RULES.minConfidence}; photos are not enough to judge the grade`);
    if (m.net < m.required) {
        return no(m.net <= 0
            ? `grading cost (${usd(m.cost)}) exceeds the expected gain (expected net ${usd(m.net)})`
            : `expected net gain ${usd(m.net)} is below the required ${usd(m.required)} (cost ${usd(m.cost)})`);
    }
    const chance = `${Math.round(m.chance * 100)}% chance of`;
    if (m.chance < RULES.minChance) return no(`only ${chance} reaching the break-even grade${m.breakEven ? ` (${m.company} ${m.breakEven})` : ''}; too much downside risk`);
    return { status: 'should-grade', rationale: `expected net gain ${usd(m.net)} after ${usd(m.cost)} grading cost; ${chance} ${m.company} ${m.breakEven} or better (break-even)` };
}

/**
 * @param {object} attributes of the card
 * @param {object|null} estimate result of headline() plus `basis`
 * @param {object|null} evidence { company, expectedGrade, valueByGrade }: likely grades and sold values by grade
 */
export function gradingAdvice(attributes, estimate, evidence) {
    const finish = (status, rationale, confidence, recommendation) => ({ status, decidedBy: 'pipeline', recommendation, rationale, confidence: cents(confidence) });

    const g = attributes.grading;
    if (g?.graded === true || attributes.holder === 'slab') {
        const label = [g?.company, g?.grade].filter((x) => x !== null && x !== undefined).join(' ');
        return finish('graded', label ? `already graded (${label})` : 'already graded', 1, null);
    }

    const company = evidence?.company || 'PSA';
    const expectedGrade = evidence?.expectedGrade || gradeFromCondition(attributes.condition);
    const valueByGrade = evidence?.valueByGrade || [];
    const rawValue = estimate && estimate.basis !== 'graded' && isNum(estimate.mid) ? estimate.mid : null;
    const likely = (expectedGrade?.probabilities || []).filter((x) => isNum(x.grade) && isNum(x.p) && x.p >= 0).sort((a, b) => a.grade - b.grade);
    const sum = likely.reduce((n, x) => n + x.p, 0);
    const points = valueByGrade.filter((v) => isNum(v.grade) && isNum(v.value));
    const recommendation = {
        company, expectedGrade: expectedGrade || null, valueByGrade, rawValue, gradingCost: null, expectedValueGraded: null, expectedNetGain: null,
        requiredGain: null, probBreakEven: null, breakEvenGrade: null, downside: null, evByGrade: []
    };

    let missing = null;
    if (rawValue === null) missing = 'no raw value';
    else if (!(sum > 0)) missing = 'no expected grade';
    else if (!points.length) missing = 'no graded sales found';
    else if (points.length < RULES.minGradedValues && !points.some((p) => p.grade === expectedGrade.mostLikely)) missing = 'too few graded sales';
    if (missing) return finish('not-graded', `insufficient sales data to assess (${missing})`, 0, recommendation);

    const at = (grade) => valueAtGrade(grade, points, rawValue);
    const grades = likely.map((x) => ({ grade: x.grade, p: x.p / sum, ...at(x.grade) }));
    const add = (list, f) => list.reduce((n, x) => n + f(x), 0);
    const cost = gradingCost(company, at(expectedGrade.mostLikely ?? grades[grades.length - 1].grade).value);
    const expected = add(grades, (x) => x.p * x.value);
    const net = expected - rawValue - cost.total;
    const all = [...new Set([...grades, ...points].map((x) => x.grade))].sort((a, b) => a - b);
    const breakEven = all.find((grade) => at(grade).value - cost.total >= rawValue) ?? null;
    const chance = breakEven === null ? 0 : add(grades.filter((x) => x.grade >= breakEven), (x) => x.p);
    const lowest = isNum(expectedGrade.low) ? expectedGrade.low : grades[0].grade;
    const covered = add(grades.filter((x) => x.basis === 'sold' || x.basis === 'interpolated'), (x) => x.p);
    const confidence = Math.min(isNum(expectedGrade.confidence) ? expectedGrade.confidence : 0.3, isNum(estimate.confidence) ? estimate.confidence : 0.5, Math.max(0.1, covered));
    const required = cents(Math.max(RULES.minNetGain, RULES.minGainPerCost * cost.total));

    const { status, rationale } = decide({ rawValue, net, required, cost: cost.total, chance, breakEven, confidence: cents(confidence), company });
    return finish(status, rationale, confidence, {
        ...recommendation,
        gradingCost: cost,
        expectedValueGraded: cents(expected),
        expectedNetGain: cents(net),
        requiredGain: required,
        probBreakEven: cents(chance),
        breakEvenGrade: breakEven,
        downside: { grade: lowest, value: cents(at(lowest).value), netLoss: cents(rawValue + cost.total - at(lowest).value) },
        evByGrade: grades.map((x) => ({ grade: x.grade, p: cents(x.p), value: cents(x.value), basis: x.basis }))
    });
}
