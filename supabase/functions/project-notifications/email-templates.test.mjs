import test from "node:test";
import assert from "node:assert/strict";
import {
  buildNotificationEmail,
  escapeHtml,
  idempotencyKey,
  isValidEmail,
  publicProjectUrl,
} from "./email-templates.mjs";

const siteUrl = "https://civilclub.example";

test("validates email input and escapes HTML content", () => {
  assert.equal(isValidEmail("student@nmit.ac.in"), true);
  assert.equal(isValidEmail("not-an-email"), false);
  assert.equal(isValidEmail("x".repeat(250) + "@x.io"), false);
  assert.equal(escapeHtml(`<script>&"'</script>`), "&lt;script&gt;&amp;&quot;&#39;&lt;/script&gt;");
});

test("approval and rejection templates include the student and supplied rejection reason", () => {
  const approved = buildNotificationEmail({
    event_type: "project_approved",
    recipient_name: "Asha",
    entity_title: "Bridge Model",
  }, siteUrl);
  assert.match(approved.subject, /Approved/);
  assert.match(approved.text, /Dear Asha/);
  assert.match(approved.text, /Bridge Model/);
  assert.match(approved.html, /Civil Club/);

  const rejected = buildNotificationEmail({
    event_type: "project_rejected",
    recipient_name: "Asha",
    entity_title: "Bridge Model",
    rejection_reason: "<revise the calculations>",
  }, siteUrl);
  assert.match(rejected.text, /revise the calculations/);
  assert.match(rejected.html, /&lt;revise the calculations&gt;/);

  const generalRejection = buildNotificationEmail({
    event_type: "project_rejected",
    recipient_name: "Asha",
    entity_title: "Bridge Model",
  }, siteUrl);
  assert.match(generalRejection.text, /encourage you to continue refining/);
});

test("publication email contains a direct project URL and welcome email contains the site URL", () => {
  const url = publicProjectUrl(siteUrl, 42);
  assert.equal(url, "https://civilclub.example/projects.html?project=42");

  const published = buildNotificationEmail({
    event_type: "project_published",
    recipient_name: "Asha",
    entity_title: "Bridge Model",
    project_id: 42,
  }, siteUrl);
  assert.match(published.text, new RegExp(url.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(published.html, /projects\.html\?project=42/);
  assert.match(published.text, new RegExp(siteUrl));
  assert.match(published.html, new RegExp(siteUrl));

  const welcome = buildNotificationEmail({
    event_type: "member_welcome",
    recipient_name: "Asha",
  }, siteUrl);
  assert.match(welcome.text, /Welcome to Civil Club NMIT/);
  assert.match(welcome.text, new RegExp(siteUrl));
});

test("provider idempotency keys are stable and within Resend's length limit", async () => {
  const first = await idempotencyKey("project-published:42:v1:student@nmit.ac.in");
  const second = await idempotencyKey("project-published:42:v1:student@nmit.ac.in");
  assert.equal(first, second);
  assert.ok(first.length <= 256);
  assert.notEqual(first, await idempotencyKey("project-published:42:v2:student@nmit.ac.in"));
});
