import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const frontendUrl = Deno.env.get("FRONTEND_URL");
const allowedOrigins = (Deno.env.get("ALLOWED_ORIGINS") ?? frontendUrl ?? "")
  .split(",")
  .map((origin) => origin.trim().replace(/\/$/, ""))
  .filter(Boolean);

type AdministratorRole = "super_admin" | "admin" | "content_manager";

function isAdministratorRole(value: string): value is AdministratorRole {
  return value === "super_admin" || value === "admin" || value === "content_manager";
}

const json = (body: unknown, status = 200, origin = "") =>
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

function requireString(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maxLength) {
    throw new Error(`Invalid ${field}.`);
  }
  return value.trim();
}

async function pageAuthUsers(service: SupabaseClient) {
  const users = [];
  for (let page = 1; page <= 100; page++) {
    const { data, error } = await service.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    users.push(...data.users);
    if (data.users.length < 1000) break;
  }
  return users;
}

async function issueInvite(
  service: SupabaseClient,
  email: string,
  fullName: string,
  role: AdministratorRole,
  invitedBy: string,
) {
  const redirectTo = new URL("admin/accept-invite.html", `${frontendUrl!.replace(/\/$/, "")}/`).toString();
  const { data, error } = await service.auth.admin.inviteUserByEmail(email, {
    data: { full_name: fullName },
    redirectTo,
  });
  if (error) throw error;

  const { error: adminError } = await service.from("admin_users").upsert({
    user_id: data.user.id,
    email,
    full_name: fullName,
    role,
    status: "invited",
    invited_by: invitedBy,
  }, { onConflict: "user_id" });
  if (adminError) {
    const { error: cleanupError } = await service.auth.admin.deleteUser(data.user.id);
    if (cleanupError) {
      throw new Error(`Administrator record could not be created, and the invited Auth user could not be cleaned up: ${cleanupError.message}`);
    }
    throw adminError;
  }
  return data.user;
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
  if (!responseOrigin) return json({ error: "Origin not allowed." }, 403);
  if (!supabaseUrl || !anonKey || !serviceRoleKey || !frontendUrl) {
    return json({ error: "Administrator management is not configured on the server." }, 500, responseOrigin);
  }

  const authorization = request.headers.get("Authorization");
  const token = authorization?.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Authentication required." }, 401, responseOrigin);

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !authData.user) return json({ error: "Invalid or expired session." }, 401, responseOrigin);

  const service = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  let payload: Record<string, unknown>;
  try {
    payload = await request.json();
  } catch {
    return json({ error: "Request body must be valid JSON." }, 400, responseOrigin);
  }
  const action = typeof payload.action === "string" ? payload.action : "";
  const { data: actor, error: actorError } = await service
    .from("admin_users")
    .select("user_id, role, status")
    .eq("user_id", authData.user.id)
    .maybeSingle();
  if (actorError) return json({ error: actorError.message }, 500, responseOrigin);
  if (action !== "accept-invitation" &&
      (!actor || actor.status !== "active" || actor.role !== "super_admin")) {
    return json({ error: "Only an active Super Admin can manage administrator access." }, 403, responseOrigin);
  }

  try {
    if (action === "accept-invitation") {
      const email = authData.user.email?.toLowerCase();
      const { data: invitedAdmin, error } = await service
        .from("admin_users")
        .select("user_id, email, status")
        .eq("user_id", authData.user.id)
        .maybeSingle();
      if (error) throw error;
      if (!invitedAdmin || invitedAdmin.status !== "invited" ||
          invitedAdmin.email?.toLowerCase() !== email) {
        return json({ error: "No matching active invitation was found." }, 403, responseOrigin);
      }

      const { error: activationError } = await service.rpc("accept_civil_admin_invitation", {
        p_user_id: authData.user.id,
      });
      if (activationError) throw activationError;
      return json({ success: true }, 200, responseOrigin);
    }

    if (action === "list") {
      const [{ data: administrators, error: adminsError }, { data: invitations, error: invitesError }, users] =
        await Promise.all([
          service.from("admin_users")
            .select("user_id,email,full_name,role,status,created_at,accepted_at")
            .order("created_at", { ascending: true }),
          service.from("admin_invitations")
            .select("id,email,full_name,role,status,invited_by,created_at")
            .eq("status", "pending")
            .order("created_at", { ascending: false }),
          pageAuthUsers(service),
        ]);
      if (adminsError) throw adminsError;
      if (invitesError) throw invitesError;
      const lastLoginById = new Map(users.map((user) => [user.id, user.last_sign_in_at ?? null]));
      return json({
        administrators: (administrators ?? []).map((row) => ({
          ...row,
          last_login: lastLoginById.get(row.user_id) ?? null,
        })),
        invitations: invitations ?? [],
      }, 200, responseOrigin);
    }

    if (action === "invite") {
      const fullName = requireString(payload.full_name, "full name", 120);
      const email = requireString(payload.email, "email", 254).toLowerCase();
      const role = requireString(payload.role, "role", 30);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return json({ error: "Enter a valid email address." }, 400, responseOrigin);
      }
      if (!isAdministratorRole(role)) {
        return json({ error: "Choose a valid administrator role." }, 400, responseOrigin);
      }
      const { data: existingAdmin, error: existingError } = await service
        .from("admin_users").select("user_id,status").ilike("email", email).maybeSingle();
      if (existingError) throw existingError;
      if (existingAdmin) return json({ error: "This email already has administrator access or an invitation." }, 409, responseOrigin);
      const { data: pending, error: pendingError } = await service.from("admin_invitations")
        .select("id").ilike("email", email).eq("status", "pending").maybeSingle();
      if (pendingError) throw pendingError;
      if (pending) return json({ error: "A pending invitation already exists. Resend it from the invitation list." }, 409, responseOrigin);

      const invitedUser = await issueInvite(service, email, fullName, role, authData.user.id);
      const { error: invitationError } = await service.from("admin_invitations").insert({
        email,
        full_name: fullName,
        role,
        status: "pending",
        auth_user_id: invitedUser.id,
        invited_by: authData.user.id,
      });
      if (invitationError) {
        const { error: revokeError } = await service.from("admin_users")
          .update({ status: "revoked" }).eq("user_id", invitedUser.id);
        const { error: deleteError } = await service.auth.admin.deleteUser(invitedUser.id);
        if (revokeError || deleteError) {
          throw new Error(`Invitation record failed and cleanup was incomplete: ${revokeError?.message || deleteError?.message}`);
        }
        throw invitationError;
      }
      return json({ success: true, message: "Invitation email sent." }, 200, responseOrigin);
    }

    if (action === "resend-invitation") {
      const id = requireString(payload.id, "invitation id", 64);
      const { data: invitation, error } = await service.from("admin_invitations")
        .select("id,email,full_name,role,auth_user_id,status")
        .eq("id", id).eq("status", "pending").single();
      if (error) throw error;
      if (invitation.auth_user_id) {
        const { data: oldAdmin, error: oldAdminError } = await service.from("admin_users")
          .select("status").eq("user_id", invitation.auth_user_id).maybeSingle();
        if (oldAdminError) throw oldAdminError;
        if (oldAdmin?.status !== "invited") {
          return json({ error: "This invitation has already been accepted or revoked. Refresh the administrator list." }, 409, responseOrigin);
        }
        const { error: deleteError } = await service.auth.admin.deleteUser(invitation.auth_user_id);
        if (deleteError) throw deleteError;
      }
      const invitedUser = await issueInvite(service, invitation.email, invitation.full_name, invitation.role, authData.user.id);
      const { error: updateError } = await service.from("admin_invitations")
        .update({ auth_user_id: invitedUser.id, invited_by: authData.user.id, created_at: new Date().toISOString() })
        .eq("id", invitation.id).eq("status", "pending");
      if (updateError) throw updateError;
      return json({ success: true, message: "A fresh invitation email was sent." }, 200, responseOrigin);
    }

    if (action === "revoke-invitation") {
      const id = requireString(payload.id, "invitation id", 64);
      const { data: invitation, error } = await service.from("admin_invitations")
        .select("id,auth_user_id,status").eq("id", id).eq("status", "pending").single();
      if (error) throw error;
      const now = new Date().toISOString();
      const { error: updateError } = await service.from("admin_invitations")
        .update({ status: "revoked", revoked_at: now }).eq("id", id);
      if (updateError) throw updateError;
      if (invitation.auth_user_id) {
        const { error: adminStatusError } = await service.from("admin_users")
          .update({ status: "revoked" }).eq("user_id", invitation.auth_user_id);
        if (adminStatusError) throw adminStatusError;
        const { error: banError } = await service.auth.admin.updateUserById(invitation.auth_user_id, { ban_duration: "876000h" });
        if (banError) throw banError;
      }
      return json({ success: true }, 200, responseOrigin);
    }

    if (action === "change-role") {
      const id = requireString(payload.user_id, "administrator id", 64);
      const role = requireString(payload.role, "role", 30);
      if (!["super_admin", "admin", "content_manager"].includes(role)) {
        return json({ error: "Invalid administrator role." }, 400, responseOrigin);
      }
      if (id === authData.user.id && role !== "super_admin") {
        return json({ error: "You cannot demote your own Super Admin account." }, 400, responseOrigin);
      }
      const { data: updated, error } = await service.from("admin_users")
        .update({ role }).eq("user_id", id).eq("status", "active").select("user_id").maybeSingle();
      if (error) throw error;
      if (!updated) return json({ error: "Active administrator not found." }, 404, responseOrigin);
      return json({ success: true }, 200, responseOrigin);
    }

    if (action === "suspend" || action === "remove") {
      const id = requireString(payload.user_id, "administrator id", 64);
      if (id === authData.user.id) {
        return json({ error: "You cannot revoke your own administrator access." }, 400, responseOrigin);
      }
      const status = action === "suspend" ? "suspended" : "revoked";
      const { data: updated, error } = await service.from("admin_users")
        .update({ status }).eq("user_id", id).eq("status", "active").select("user_id").maybeSingle();
      if (error) throw error;
      if (!updated) return json({ error: "Active administrator not found." }, 404, responseOrigin);
      const { error: banError } = await service.auth.admin.updateUserById(id, { ban_duration: "876000h" });
      if (banError) throw banError;
      return json({ success: true }, 200, responseOrigin);
    }

    return json({ error: "Unsupported administrator management action." }, 400, responseOrigin);
  } catch (error) {
    const message = error instanceof Error
      ? error.message
      : typeof error === "object" && error !== null && "message" in error
      ? String(error.message)
      : "Administrator operation failed.";
    return json({ error: message }, error instanceof Error ? 400 : 500, responseOrigin);
  }
});
