import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  buildNotificationEmail,
  idempotencyKey,
  isValidEmail,
} from "./email-templates.mjs";

type AdminRole = "super_admin" | "admin" | "content_manager";
type EventType = "project_approved" | "project_rejected" | "project_published" | "member_welcome";

type NotificationDelivery = {
  id: string;
  event_key: string;
  event_type: EventType;
  project_id: number | null;
  project_submission_id: number | null;
  team_member_id: number | null;
  entity_title: string;
  recipient_name: string;
  recipient_email: string;
  rejection_reason: string | null;
  status: "pending" | "processing" | "accepted" | "failed";
  attempt_count: number;
};

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const frontendUrl = Deno.env.get("FRONTEND_URL")?.replace(/\/$/, "");
const resendApiKey = Deno.env.get("RESEND_API_KEY");
const emailFrom = Deno.env.get("EMAIL_FROM");
const allowedOrigins = (Deno.env.get("ALLOWED_ORIGINS") ?? frontendUrl ?? "")
  .split(",")
  .map((origin) => origin.trim().replace(/\/$/, ""))
  .filter(Boolean);

const projectEvents: EventType[] = [
  "project_approved",
  "project_rejected",
  "project_published",
];
const allEvents: EventType[] = [...projectEvents, "member_welcome"];

const json = (body: unknown, status: number, origin: string) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Vary": "Origin",
    },
  });

function isAdminRole(value: string): value is AdminRole {
  return value === "super_admin" || value === "admin" || value === "content_manager";
}

function canManageProjects(role: AdminRole) {
  return isAdminRole(role);
}

function canManageMembers(role: AdminRole) {
  return role === "super_admin" || role === "admin";
}

function requireInteger(value: unknown, field: string): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new Error(`Invalid ${field}.`);
  }
  return parsed;
}

function requireName(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 160) {
    throw new Error(`Invalid ${field}.`);
  }
  return value.trim();
}

function requireText(value: unknown, field: string, maximum: number): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maximum) {
    throw new Error(`Invalid ${field}.`);
  }
  return value.trim();
}

function optionalText(value: unknown, maximum: number): string | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || value.trim().length > maximum) {
    throw new Error("Invalid optional project field.");
  }
  return value.trim() || null;
}

async function submitProject(service: SupabaseClient, payload: Record<string, unknown>) {
  if (!payload.submission || typeof payload.submission !== "object" || Array.isArray(payload.submission)) {
    throw new Error("Project submission details are required.");
  }
  const submission = payload.submission as Record<string, unknown>;
  const submitterName = requireName(submission.submitter_name, "submitting student name");
  const submitterEmail = typeof submission.submitter_email === "string"
    ? submission.submitter_email.trim().toLowerCase()
    : "";
  if (!isValidEmail(submitterEmail)) throw new Error("Enter a valid submitting student email.");
  if (!Array.isArray(submission.team_members) || submission.team_members.length > 50) {
    throw new Error("Project team must be a list of up to 50 people.");
  }
  const teamMembers = submission.team_members.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error("Invalid project team member.");
    }
    const member = item as Record<string, unknown>;
    const fullName = requireName(member.full_name ?? member.name, "team member name");
    const email = typeof member.email === "string" ? member.email.trim().toLowerCase() : "";
    if (!isValidEmail(email)) throw new Error(`Enter a valid email address for ${fullName}.`);
    return {
      full_name: fullName,
      details: typeof member.details === "string" ? member.details.trim().slice(0, 2000) : fullName,
      member_role: typeof member.member_role === "string"
        ? member.member_role.trim().slice(0, 120)
        : null,
      email,
    };
  });
  const { error } = await service.rpc("submit_civil_project_submission", {
    p_title: requireText(submission.title, "project title", 300),
    p_category: requireText(submission.category, "project category", 120),
    p_description: requireText(submission.description, "project description", 10000),
    p_technologies: optionalText(submission.technologies, 2000),
    p_github_url: optionalText(submission.github_url, 2048),
    p_live_url: optionalText(submission.live_url, 2048),
    p_demo_video_url: optionalText(submission.demo_video_url, 2048),
    p_submitter_name: submitterName,
    p_submitter_email: submitterEmail,
    p_team_members: teamMembers,
  });
  if (error) throw error;
  return { success: true };
}

async function setDeliveryFailure(
  service: SupabaseClient,
  id: string,
  failure: string,
  providerResponse: Record<string, unknown> | null = null,
) {
  const { error } = await service.from("notification_deliveries").update({
    status: "failed",
    last_error: failure.slice(0, 1000),
    provider_response: providerResponse,
    locked_until: null,
    updated_at: new Date().toISOString(),
  }).eq("id", id);
  if (error) throw error;
}

async function sendDelivery(service: SupabaseClient, id: string) {
  const { data: claim, error: claimError } = await service.rpc(
    "claim_civil_notification_delivery",
    { p_delivery_id: id },
  );
  if (claimError) throw claimError;
  const delivery = (Array.isArray(claim) ? claim[0] : claim) as NotificationDelivery | null;
  if (!delivery) return { id, status: "already-claimed" };

  if (!resendApiKey || !emailFrom || !frontendUrl) {
    await setDeliveryFailure(
      service,
      id,
      "Email provider is not configured. Set RESEND_API_KEY, EMAIL_FROM, and FRONTEND_URL.",
    );
    return { id, status: "failed" };
  }
  if (!isValidEmail(delivery.recipient_email)) {
    await setDeliveryFailure(service, id, "Recipient email address is invalid.");
    return { id, status: "failed" };
  }

  try {
    const email = buildNotificationEmail(delivery, frontendUrl);
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": await idempotencyKey(delivery.event_key),
      },
      body: JSON.stringify({
        from: emailFrom,
        to: [delivery.recipient_email],
        subject: email.subject,
        html: email.html,
        text: email.text,
      }),
      signal: AbortSignal.timeout(15000),
    });
    const result = await response.json().catch(() => ({ response_body_unavailable: true }));
    const providerResponse = {
      http_status: response.status,
      body: result,
    };
    if (!response.ok) {
      const providerMessage = typeof result?.message === "string"
        ? result.message
        : `Resend returned HTTP ${response.status}.`;
      await setDeliveryFailure(service, id, providerMessage, providerResponse);
      return { id, status: "failed" };
    }

    const { error: updateError } = await service.from("notification_deliveries")
      .update({
        status: "accepted",
        provider_message_id: typeof result?.id === "string" ? result.id : null,
        provider_response: providerResponse,
        last_error: null,
        locked_until: null,
        accepted_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("status", "processing");
    if (updateError) throw updateError;
    return { id, status: "accepted" };
  } catch (error) {
    await setDeliveryFailure(
      service,
      id,
      error instanceof Error ? error.message : "Email provider request failed.",
    );
    return { id, status: "failed" };
  }
}

async function dispatchPending(service: SupabaseClient, role: AdminRole) {
  const eventTypes = role === "content_manager" ? projectEvents : allEvents;
  const now = new Date().toISOString();
  const [pendingResult, expiredResult] = await Promise.all([
    service.from("notification_deliveries")
      .select("id")
      .eq("status", "pending")
      .in("event_type", eventTypes)
      .order("created_at", { ascending: true })
      .limit(20),
    service.from("notification_deliveries")
      .select("id")
      .eq("status", "processing")
      .lt("locked_until", now)
      .in("event_type", eventTypes)
      .order("created_at", { ascending: true })
      .limit(20),
  ]);
  if (pendingResult.error) throw pendingResult.error;
  if (expiredResult.error) throw expiredResult.error;
  const ids = [...new Set([
    ...(pendingResult.data ?? []).map((row) => row.id),
    ...(expiredResult.data ?? []).map((row) => row.id),
  ])].slice(0, 20);
  const results = [];
  for (const id of ids) results.push(await sendDelivery(service, id));
  const [remainingPending, remainingExpired] = await Promise.all([
    service.from("notification_deliveries")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending")
      .in("event_type", eventTypes),
    service.from("notification_deliveries")
      .select("id", { count: "exact", head: true })
      .eq("status", "processing")
      .lt("locked_until", new Date().toISOString())
      .in("event_type", eventTypes),
  ]);
  if (remainingPending.error) throw remainingPending.error;
  if (remainingExpired.error) throw remainingExpired.error;
  return {
    processed: results.length,
    accepted: results.filter((result) => result.status === "accepted").length,
    failed: results.filter((result) => result.status === "failed").length,
    moreQueued: Boolean(remainingPending.count || remainingExpired.count),
  };
}

async function handleAction(
  service: SupabaseClient,
  role: AdminRole,
  payload: Record<string, unknown>,
) {
  const action = typeof payload.action === "string" ? payload.action : "";

  if (action === "dispatch") {
    return dispatchPending(service, role);
  }

  if (action === "project-submissions") {
    if (!canManageProjects(role)) throw new Error("Not authorized to manage project submissions.");
    const { data: submissions, error: submissionError } = await service.from("project_submissions")
      .select("id,title,category,description,technologies,team_members,created_at,status")
      .eq("status", "pending")
      .order("created_at", { ascending: true });
    if (submissionError) throw submissionError;
    if (!submissions?.length) return { submissions: [] };
    const { data: contacts, error: contactsError } = await service.from("project_submission_private_contacts")
      .select("submission_id,submitter_name,submitter_email,team_contacts")
      .in("submission_id", submissions.map((submission) => submission.id));
    if (contactsError) throw contactsError;
    const contactsBySubmission = new Map(
      (contacts ?? []).map((contact) => [contact.submission_id, contact]),
    );
    return {
      submissions: submissions.map((submission) => {
        const contact = contactsBySubmission.get(submission.id);
        return {
          ...submission,
          submitter_name: contact?.submitter_name ?? "",
          submitter_email: contact?.submitter_email ?? "",
          team_members: contact?.team_contacts ?? submission.team_members ?? [],
        };
      }),
    };
  }

  if (action === "history") {
    if (role === "content_manager") {
      throw new Error("Only Super Admins and Admins can view notification history.");
    }
    const eventTypes = role === "content_manager" ? projectEvents : allEvents;
    const { data, error } = await service.from("notification_deliveries")
      .select("id,event_type,project_id,project_submission_id,team_member_id,entity_title,recipient_name,recipient_email,status,attempt_count,provider_message_id,provider_response,last_error,created_at,last_attempt_at,accepted_at")
      .in("event_type", eventTypes)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw error;
    return { notifications: data ?? [] };
  }

  if (action === "retry") {
    const id = typeof payload.id === "string" ? payload.id : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      throw new Error("Invalid notification id.");
    }
    const { data: delivery, error } = await service.from("notification_deliveries")
      .select("id,event_type,status,locked_until")
      .eq("id", id)
      .single();
    if (error) throw error;
    if (delivery.event_type === "member_welcome" && !canManageMembers(role)) {
      throw new Error("Only project administrators can manage membership notifications.");
    }
    if (delivery.event_type !== "member_welcome" && !canManageProjects(role)) {
      throw new Error("Not authorized to retry this notification.");
    }
    if (delivery.status === "failed") {
      const { error: updateError } = await service.from("notification_deliveries")
        .update({ status: "pending", updated_at: new Date().toISOString() })
        .eq("id", id)
        .eq("status", "failed");
      if (updateError) throw updateError;
    } else if (delivery.status !== "processing" ||
      !delivery.locked_until || new Date(delivery.locked_until).getTime() >= Date.now()) {
      throw new Error("Only failed or expired notifications can be retried.");
    }
    return sendDelivery(service, id);
  }

  if (action === "get-project-recipients") {
    if (!canManageProjects(role)) throw new Error("Not authorized to manage projects.");
    const projectId = requireInteger(payload.project_id, "project id");
    const { data, error } = await service.from("project_notification_recipients")
      .select("recipient_name,recipient_email,member_role,is_lead,display_order")
      .eq("project_id", projectId)
      .order("display_order", { ascending: true });
    if (error) throw error;
    return { recipients: data ?? [] };
  }

  if (action === "save-project-recipients") {
    if (!canManageProjects(role)) throw new Error("Not authorized to manage projects.");
    const projectId = requireInteger(payload.project_id, "project id");
    if (!Array.isArray(payload.recipients) || payload.recipients.length > 51) {
      throw new Error("Project recipients must be a list of up to 51 people.");
    }
    const recipients = payload.recipients.map((item) => {
      if (!item || typeof item !== "object") throw new Error("Invalid project recipient.");
      const value = item as Record<string, unknown>;
      const recipient_name = requireName(value.recipient_name, "recipient name");
      const recipient_email = typeof value.recipient_email === "string"
        ? value.recipient_email.trim().toLowerCase()
        : "";
      if (!isValidEmail(recipient_email)) throw new Error(`Invalid email for ${recipient_name}.`);
      return {
        recipient_name,
        recipient_email,
        member_role: typeof value.member_role === "string" ? value.member_role.trim().slice(0, 120) : null,
        is_lead: value.is_lead === true,
        display_order: Number.isSafeInteger(value.display_order) ? value.display_order : 0,
      };
    });
    const { data: project, error: projectError } = await service.from("projects")
      .select("id")
      .eq("id", projectId)
      .maybeSingle();
    if (projectError) throw projectError;
    if (!project) throw new Error("Project not found.");
    const { error } = await service.rpc("replace_civil_project_notification_recipients", {
      p_project_id: projectId,
      p_recipients: recipients,
    });
    if (error) throw error;
    return { success: true };
  }

  if (action === "get-member-contact") {
    if (!canManageMembers(role)) throw new Error("Not authorized to manage club members.");
    const memberId = requireInteger(payload.member_id, "member id");
    const { data, error } = await service.from("club_member_notification_contacts")
      .select("email")
      .eq("member_id", memberId)
      .maybeSingle();
    if (error) throw error;
    return { email: data?.email ?? "" };
  }

  if (action === "save-member-contact") {
    if (!canManageMembers(role)) throw new Error("Not authorized to manage club members.");
    const memberId = requireInteger(payload.member_id, "member id");
    const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
    const { data: member, error: memberError } = await service.from("team_members")
      .select("name,member_type,is_active")
      .eq("id", memberId)
      .single();
    if (memberError) throw memberError;
    const targetMemberType = typeof payload.member_type === "string"
      ? payload.member_type.trim().toLowerCase()
      : String(member.member_type).toLowerCase();
    const targetIsActive = typeof payload.is_active === "boolean"
      ? payload.is_active
      : member.is_active;
    if (targetMemberType !== "student") {
      const { error } = await service.from("club_member_notification_contacts")
        .delete()
        .eq("member_id", memberId);
      if (error) throw error;
      return { success: true };
    }
    if (!email) {
      if (targetIsActive) throw new Error("An active student must have a notification email.");
      const { error } = await service.from("club_member_notification_contacts")
        .delete()
        .eq("member_id", memberId);
      if (error) throw error;
      return { success: true };
    }
    if (!isValidEmail(email)) throw new Error("Enter a valid student email address.");
    const { error } = await service.from("club_member_notification_contacts").upsert({
      member_id: memberId,
      email,
      updated_at: new Date().toISOString(),
    }, { onConflict: "member_id" });
    if (error) throw error;
    return { success: true };
  }

  throw new Error("Unsupported notification action.");
}

Deno.serve(async (request) => {
  const origin = (request.headers.get("Origin") ?? "").replace(/\/$/, "");
  const responseOrigin = allowedOrigins.includes(origin) ? origin : "";
  if (request.method === "OPTIONS") {
    if (!responseOrigin) return new Response("Origin not allowed", { status: 403 });
    return new Response("ok", {
      headers: {
        "Access-Control-Allow-Origin": responseOrigin,
        "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Vary": "Origin",
      },
    });
  }
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405, responseOrigin);
  if (!responseOrigin) return json({ error: "Origin not allowed." }, 403, responseOrigin);
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return json({ error: "Notification service is not configured on the server." }, 500, responseOrigin);
  }

  let payload: Record<string, unknown>;
  try {
    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > 128 * 1024) {
      return json({ error: "Request body is too large." }, 413, responseOrigin);
    }
    const body = JSON.parse(rawBody);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ error: "Request body must be a JSON object." }, 400, responseOrigin);
    }
    payload = body as Record<string, unknown>;
  } catch {
    return json({ error: "Request body must be valid JSON." }, 400, responseOrigin);
  }

  const service = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  if (payload.action === "submit-project") {
    try {
      return json(await submitProject(service, payload), 200, responseOrigin);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Project submission failed.";
      return json({ error: message }, 400, responseOrigin);
    }
  }

  const token = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Authentication required." }, 401, responseOrigin);
  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !authData.user) {
    return json({ error: "Invalid or expired administrator session." }, 401, responseOrigin);
  }

  const { data: admin, error: adminError } = await service.from("admin_users")
    .select("role,status")
    .eq("user_id", authData.user.id)
    .maybeSingle();
  if (adminError) return json({ error: adminError.message }, 500, responseOrigin);
  if (!admin || admin.status !== "active" || !isAdminRole(admin.role)) {
    return json({ error: "An active administrator account is required." }, 403, responseOrigin);
  }

  try {
    const result = await handleAction(service, admin.role, payload);
    return json(result, 200, responseOrigin);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Notification request failed.";
    return json({ error: message }, 400, responseOrigin);
  }
});
