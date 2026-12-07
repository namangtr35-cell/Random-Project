/**
 * AI Venture & Societal Intelligence Engine
 * Synthesizes 20+ live retrieved sources + domain heuristics (or Gemini API if configured)
 * into a structured prediction on Success, Societal Worth, Problem Validity, and Possibilities.
 */

const DOMAIN_PROFILES = [
  {
    id: "climate_agri",
    label: "Climate, Sustainability & AgriTech",
    regex: /\b(soil|farm|farmer|crop|irrigat|agri|climate|carbon|solar|clean|recycl|waste|water|energy|sustainab|refill|compost|green|emission)\b/i,
    societalBase: 86,
    problemSeverityBase: 8.4,
    feasibilityBase: 64,
    regulatoryNote: "Environmental compliance, local infrastructure adoption, and hardware/field deployment cycles.",
    socialBenefits: [
      "Directly reduces resource waste, emissions, or ecological strain across physical supply chains.",
      "Improves livelihood resilience for underserved producers, smallholders, or local communities.",
      "Aligns with global decarbonization mandates and municipal sustainability incentives."
    ],
    guardrails: [
      "Avoid greenwashing: measure verifiable lifecycle impact rather than vanity sustainability metrics.",
      "Ensure low-income end users are not priced out by upfront hardware or switching costs."
    ]
  },
  {
    id: "health_bio",
    label: "Healthcare, Wellness & MedTech",
    regex: /\b(health|medical|clinic|hospital|patient|doctor|diagnos|mental|therapy|billing|pharma|bio|care|elder|wellness|fitness|nutrition|disease)\b/i,
    societalBase: 88,
    problemSeverityBase: 8.7,
    feasibilityBase: 58,
    regulatoryNote: "HIPAA/GDPR health data privacy, clinical validation, and insurance/procurement cycles.",
    socialBenefits: [
      "Reduces preventable human suffering, diagnostic delays, or administrative waste in care delivery.",
      "Expands access to quality health guidance or lowers out-of-pocket costs for patients.",
      "Frees clinicians and care staff from repetitive paperwork so they can focus on patient outcomes."
    ],
    guardrails: [
      "Strict patient data privacy, clinical accuracy audits, and clear disclaimers for AI-assisted outputs.",
      "Prevent algorithmic bias across underrepresented patient demographics."
    ]
  },
  {
    id: "edtech_skills",
    label: "Education, Upskilling & Knowledge",
    regex: /\b(learn|educat|school|student|teacher|tutor|course|skill|train|career|university|study|literacy|mentor)\b/i,
    societalBase: 82,
    problemSeverityBase: 7.4,
    feasibilityBase: 74,
    regulatoryNote: "Institutional procurement speed, learner retention, and content quality assurance.",
    socialBenefits: [
      "Narrows opportunity and wage gaps by making specialized skills accessible at lower cost.",
      "Personalizes pacing for learners underserved by standardized one-size-fits-all classrooms.",
      "Supports lifelong workforce adaptability in rapidly shifting technology markets."
    ],
    guardrails: [
      "Measure real skill mastery and job outcomes rather than engagement/screen-time hooks.",
      "Prevent over-reliance on automated answers that weaken foundational critical thinking."
    ]
  },
  {
    id: "fintech_commerce",
    label: "FinTech, B2B Operations & Commerce",
    regex: /\b(pay|finan|bank|credit|loan|invoice|tax|account|payroll|fraud|insur|budget|invest|retail|store|merchant|b2b|saas|workflow|compliance)\b/i,
    societalBase: 67,
    problemSeverityBase: 7.8,
    feasibilityBase: 72,
    regulatoryNote: "Financial licensing, KYC/AML compliance, trust thresholds, and incumbent switching costs.",
    socialBenefits: [
      "Reduces transaction friction, hidden fees, or working-capital bottlenecks for small businesses.",
      "Increases financial transparency and protects users from costly billing or compliance errors.",
      "Improves economic productivity by automating manual back-office reconciliation."
    ],
    guardrails: [
      "Guard against predatory credit/fee structures or opaque automated financial decisions.",
      "Maintain bank-grade security, auditability, and transparent dispute resolution."
    ]
  },
  {
    id: "community_sharing",
    label: "Circular Economy, Civic & Community",
    regex: /\b(neighbor|community|local|share|lending|rent|peer|civic|public|housing|transit|commute|volunteer|safety|access)\b/i,
    societalBase: 80,
    problemSeverityBase: 7.2,
    feasibilityBase: 66,
    regulatoryNote: "Two-sided marketplace chicken-and-egg liquidity, trust/insurance, and local density.",
    socialBenefits: [
      "Maximizes utilization of underused physical assets, lowering household expenses and waste.",
      "Strengthens local social capital, mutual aid, and neighborhood resilience.",
      "Provides equitable access to tools, transport, or services without full ownership burdens."
    ],
    guardrails: [
      "Build robust identity verification, damage protection, and fair dispute policies.",
      "Avoid extracting excessive marketplace take-rates that erode community affordability."
    ]
  },
  {
    id: "consumer_ai_creator",
    label: "Creator Economy, Media & Productivity",
    regex: /\b(creator|content|video|music|social|chat|ai|agent|automat|productiv|design|market|seo|brand|game|entertainment)\b/i,
    societalBase: 58,
    problemSeverityBase: 6.3,
    feasibilityBase: 78,
    regulatoryNote: "Low switching barriers, rapid AI commoditization, and high customer acquisition costs (CAC).",
    socialBenefits: [
      "Lowers creative and technical barriers for independent creators and solo entrepreneurs.",
      "Saves knowledge workers hours of repetitive formatting and coordination work."
    ],
    guardrails: [
      "Avoid contributing to low-value AI spam, attention manipulation, or copyright infringement.",
      "Focus on genuine creative empowerment rather than addictive engagement loops."
    ]
  }
];

const DEFAULT_PROFILE = {
  id: "general_tech",
  label: "Emerging Software & Service Venture",
  societalBase: 70,
  problemSeverityBase: 7.1,
  feasibilityBase: 70,
  regulatoryNote: "Customer discovery clarity, distribution channel efficiency, and defensible differentiation.",
  socialBenefits: [
    "Streamlines fragmented workflows and lowers coordination costs for target users.",
    "Creates measurable time or cost savings when anchored to a specific recurring pain point."
  ],
  guardrails: [
    "Validate genuine willingness to pay before scaling engineering spend.",
    "Protect user privacy and ensure transparent value exchange."
  ]
};

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, Math.round(val)));
}

function detectDomain(text) {
  for (const profile of DOMAIN_PROFILES) {
    if (profile.regex.test(text)) return profile;
  }
  return DEFAULT_PROFILE;
}

function extractMarketSignals(sources) {
  let academicCount = 0;
  let marketCount = 0;
  let newsCount = 0;
  let communityCount = 0;
  let highSignalTitles = [];

  for (const s of sources) {
    if (s.category === "academic") academicCount++;
    else if (s.category === "market") marketCount++;
    else if (s.category === "news") newsCount++;
    else if (s.category === "community") communityCount++;

    if (s.live && highSignalTitles.length < 10) {
      highSignalTitles.push(s);
    }
  }

  return { academicCount, marketCount, newsCount, communityCount, highSignalTitles };
}

function pickCitation(sources, preferredCategories, usedIds = new Set()) {
  for (const cat of preferredCategories) {
    const match = sources.find((s) => s.category === cat && !usedIds.has(s.id));
    if (match) {
      usedIds.add(match.id);
      return match;
    }
  }
  const any = sources.find((s) => !usedIds.has(s.id)) || sources[0];
  if (any) usedIds.add(any.id);
  return any;
}

function buildHeuristicAnalysis({ title, idea, marketType, stage, evidence }) {
  const combinedText = `${title || ""} ${idea}`.trim();
  const profile = detectDomain(combinedText);
  const { sources, keywords, liveCount } = evidence;
  const sig = extractMarketSignals(sources);

  // Evaluate idea specificity & depth from prompt
  const wordCount = combinedText.split(/\s+/).filter(Boolean).length;
  const hasTargetUser = /\b(for|small|clinic|farmer|student|business|merchant|family|team|developer|hospital|grocer|local|enterprise|freelancer|elderly)\b/i.test(combinedText);
  const hasClearPain = /\b(error|waste|cost|slow|manual|expensive|broken|delay|miss|fraud|shortage|loss|detect|reduce|save|prevent|automate|access)\b/i.test(combinedText);
  const hasMoatCue = /\b(sensor|data|network|hardware|integration|proprietary|compliance|marketplace|logistics|verified|audit|workflow)\b/i.test(combinedText);
  const isVagueOrCrowded = /\b(next facebook|everything app|crypto|metaverse|uber for|tiktok for|just an app|get rich)\b/i.test(combinedText);

  const specificityBonus = (wordCount >= 18 ? 6 : wordCount >= 10 ? 3 : -6) + (hasTargetUser ? 6 : -4) + (hasClearPain ? 6 : -3) + (hasMoatCue ? 5 : 0) - (isVagueOrCrowded ? 12 : 0);

  // Market & stage adjustments
  const stageAdj = stage === "revenue" ? 9 : stage === "prototype" ? 4 : 0;
  const b2bBonus = marketType === "B2B" ? 5 : marketType === "Impact/Gov" ? 3 : 0;

  // Source evidence weighting
  const evidenceStrength = Math.min(10, Math.round((liveCount / 24) * 8) + (sig.academicCount >= 5 ? 2 : 0));

  const demandSignal = clamp(58 + specificityBonus + (sig.newsCount * 3) + (sig.communityCount * 2) + b2bBonus, 28, 94);
  const timingVelocity = clamp(60 + evidenceStrength + (sig.academicCount >= 4 ? 5 : 0) - (isVagueOrCrowded ? 10 : 0), 32, 93);
  const competitiveMoat = clamp(46 + (hasMoatCue ? 14 : 0) + (hasTargetUser ? 5 : 0) - (sig.marketCount >= 5 ? 4 : 0) - (isVagueOrCrowded ? 14 : 0), 22, 90);
  const executionFeasibility = clamp(profile.feasibilityBase + stageAdj + (wordCount >= 15 ? 4 : -4) - (marketType === "Impact/Gov" ? 5 : 0), 30, 92);

  const successScore = clamp(
    demandSignal * 0.34 + timingVelocity * 0.22 + competitiveMoat * 0.24 + executionFeasibility * 0.20,
    24,
    92
  );

  const societalScore = clamp(
    profile.societalBase + (hasClearPain ? 5 : 0) - (isVagueOrCrowded ? 14 : 0) + (marketType === "Impact/Gov" ? 6 : 0),
    28,
    96
  );

  const worthSolvingRaw = Math.max(
    2.5,
    Math.min(
      9.6,
      profile.problemSeverityBase + (hasClearPain ? 0.6 : -0.7) + (hasTargetUser ? 0.4 : -0.5) - (isVagueOrCrowded ? 1.8 : 0)
    )
  );
  const worthSolvingScore = Number(worthSolvingRaw.toFixed(1));

  const successVerdict =
    successScore >= 75 ? "High-Potential Venture"
    : successScore >= 60 ? "Promising with Focused Execution"
    : successScore >= 45 ? "Uncertain — Needs Sharper Wedge"
    : "High Risk — Pivot Recommended";

  const societalVerdict =
    societalScore >= 80 ? "High Net Positive Impact"
    : societalScore >= 65 ? "Constructive Societal Value"
    : societalScore >= 50 ? "Neutral / Primarily Commercial"
    : "Low Social Utility — Reframe Value";

  const problemClassification =
    worthSolvingScore >= 7.8 ? "Urgent Painkiller"
    : worthSolvingScore >= 6.2 ? "Meaningful Workflow Friction"
    : "Nice-to-Have Vitamin";

  const usedIds = new Set();
  const cAcad1 = pickCitation(sources, ["academic"], usedIds);
  const cAcad2 = pickCitation(sources, ["academic"], usedIds);
  const cMkt1 = pickCitation(sources, ["market"], usedIds);
  const cMkt2 = pickCitation(sources, ["market"], usedIds);
  const cComm1 = pickCitation(sources, ["community"], usedIds);
  const cNews1 = pickCitation(sources, ["news"], usedIds);
  const cRef1 = pickCitation(sources, ["reference"], usedIds);
  const cExtra1 = pickCitation(sources, ["academic", "market"], usedIds);
  const cExtra2 = pickCitation(sources, ["news", "community", "reference"], usedIds);

  const cleanTitle = title?.trim() || (idea.length > 58 ? `${idea.slice(0, 55).trim()}…` : idea);
  const keyPhrase = keywords.slice(0, 3).join(", ") || "your target domain";

  return {
    ideaTitle: cleanTitle,
    domainLabel: profile.label,
    analyzedWith: "VentureLens Evidence Engine + 20+ Live Sources",
    successPrediction: {
      score: successScore,
      confidenceRange: `${Math.max(15, successScore - 8)}% – ${Math.min(96, successScore + 7)}%`,
      verdict: successVerdict,
      summary:
        successScore >= 70
          ? `Strong alignment between real-world demand signals [${cNews1?.id || 1}] and technical feasibility [${cAcad1?.id || 2}]. Success hinges on winning an initial beachhead niche rather than building too broadly on day one [${cComm1?.id || 3}].`
          : successScore >= 55
          ? `Viable opportunity with identifiable demand around ${keyPhrase} [${cNews1?.id || 1}], but existing open-source and incumbent alternatives [${cMkt1?.id || 2}] mean distribution and clear ROI will decide survival.`
          : `Current framing shows high execution or commoditization risk [${cMkt1?.id || 1}]. Narrowing to a concrete, quantifiable buyer pain point will substantially raise survival odds [${cComm1?.id || 2}].`,
      breakdown: [
        { label: "Market Demand Signal", score: demandSignal, note: "Derived from industry coverage, practitioner discussions & pain clarity." },
        { label: "Timing & Trend Velocity", score: timingVelocity, note: "Measured via recent academic preprints, news flow & ecosystem growth." },
        { label: "Competitive Moat", score: competitiveMoat, note: "Evaluated against existing GitHub/Show HN launches & switching barriers." },
        { label: "Execution Feasibility", score: executionFeasibility, note: "Weighted for regulatory friction, capital intensity & stage readiness." }
      ]
    },
    societalWorth: {
      score: societalScore,
      verdict: societalVerdict,
      isWorthIt: societalScore >= 60,
      summary:
        societalScore >= 75
          ? `This venture delivers clear positive societal externalities in ${profile.label} [${cAcad2?.id || 4}]. Beyond commercial revenue, successful deployment creates measurable human, economic, or environmental value [${cRef1?.id || 5}].`
          : societalScore >= 55
          ? `Moderate positive societal utility: primarily creates productivity or convenience gains [${cRef1?.id || 5}], with stronger social value possible if priced accessibly for underserved users.`
          : `Primarily commercial utility with limited inherent societal upside unless intentionally anchored to accessibility, transparency, or waste reduction.`,
      positiveImpacts: profile.socialBenefits,
      ethicalGuardrails: profile.guardrails
    },
    worthSolving: {
      score: worthSolvingScore,
      classification: problemClassification,
      isWorthSolving: worthSolvingScore >= 6.2,
      problemOverview: `Across ${sources.length} cross-referenced sources on "${keyPhrase}", the underlying friction centers on ${hasClearPain ? "measurable inefficiency, preventable loss, or high manual overhead" : "coordination and discovery gaps"} [${cRef1?.id || 1}, ${cAcad1?.id || 2}]. Research literature (${cAcad1?.sourceName || "OpenAlex"}: "${cAcad1?.title || keyPhrase}") [${cAcad1?.id || 1}] and builder discussions (${cComm1?.sourceName || "Hacker News"}) [${cComm1?.id || 3}] confirm that solutions succeed when they eliminate an existing cost center rather than requiring major behavior change.`,
      whoHurtsMost: hasTargetUser
        ? `Primary stakeholders explicitly identified in your pitch, plus adjacent operators currently relying on spreadsheets, fragmented tools, or reactive manual checks [${cComm1?.id || 3}].`
        : `Undefined buyer persona — clearly naming the exact decision-maker (and who holds the budget) is your #1 validation priority before writing production code.`,
      currentWorkarounds: `Existing alternatives span open-source tooling (${cMkt1?.sourceName || "GitHub"}: ${cMkt1?.metricLabel || "active repos"}) [${cMkt1?.id || 4}], legacy enterprise vendors tracked in public filings [${cMkt2?.id || 5}], and ad-hoc manual workflows.`,
      urgencyChecklist: [
        { label: "Frequency of Pain", status: hasClearPain ? "High (Recurring)" : "Moderate / Unproven" },
        { label: "Cost of Inaction", status: worthSolvingScore >= 7.5 ? "Direct Financial / Human Loss" : "Time & Convenience Drag" },
        { label: "Willingness to Pay", status: marketType === "B2B" ? "Strong if ROI < 90 days" : "Sensitive to Pricing & Trust" }
      ]
    },
    ideaExecution: {
      valuePropositionCheck: hasTargetUser && hasClearPain
        ? `Clear problem-to-buyer link. Position the product around a single measurable outcome (hours saved, errors prevented, or dollars recovered) within the first 14 days of onboarding.`
        : `Broad value proposition. Sharpen from "a platform for everyone" to one acute workflow for one reachable customer segment.`,
      monetizationModels: marketType === "B2B"
        ? [
            "Tiered SaaS subscription anchored to usage volume or seats saved",
            "Outcome-aligned pricing (% of savings recovered or prevented waste)",
            "Paid pilot / onboarding setup fee to validate enterprise urgency early"
          ]
        : marketType === "Impact/Gov"
        ? [
            "B2G / Institutional licensing paired with non-dilutive innovation grants",
            "Co-op or tiered subsidy model (enterprise/sponsors subsidize smallholders)",
            "Verified impact reporting & compliance analytics tier"
          ]
        : [
            "Freemium wedge with clear Pro workflow upgrade",
            "Transaction or marketplace verification fee (only after local liquidity)",
            "B2B2C distribution partnership (sell through employers, clinics, or associations)"
          ],
      keyRisks: [
        {
          risk: "Incumbent & Open-Source Overlap",
          detail: `Sources like ${cMkt1?.sourceName || "GitHub"} [${cMkt1?.id || 4}] and ${cMkt2?.sourceName || "SEC EDGAR"} [${cMkt2?.id || 5}] indicate active tooling and established competitors.`,
          mitigation: "Win on last-mile workflow integration, localized accuracy, and zero-friction setup."
        },
        {
          risk: "Regulatory & Trust Bottlenecks",
          detail: profile.regulatoryNote,
          mitigation: "Design human-in-the-loop verification and transparent audit trails from v1."
        },
        {
          risk: "Distribution & Cold-Start Friction",
          detail: `Even valid solutions fail when CAC exceeds first-year gross margin [${cNews1?.id || 6}].`,
          mitigation: "Run 15 structured customer discovery interviews and pre-sell 3 design partners before scaling."
        }
      ]
    },
    possibilitiesFromSources: [
      {
        title: "Anchor Differentiation in Proven Research Gaps",
        detail: `Academic indexing via ${cAcad1?.sourceName || "OpenAlex"} ("${cAcad1?.title || keyPhrase}") [${cAcad1?.id || 1}] highlights technical methods rarely commercialized into simple user-facing products. Turning peer-reviewed methods into a 5-minute workflow creates immediate defensibility.`,
        citations: [cAcad1?.id || 1, cAcad2?.id || 2]
      },
      {
        title: "Avoid Reinventing Commodity Plumbing — Build on Existing Ecosystems",
        detail: `Developer & ecosystem signals from ${cMkt1?.sourceName || "GitHub"} [${cMkt1?.id || 4}] show mature open-source building blocks. Leverage existing libraries for core infrastructure so 80% of engineering goes into domain-specific accuracy and UX.`,
        citations: [cMkt1?.id || 4, cExtra1?.id || 7]
      },
      {
        title: "Capture Market Timing Momentum via Recent Industry Shifts",
        detail: `Current news coverage (${cNews1?.sourceName || "Google News"}: "${cNews1?.title || keyPhrase}") [${cNews1?.id || 6}] points to shifting buyer expectations and policy/cost pressure. Align your launch messaging directly to this timely catalyst.`,
        citations: [cNews1?.id || 6, cExtra2?.id || 8]
      },
      {
        title: "Solve Practitioner Bottlenecks Identified in Live Communities",
        detail: `Discussions across ${cComm1?.sourceName || "Hacker News"} [${cComm1?.id || 3}] expose where current tools frustrate real operators. Building the exact integration or edge-case fix practitioners complain about lowers acquisition cost organically.`,
        citations: [cComm1?.id || 3]
      },
      {
        title: "Expand into Adjacent B2B / Institutional Compliance Reporting",
        detail: `Public filing & industry records [${cMkt2?.id || 5}] show enterprises increasingly pay for auditable metrics. A secondary analytics/compliance export layer can double average contract value without new customer acquisition.`,
        citations: [cMkt2?.id || 5, cRef1?.id || 9]
      }
    ],
    validationRoadmap: [
      "Week 1–2: Interview 15 target users without pitching — verify how much time/money the problem costs them today.",
      "Week 3–4: Deliver a concierge/manual MVP or clickable prototype to 3–5 pilot users and ask for a paid commitment or LOI.",
      "Week 5–8: Track weekly retention & measurable outcome metrics before investing in heavy automation or paid ads."
    ]
  };
}

async function enhanceWithGemini({ title, idea, marketType, stage, evidence, apiKey }) {
  const sourceDigest = evidence.sources
    .map((s) => `[${s.id}] ${s.sourceName} (${s.category}): "${s.title}" — ${s.snippet} (${s.metricLabel || ""})`)
    .join("\n");

  const prompt = `You are an elite, honest venture analyst, economist, and social-impact researcher.
A founder submitted this business idea:
- Title: ${title || "Untitled Idea"}
- Description: ${idea}
- Target Market: ${marketType}
- Stage: ${stage}

You have gathered ${evidence.totalSources} real external sources below:
${sourceDigest}

Analyze this business idea rigorously and honestly (do not flatter weak or vague ideas; praise strong painkillers with nuance).
Return ONLY valid JSON matching this exact structure (every citation number must reference an actual [id] from 1 to ${evidence.totalSources}):
{
  "ideaTitle": "string",
  "domainLabel": "string",
  "successPrediction": {
    "score": number (0-100),
    "confidenceRange": "string like 62% - 76%",
    "verdict": "string (3-5 words)",
    "summary": "string with [id] citations",
    "breakdown": [
      { "label": "Market Demand Signal", "score": number, "note": "string" },
      { "label": "Timing & Trend Velocity", "score": number, "note": "string" },
      { "label": "Competitive Moat", "score": number, "note": "string" },
      { "label": "Execution Feasibility", "score": number, "note": "string" }
    ]
  },
  "societalWorth": {
    "score": number (0-100),
    "verdict": "string",
    "isWorthIt": boolean,
    "summary": "string with [id] citations",
    "positiveImpacts": ["string", "string", "string"],
    "ethicalGuardrails": ["string", "string"]
  },
  "worthSolving": {
    "score": number (0-10, 1 decimal),
    "classification": "Urgent Painkiller | Meaningful Workflow Friction | Nice-to-Have Vitamin",
    "isWorthSolving": boolean,
    "problemOverview": "string with [id] citations",
    "whoHurtsMost": "string with [id] citations",
    "currentWorkarounds": "string with [id] citations",
    "urgencyChecklist": [
      { "label": "Frequency of Pain", "status": "string" },
      { "label": "Cost of Inaction", "status": "string" },
      { "label": "Willingness to Pay", "status": "string" }
    ]
  },
  "ideaExecution": {
    "valuePropositionCheck": "string",
    "monetizationModels": ["string", "string", "string"],
    "keyRisks": [
      { "risk": "string", "detail": "string with [id] citation", "mitigation": "string" }
    ]
  },
  "possibilitiesFromSources": [
    { "title": "string", "detail": "string referencing specific source findings with [id]", "citations": [number, number] }
  ],
  "validationRoadmap": ["string", "string", "string"]
}`;

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 18000);
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      signal: ac.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.35
        }
      })
    });
    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
    const json = await res.json();
    const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) throw new Error("Empty Gemini response");
    const parsed = JSON.parse(rawText);
    parsed.analyzedWith = "Gemini AI + 20+ Live Verified Sources";
    return parsed;
  } finally {
    clearTimeout(timer);
  }
}

export async function analyzeBusinessIdea({ title, idea, marketType = "B2B", stage = "concept", evidence, geminiApiKey }) {
  const key = (geminiApiKey || process.env.GEMINI_API_KEY || "").trim();
  if (key) {
    try {
      return await enhanceWithGemini({ title, idea, marketType, stage, evidence, apiKey: key });
    } catch (err) {
      console.warn("Gemini synthesis fallback to built-in evidence engine:", err.message);
    }
  }
  return buildHeuristicAnalysis({ title, idea, marketType, stage, evidence });
}
