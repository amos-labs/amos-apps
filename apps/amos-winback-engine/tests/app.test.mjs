import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { GET as healthGet } from "../src/app/api/health/route.ts";
import {
  GET as opportunitiesGet,
  PATCH as opportunitiesPatch,
  POST as opportunitiesPost,
} from "../src/app/api/opportunities/route.ts";
import { GET as mcpGet, POST as mcpPost } from "../src/app/api/mcp/route.ts";
import { resetStore } from "../src/lib/store.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

beforeEach(() => {
  resetStore();
});

describe("Health endpoint", () => {
  it("returns 200 with service metadata", async () => {
    const res = await healthGet();
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.service, "amos-winback-engine");
    assert.equal(body.version, "1.0.0");
    assert.equal(body.product_shape, "standalone-app");
    assert.equal(body.ecosystem, "amos");
  });
});

describe("Agent-readable discovery & deploy assets", () => {
  it("ships valid public/.well-known/agent.json with required keys", () => {
    const filePath = path.join(ROOT, "public/.well-known/agent.json");
    assert.ok(fs.existsSync(filePath), "agent.json must exist");
    const card = JSON.parse(fs.readFileSync(filePath, "utf8"));

    const requiredKeys = [
      "name",
      "slug",
      "description",
      "version",
      "product_shape",
      "ecosystem",
      "pricing",
      "capabilities",
      "mcp_endpoint",
      "mcp_tools",
      "auth_contract",
      "governance_rails",
      "entrypoints",
      "ecosystem_links",
    ];
    for (const key of requiredKeys) {
      assert.ok(key in card, `agent.json missing required key: ${key}`);
    }

    assert.equal(card.slug, "amos-winback-engine");
    assert.equal(card.product_shape, "standalone-app");
    assert.equal(card.ecosystem, "amos");
    assert.equal(card.mcp_endpoint, "/api/mcp");
    assert.equal(card.mcp_tools.length, 4);
    assert.equal(card.governance_rails.human_in_the_loop_required, true);
    assert.equal(card.ecosystem_links.amos_labs, "https://amoslabs.com");
    assert.equal(
      card.ecosystem_links.amos_marketplace,
      "https://marketplace.amoslabs.com"
    );
    assert.equal(
      card.ecosystem_links.amos_whitepaper,
      "https://github.com/amos-labs/.github/blob/main/WHITEPAPER.md"
    );
  });

  it("ships complete public/llms.txt and public/agent-context.md", () => {
    const llmsPath = path.join(ROOT, "public/llms.txt");
    const contextPath = path.join(ROOT, "public/agent-context.md");
    assert.ok(fs.existsSync(llmsPath), "llms.txt must exist");
    assert.ok(fs.existsSync(contextPath), "agent-context.md must exist");

    const llms = fs.readFileSync(llmsPath, "utf8");
    const ctx = fs.readFileSync(contextPath, "utf8");

    assert.match(llms, /amos-winback-engine/);
    assert.match(llms, /queue_review_request/);
    assert.match(llms, /https:\/\/amoslabs\.com/);

    assert.match(ctx, /POST \/api\/mcp/);
    assert.match(ctx, /Stripe Connect/);
    assert.match(ctx, /Daily AI Operating SOP/);
  });

  it("ships amos.yaml and ECR-backed Dockerfile", () => {
    const amosYaml = fs.readFileSync(path.join(ROOT, "amos.yaml"), "utf8");
    const dockerfile = fs.readFileSync(path.join(ROOT, "Dockerfile"), "utf8");
    assert.match(amosYaml, /name: amos-winback-engine/);
    assert.match(amosYaml, /path: \/api\/health/);
    assert.match(dockerfile, /FROM public\.ecr\.aws\/docker\/library\/node:20-alpine/);
    assert.doesNotMatch(dockerfile, /^FROM node:20-alpine/m);
  });
});

describe("MCP JSON-RPC 2.0 endpoint", () => {
  it("supports GET discovery and JSON-RPC initialize + tools/list", async () => {
    const getRes = await mcpGet();
    assert.equal(getRes.status, 200);
    const getBody = await getRes.json();
    assert.equal(getBody.name, "amos-winback-engine");
    assert.equal(getBody.tools.length, 4);

    const initRes = await mcpPost(
      new Request("http://localhost:3000/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
      })
    );
    const initJson = await initRes.json();
    assert.equal(initJson.jsonrpc, "2.0");
    assert.equal(initJson.id, 1);
    assert.equal(initJson.result.serverInfo.name, "amos-winback-engine");

    const listRes = await mcpPost(
      new Request("http://localhost:3000/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
      })
    );
    const listJson = await listRes.json();
    const names = listJson.result.tools.map((t) => t.name);
    assert.deepEqual(names, [
      "list_winback_candidates",
      "queue_review_request",
      "queue_quote_winback",
      "get_monday_scorecard",
    ]);
  });

  it("executes all 4 MCP tools and queues drafts without auto-sending", async () => {
    // 1. list_winback_candidates
    const listCall = await mcpPost(
      new Request("http://localhost:3000/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 10,
          method: "tools/call",
          params: {
            name: "list_winback_candidates",
            arguments: { type: "dead_quote", min_age_days: 30 },
          },
        }),
      })
    );
    const listData = (await listCall.json()).result.structuredContent;
    assert.ok(listData.count >= 3, "Should find 30+ day dead quotes");

    // 2. queue_review_request
    const reviewCall = await mcpPost(
      new Request("http://localhost:3000/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 11,
          method: "tools/call",
          params: {
            name: "queue_review_request",
            arguments: { opportunity_id: "opp_job_101", channel: "sms" },
          },
        }),
      })
    );
    const reviewData = (await reviewCall.json()).result.structuredContent;
    assert.equal(reviewData.queued, true);
    assert.equal(reviewData.requiresOwnerApproval, true);
    assert.equal(reviewData.draft.status, "pending_approval");
    assert.equal(reviewData.draft.requestedBy, "amos_mcp");

    // 3. queue_quote_winback
    const quoteCall = await mcpPost(
      new Request("http://localhost:3000/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 12,
          method: "tools/call",
          params: {
            name: "queue_quote_winback",
            arguments: {
              opportunity_id: "opp_quote_201",
              channel: "email",
              offer_summary: "priority roof install + $400 hail deductible credit",
            },
          },
        }),
      })
    );
    const quoteData = (await quoteCall.json()).result.structuredContent;
    assert.equal(quoteData.queued, true);
    assert.equal(quoteData.draft.channel, "email");
    assert.match(quoteData.draft.body, /\$400 hail deductible credit/);

    // 4. get_monday_scorecard
    const scoreCall = await mcpPost(
      new Request("http://localhost:3000/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 13,
          method: "tools/call",
          params: { name: "get_monday_scorecard", arguments: {} },
        }),
      })
    );
    const scorecard = (await scoreCall.json()).result.structuredContent;
    assert.equal(scorecard.messagesAwaitingApproval, 5); // 3 seeded + 2 newly queued
    assert.equal(scorecard.deadQuotesRevivedUsd, 11850);
  });

  it("returns clean JSON-RPC error codes for unknown methods and bad params", async () => {
    const unknownRes = await mcpPost(
      new Request("http://localhost:3000/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 99, method: "nope/unknown" }),
      })
    );
    const unknownJson = await unknownRes.json();
    assert.equal(unknownJson.error.code, -32601);

    const badParamRes = await mcpPost(
      new Request("http://localhost:3000/api/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 100,
          method: "tools/call",
          params: { name: "queue_review_request", arguments: {} },
        }),
      })
    );
    const badParamJson = await badParamRes.json();
    assert.equal(badParamJson.error.code, -32602);
  });
});

describe("Opportunities REST API & Governed Approval Workflow", () => {
  it("runs full lifecycle: POST missed call -> queue -> approve -> mark quote won", async () => {
    // 1. Initial GET
    const initialRes = await opportunitiesGet(
      new Request("http://localhost:3000/api/opportunities")
    );
    assert.equal(initialRes.status, 200);
    const initial = await initialRes.json();
    assert.equal(initial.opportunities.length, 12);
    assert.equal(initial.scorecard.messagesAwaitingApproval, 3);

    // 2. POST new missed call with auto-queued draft
    const createRes = await opportunitiesPost(
      new Request("http://localhost:3000/api/opportunities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "missed_call",
          customerName: "Jordan Alvarez",
          phone: "+1 (214) 555-0190",
          businessLocation: "Apex Roofing — North Dallas",
          serviceType: "Emergency Storm Tarp & Leak Inspection",
          amountUsd: 4800,
          responseSpeedSec: 18,
          autoQueueDraft: true,
          channel: "sms",
        }),
      })
    );
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.opportunity.customerName, "Jordan Alvarez");
    assert.equal(created.draft.status, "pending_approval");
    assert.equal(created.scorecard.messagesAwaitingApproval, 4);

    // 3. Owner approves & sends the staged draft
    const approveRes = await opportunitiesPatch(
      new Request("http://localhost:3000/api/opportunities", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "approve_send",
          draftId: created.draft.id,
          editedBody: "Hi Jordan, Apex Roofing can have a crew out in 45 mins. Reply YES!",
          actor: "Owner Rick",
        }),
      })
    );
    assert.equal(approveRes.status, 200);
    const approved = await approveRes.json();
    assert.equal(approved.draft.status, "approved_sent");
    assert.equal(approved.opportunity.status, "sent");
    assert.match(approved.receipt.id, /^rcpt_/);
    assert.equal(approved.scorecard.messagesAwaitingApproval, 3);

    // 4. Owner skips another pending draft
    const skipRes = await opportunitiesPatch(
      new Request("http://localhost:3000/api/opportunities", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "skip_draft",
          draftId: "drf_501",
          actor: "Owner Rick",
        }),
      })
    );
    assert.equal(skipRes.status, 200);
    const skipped = await skipRes.json();
    assert.equal(skipped.draft.status, "skipped");
    assert.equal(skipped.receipt.action, "draft_skipped");

    // 5. Mark 30-day dead quote won -> scorecard updates revenue immediately
    const wonRes = await opportunitiesPatch(
      new Request("http://localhost:3000/api/opportunities", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "mark_won",
          opportunityId: "opp_quote_201",
        }),
      })
    );
    assert.equal(wonRes.status, 200);
    const won = await wonRes.json();
    assert.equal(won.opportunity.status, "won");
    assert.equal(won.receipt.revenueImpactUsd, 18400);
    assert.equal(won.scorecard.deadQuotesRevivedUsd, 11850 + 18400);
  });
});
