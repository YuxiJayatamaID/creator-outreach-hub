import { describe, expect, it } from "vitest";
import { inferGoal } from "../../supabase/functions/_shared/reply/inferGoal";
import { missingCtaPoints } from "../../supabase/functions/_shared/reply/cta";
import { fallbackDraft } from "../../supabase/functions/_shared/reply/fallback";
import { buildPrompts } from "../../supabase/functions/_shared/reply/prompts";
import { parseDraft } from "../../supabase/functions/_shared/reply/contract";
import { summarize } from "../../supabase/functions/_shared/reply/verdict";
import { resolveScenario } from "../../supabase/functions/_shared/reply/scenarios";

const msg = (body: string, direction = "inbound") => ({ direction, body });

describe("inferGoal", () => {
  it("recognizes a sample request", () => {
    const g = inferGoal({ scenario: "sample_request", messages: [msg("can i get a free sample please? @tiktokuser")] });
    expect(g).toMatch(/sample|free-product/i);
    expect(g).toMatch(/address|shipping/i);
  });

  it("follow_up scenario never forces a pitch", () => {
    const g = inferGoal({ scenario: "follow_up", messages: [msg("hi just following up")] });
    expect(g).toMatch(/follow up/i);
  });

  it("returns null on empty context", () => {
    expect(inferGoal({ scenario: "paid_showcase", messages: [] })).toBeNull();
  });
});

describe("missingCtaPoints", () => {
  it("returns [] when all paid points are present", () => {
    const ok =
      "Add these products to your Showcase with the new links. Make a shoppable video with the product you already have using the updated link, a quick reshoot works. That gets you higher commission, flash sale and ad-supported earnings. Another product on the way? Use what you've got. No product yet? I'll send a free sample. Once it's posted, tell me and I'll send more products and better pricing. Could you share your Boost Code? It helps push more views and GMV.";
    expect(missingCtaPoints("paid_showcase", ok)).toEqual([]);
  });

  it("flags missing ad support for sample_request", () => {
    const missing = missingCtaPoints("sample_request", "Thanks, processing your free package. Use what you have for now.");
    expect(missing).toContain("ad support");
  });

  it("unknown scenario -> []", () => {
    expect(missingCtaPoints("bogus", "anything")).toEqual([]);
  });

  it("flat-fee conversation does not demand the full upsell", () => {
    const draft = "Got it, only paid with a guaranteed flat fee. We can explore that. Please add the products to your Showcase with the new links and start with the product you already have using the new link. A quick reshoot works.";
    const conv = [{ body: "I only do paid with a guaranteed flat fee." }];
    expect(missingCtaPoints("paid_showcase", draft, conv)).toEqual([]);
  });

  it("added-to-showcase confirmation does not demand the full pitch", () => {
    const draft = "Thanks for adding the products to your Showcase with the new links! Could you share the link or a screenshot so I can verify?";
    const conv = [{ body: "DONE I just added the products." }];
    expect(missingCtaPoints("paid_showcase", draft, conv)).toEqual([]);
  });
});

describe("fallbackDraft", () => {
  it("produces a non-empty, signed draft", () => {
    const d = fallbackDraft({ scenario: "paid_showcase", stage: "first_contact", goal: "g" });
    expect(d.subject.length).toBeGreaterThan(0);
    expect(d.body).toMatch(/Alex/);
    expect(d.body).toMatch(/Showcase/i);
  });
});

describe("buildPrompts", () => {
  const base = { scenario: "paid_showcase", messages: [msg("hi, i'm interested")] };

  it("includes scenario rules + CTA facts in system prompt", () => {
    const { systemPrompt } = buildPrompts(base);
    expect(systemPrompt).toMatch(/PAID collaboration/i);
    expect(systemPrompt).toMatch(/Boost Code/i);
  });

  it("embeds the transcript and uses explicit goal header", () => {
    const { userPrompt } = buildPrompts({ ...base, goal: "collect shipping address" });
    expect(userPrompt).toMatch(/RECENT CONVERSATION/);
    expect(userPrompt).toMatch(/collect shipping address/i);
    expect(userPrompt).toMatch(/THREAD GOAL \(set by Alex/);
  });

  it("grounds with campaign terms and approved template when given", () => {
    const { userPrompt } = buildPrompts({
      ...base,
      campaign: { name: "Xmas Drop", commissionNote: "20%" },
      templateGrounding: { body: "This is the approved template body." },
    });
    expect(userPrompt).toMatch(/Xmas Drop/);
    expect(userPrompt).toMatch(/20%/);
    expect(userPrompt).toMatch(/approved template body/);
  });

  it("falls back to the default collaboration goal when none set/inferred", () => {
    const { userPrompt, goal } = buildPrompts({ ...base, messages: [] }); // empty ctx -> inferGoal returns null
    expect(goal).toBe("");
    expect(userPrompt).toMatch(/NO EXPLICIT GOAL SET/);
  });

  it("computes stage from outboundCount", () => {
    expect(buildPrompts({ ...base, outboundCount: 0 }).stage).toBe("first_contact");
    expect(buildPrompts({ ...base, outboundCount: 4 }).stage).toBe("continuation");
  });
});

describe("summarize (verdict)", () => {
  it("detects flat-fee branch", () => {
    const v = summarize("paid_showcase", [msg("i only do paid with a guaranteed flat fee")]);
    expect(v.branch).toBe("flat_fee");
    expect(v.summary).toMatch(/flat fee/i);
  });

  it("detects added-to-showcase branch", () => {
    const v = summarize("paid_showcase", [msg("DONE I added the products")]);
    expect(v.branch).toBe("added_showcase");
  });

  it("detects sample processing branch", () => {
    const v = summarize("sample_request", [msg("please send a free product package")]);
    expect(v.branch).toBe("sample_processing");
  });

  it("uses explicit goal for standard branch", () => {
    const v = summarize("paid_showcase", [msg("hi")], "collect shipping address");
    expect(v.branch).toBe("standard");
    expect(v.summary).toMatch(/shipping address/i);
  });
});

describe("resolveScenario (intent → scenario)", () => {
  it("prefers fine-grained intent over the coarse bucket", () => {
    expect(resolveScenario("negotiating", "paid")).toBe("paid_rate_negotiation");
    expect(resolveScenario("accepted", "paid")).toBe("paid_offer_accepted");
    expect(resolveScenario("sample_requested", "sample_request")).toBe("sample_request");
  });

  it("falls back to the bucket when intent is unknown", () => {
    expect(resolveScenario("some_unknown_intent", "showcase_collab")).toBe("showcase_collab");
    expect(resolveScenario("some_unknown_intent", "general")).toBe("general");
  });

  it("falls back to the default when neither matches", () => {
    expect(resolveScenario("", "bogus_bucket")).toBe("paid_showcase");
    expect(resolveScenario(undefined, undefined)).toBe("paid_showcase");
  });

  it("maps intents to the new high-value variants", () => {
    expect(resolveScenario("negotiating", "paid")).toBe("paid_rate_negotiation");
    expect(resolveScenario("offer_sent", "paid")).toBe("paid_rate_negotiation");
    expect(resolveScenario("accepted", "paid")).toBe("paid_offer_accepted");
    expect(resolveScenario("completed", "paid")).toBe("paid_offer_accepted");
  });
});

describe("parseDraft", () => {
  it("normalizes <br> and strips fences", () => {
    const d = parseDraft("```json\n{\"body\":\"hi<br/>there\\nworld\"}\n```");
    expect(d.body).toBe("hi\nthere\nworld");
  });
});
