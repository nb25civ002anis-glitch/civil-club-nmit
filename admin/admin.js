// CIVIL CLUB ADMIN DASHBOARD
const SUPABASE_URL = "https://glndtqrdalbsggzszfcv.supabase.co";
const SUPABASE_KEY = "sb_publishable_Td0EeZNm8bY8fFmubDrKAQ_3DAvzR_a";
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const byId = id => document.getElementById(id);
const esc = value => String(value ?? "").replace(/[&<>\"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#039;" }[char]));
let currentAdminRole = "";
let currentAdminUserId = "";

function normalizeLinkedInUrl(value) {
    const input = String(value ?? "").trim();
    if (!input || /[\s\\]/.test(input) || input.startsWith("//")) return null;

    try {
        const hasScheme = /^[a-z][a-z\d+.-]*:/i.test(input);
        const url = new URL(hasScheme ? input : `https://${input}`);
        const hostname = url.hostname.toLowerCase();

        if (!["http:", "https:"].includes(url.protocol) ||
            !["linkedin.com", "www.linkedin.com"].includes(hostname) ||
            url.username || url.password || url.port || url.pathname === "/") {
            return null;
        }

        url.protocol = "https:";
        return url.href;
    } catch {
        return null;
    }
}

const adminManagementFunction = "admin-management";
async function callAdminManagement(body) {
    const { data, error } = await supabaseClient.functions.invoke(adminManagementFunction, { body });
    if (error) throw new Error(error.message);
    if (data?.error) throw new Error(data.error);
    return data;
}

async function callProjectNotifications(body) {
    const { data, error } = await supabaseClient.functions.invoke("project-notifications", { body });
    if (error) throw new Error(error.message);
    if (data?.error) throw new Error(data.error);
    return data;
}

async function dispatchProjectNotifications() {
    const totals = { accepted: 0, failed: 0, processed: 0, moreQueued: false };
    for (let batch = 0; batch < 10; batch++) {
        const result = await callProjectNotifications({ action: "dispatch" });
        totals.accepted += result.accepted;
        totals.failed += result.failed;
        totals.processed += result.processed;
        if (!result.moreQueued) return totals;
    }
    totals.moreQueued = true;
    return totals;
}

function message(text, error = false) {
    const old = byId("adminMessage");
    if (old) old.remove();
    const notice = document.createElement("p");
    notice.id = "adminMessage";
    notice.className = error ? "admin-message error" : "admin-message";
    notice.textContent = text;
    const header = document.querySelector(".dashboard-header");
    if (header) header.after(notice);
    else document.body.prepend(notice);
}

async function uploadFile(bucket, file, folder = "") {
    const extension = file.name.split(".").pop();
    const path = `${folder ? `${folder}/` : ""}${crypto.randomUUID()}.${extension}`;
    const { error } = await supabaseClient.storage.from(bucket).upload(path, file, { cacheControl: "3600", upsert: false });
    if (error) throw error;
    return supabaseClient.storage.from(bucket).getPublicUrl(path).data.publicUrl;
}

async function ensureAuthorizedAdmin() {
    const { data: sessionData, error: sessionError } = await supabaseClient.auth.getSession();
    if (sessionError || !sessionData.session) {
        window.location.href = "login.html";
        return false;
    }

    const userId = sessionData.session.user?.id;
    if (!userId) {
        window.location.href = "login.html";
        return false;
    }

    const { data: adminUser, error: adminError } = await supabaseClient
        .from("admin_users")
        .select("user_id,role,status,full_name")
        .eq("user_id", userId)
        .maybeSingle();

    if (adminError && adminError.code !== "PGRST116") {
        message(adminError.message, true);
        return false;
    }

    if (!adminUser || adminUser.status !== "active" ||
        !["super_admin", "admin", "content_manager"].includes(adminUser.role)) {
        message("Access denied. This account is not an active administrator.", true);
        await supabaseClient.auth.signOut();
        window.location.href = "login.html";
        return false;
    }

    currentAdminRole = adminUser.role;
    currentAdminUserId = userId;
    const roleLabel = {
        super_admin: "Super Admin",
        admin: "Admin",
        content_manager: "Content Manager"
    }[currentAdminRole];
    const badge = document.querySelector(".admin-status");
    if (badge) badge.innerHTML = `<span class="status-dot"></span>${roleLabel}`;
    document.querySelectorAll("[data-roles]").forEach(element => {
        element.hidden = !element.dataset.roles.split(",").includes(currentAdminRole);
    });
    if (currentAdminRole !== "super_admin") {
        const restricted = currentAdminRole === "admin"
            ? new Set(["settings", "admin-management", "achievements", "announcements"])
            : new Set(["settings", "admin-management", "events", "team", "achievements"]);
        document.querySelectorAll(".nav-item").forEach(item => {
            if (restricted.has(item.dataset.section)) item.hidden = true;
        });
    }

    window.setInterval(async () => {
        const { data: stillAdmin, error: authorizationError } = await supabaseClient.from("admin_users")
            .select("user_id,role,status").eq("user_id", userId).maybeSingle();
        if (authorizationError) {
            console.error("Administrator session verification failed:", authorizationError);
            return;
        }
        if (!stillAdmin || stillAdmin.status !== "active") {
            await supabaseClient.auth.signOut();
            window.location.replace("login.html?access=revoked");
        } else if (stillAdmin.role !== currentAdminRole) {
            window.location.reload();
        }
    }, 30000);
    return true;
}

function resetForm(form, heading, button, text) {
    if (!form) return;
    if (typeof form.reset === "function") {
        form.reset();
    } else {
        form.querySelectorAll("input, select, textarea").forEach(control => {
            if (control instanceof HTMLInputElement && ["checkbox", "radio"].includes(control.type)) {
                control.checked = control.defaultChecked;
            } else if (control instanceof HTMLSelectElement) {
                [...control.options].forEach(option => {
                    option.selected = option.defaultSelected;
                });
            } else {
                control.value = control.defaultValue;
            }
        });
        form.querySelectorAll(".project-member-row").forEach(row => row.remove());
    }
    form.dataset.id = "";
    delete form.dataset.existingImage;
    delete form.dataset.existingPhoto;
    delete form.dataset.existingImages;
    delete form.dataset.existingCertificate;
    delete form.dataset.existingPoster;
    delete form.dataset.existingPublished;
    delete form.dataset.originalActive;
    const title = form.querySelector("h2, h3");
    if (title) title.textContent = heading;
    if (button) button.textContent = text;
    form.style.display = "none";
}

// Authentication is required for dashboard pages. The publishable key is safe to expose;
// Supabase RLS remains responsible for authorizing mutations.
async function requireAdmin() {
    if (!byId("logoutButton")) return true;
    return ensureAuthorizedAdmin();
}

const loginForm = byId("loginForm");
if (loginForm) loginForm.addEventListener("submit", async event => {
    event.preventDefault();
    const button = byId("loginButton");
    const error = byId("errorMessage");
    button.disabled = true;
    button.textContent = "Signing in...";

    const result = await supabaseClient.auth.signInWithPassword({
        email: byId("email").value.trim(),
        password: byId("password").value
    });

    if (result.error) {
        error.textContent = result.error.message;
        button.disabled = false;
        button.textContent = "Sign In";
        return;
    }

    const { data: adminUser, error: adminError } = await supabaseClient
        .from("admin_users")
        .select("user_id,role,status")
        .eq("user_id", result.data.user.id)
        .maybeSingle();

    if (adminError && adminError.code !== "PGRST116") {
        error.textContent = adminError.message;
        button.disabled = false;
        button.textContent = "Sign In";
        return;
    }

    if (!adminUser || adminUser.status !== "active" ||
        !["super_admin", "admin", "content_manager"].includes(adminUser.role)) {
        await supabaseClient.auth.signOut();
        error.textContent = "This account is not an active administrator. Invitations must be accepted before sign-in.";
        button.disabled = false;
        button.textContent = "Sign In";
        return;
    }

    window.location.href = "dashboard.html";
});

const navItems = document.querySelectorAll(".nav-item");
const sections = document.querySelectorAll(".dashboard-section");
const titles = { overview: "Dashboard", settings: "Website Settings", "admin-management": "Administrator Management", projects: "Projects", events: "Events", team: "Team Members", notifications: "Notification History", gallery: "Gallery", achievements: "Achievements", announcements: "Announcements" };
function showSection(name) {
    const target = byId(name);
    const permittedRoles = target?.dataset.roles?.split(",") || [];
    if (permittedRoles.length && !permittedRoles.includes(currentAdminRole)) {
        message("Your administrator role cannot access this section.", true);
        return;
    }
    sections.forEach(section => section.classList.toggle("active-section", section.id === name));
    navItems.forEach(item => item.classList.toggle("active", item.dataset.section === name));
    if (byId("pageTitle")) byId("pageTitle").textContent = titles[name] || "Dashboard";
    if (name === "notifications") loadNotificationHistory();
}
navItems.forEach(item => item.addEventListener("click", () => showSection(item.dataset.section)));
document.querySelectorAll(".action-grid button").forEach(item => item.addEventListener("click", () => showSection(item.dataset.section)));
byId("openAdminManagement")?.addEventListener("click", () => showSection("admin-management"));
byId("logoutButton")?.addEventListener("click", async () => { await supabaseClient.auth.signOut(); window.location.href = "login.html"; });

async function loadWebsiteSettings() {
    if (!byId("clubName")) return;
    const { data, error } = await supabaseClient.from("club_settings").select("*").limit(1).single();
    if (error) {
        if (error.code !== "PGRST116") return message(error.message, true);
        return;
    }

    byId("clubName").value = data.club_name || "";
    byId("institutionName").value = data.institution_name || "";
    byId("departmentName").value = data.department_name || "";
    byId("tagline").value = data.tagline || "";
    byId("clubDescription").value = data.description || "";
    byId("contactEmail").value = data.contact_email || "";
    showLogoPreview(data.logo_url);
}

function showLogoPreview(url) {
    const preview = byId("websiteLogoPreview");
    const fallback = byId("defaultLogoPreview");
    if (!preview || !fallback) return;
    preview.hidden = !url;
    fallback.hidden = Boolean(url);
    preview.src = url || "";
    preview.onerror = () => {
        preview.hidden = true;
        preview.removeAttribute("src");
        fallback.hidden = false;
    };
}

byId("websiteLogoInput")?.addEventListener("change", () => {
    const file = byId("websiteLogoInput").files[0];
    if (file) showLogoPreview(URL.createObjectURL(file));
});

byId("uploadLogoButton")?.addEventListener("click", async () => {
    const input = byId("websiteLogoInput");
    const file = input?.files[0];
    if (!file) return message("Please select an image.", true);
    try {
        const logoUrl = await uploadFile("gallery", file, "website-assets");
        const { error } = await supabaseClient.from("club_settings").update({ logo_url: logoUrl }).not("id", "is", null);
        if (error) throw error;
        showLogoPreview(logoUrl);
        input.value = "";
        byId("logoMessage").textContent = "Logo uploaded successfully.";
        message("Logo uploaded successfully.");
    } catch (error) {
        message(error.message, true);
    }
});

byId("removeLogoButton")?.addEventListener("click", async () => {
    try {
        const { error } = await supabaseClient.from("club_settings").update({ logo_url: null }).not("id", "is", null);
        if (error) throw error;
        byId("websiteLogoInput").value = "";
        showLogoPreview("");
        byId("logoMessage").textContent = "Logo removed successfully.";
        message("Logo removed successfully.");
    } catch (error) {
        message(error.message, true);
    }
});
byId("saveSettingsButton")?.addEventListener("click", async () => {
    const payload = {
        club_name: byId("clubName").value.trim(),
        institution_name: byId("institutionName").value.trim(),
        department_name: byId("departmentName").value.trim(),
        tagline: byId("tagline").value.trim(),
        description: byId("clubDescription").value.trim(),
        contact_email: byId("contactEmail").value.trim() || null
    };

    const { error } = await supabaseClient.from("club_settings").update(payload).not("id", "is", null);
    if (error) {
        message(error.message, true);
        return;
    }

    message("Website settings saved.");
});

async function removeRecord(table, id, label, reload) {
    if (!confirm(`Are you sure you want to delete this ${label}?`)) return;
    const { error } = await supabaseClient.from(table).delete().eq("id", id);
    if (error) message(error.message, true);
    else { message(`${label[0].toUpperCase()}${label.slice(1)} deleted.`); await reload(); await loadStats(); }
}
function buttons(id, editClass, deleteClass) { return `<div class="content-actions"><button type="button" class="${editClass}" data-id="${id}">Edit</button><button type="button" class="${deleteClass} danger-button" data-id="${id}">Delete</button></div>`; }

// PROJECTS
const projectForm = byId("projectForm");
let projectId = "";
const projectCoverInput = byId("projectCoverImage");
const projectCoverPreview = byId("projectCoverImagePreview");
const projectCoverPreviewImage = byId("projectCoverPreviewImage");
const projectCoverPreviewLabel = byId("projectCoverPreviewLabel");
const projectCoverImageStatus = byId("projectCoverImageStatus");
let projectCoverPreviewObjectUrl = "";
const projectCoverMaxBytes = 5 * 1024 * 1024;
const projectCoverMimeTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

function clearProjectCoverPreview() {
    if (projectCoverPreviewObjectUrl) {
        URL.revokeObjectURL(projectCoverPreviewObjectUrl);
        projectCoverPreviewObjectUrl = "";
    }

    if (projectCoverPreviewImage) projectCoverPreviewImage.removeAttribute("src");
    if (projectCoverPreview) projectCoverPreview.hidden = true;
}

function showProjectCoverPreview(url, label) {
    if (!projectCoverPreview || !projectCoverPreviewImage) return;
    clearProjectCoverPreview();
    projectCoverPreviewLabel.textContent = label;
    projectCoverPreviewImage.hidden = false;
    projectCoverPreviewImage.onerror = () => {
        projectCoverPreviewImage.hidden = true;
        if (projectCoverImageStatus) projectCoverImageStatus.textContent = "Unable to display this image preview.";
    };
    projectCoverPreviewImage.src = url;
    projectCoverPreview.hidden = false;
    if (url.startsWith("blob:")) projectCoverPreviewObjectUrl = url;
}

function resetProjectCoverControls(existingImageUrl = "") {
    if (projectCoverInput) projectCoverInput.value = "";
    if (!projectForm) return;

    projectForm.dataset.existingCoverImage = existingImageUrl;
    projectForm.dataset.removeCoverImage = "false";
    clearProjectCoverPreview();

    if (existingImageUrl) {
        showProjectCoverPreview(existingImageUrl, "Current cover image");
        if (projectCoverImageStatus) projectCoverImageStatus.textContent = "The current image is kept unless you replace or remove it.";
    } else if (projectCoverImageStatus) {
        projectCoverImageStatus.textContent = "Choose a JPG, PNG, or WEBP image under 5 MB.";
    }
}

function projectCoverFileError(file) {
    const extension = file.name.split(".").pop().toLowerCase();
    const allowedExtensions = new Set(["jpg", "jpeg", "png", "webp"]);
    if (file.size > projectCoverMaxBytes || !allowedExtensions.has(extension)) {
        return "Please select a JPG, PNG, or WEBP image under 5 MB.";
    }
    if (file.type && !projectCoverMimeTypes.has(file.type.toLowerCase())) {
        return "Please select a JPG, PNG, or WEBP image under 5 MB.";
    }
    return "";
}

async function verifyProjectImageAdmin() {
    const { data, error } = await supabaseClient.auth.getUser();
    const user = data?.user;
    if (error || !user) throw new Error(error?.message || "Sign in as an authorized administrator to manage project images.");

    const { data: adminUser, error: adminError } = await supabaseClient
        .from("admin_users")
        .select("user_id")
        .eq("user_id", user.id)
        .maybeSingle();

    if (adminError) throw new Error(adminError.message);
    if (!adminUser) throw new Error("This account is not authorized to manage project images.");
}

async function uploadProjectCover(file, id) {
    await verifyProjectImageAdmin();

    const extension = file.name.split(".").pop().toLowerCase();
    const contentType = file.type || (extension === "jpg" || extension === "jpeg" ? "image/jpeg" : `image/${extension}`);
    const path = `project_${id || "new"}_${Date.now()}_${crypto.randomUUID()}.${extension}`;
    const { error } = await supabaseClient.storage
        .from("project-images")
        .upload(path, file, { cacheControl: "0", upsert: false, contentType });

    if (error) throw error;

    const { data } = supabaseClient.storage.from("project-images").getPublicUrl(path);
    return { path, url: data.publicUrl };
}

function projectCoverPathFromUrl(imageUrl) {
    if (!imageUrl) return "";

    try {
        const image = new URL(imageUrl);
        const projectOrigin = new URL(SUPABASE_URL).origin;
        const prefix = "/storage/v1/object/public/project-images/";
        const pathStart = image.pathname.indexOf(prefix);
        if (image.origin !== projectOrigin || pathStart === -1) return "";
        return decodeURIComponent(image.pathname.slice(pathStart + prefix.length));
    } catch {
        return "";
    }
}

async function removeProjectCoverObject(imageUrl) {
    const path = projectCoverPathFromUrl(imageUrl);
    if (!path) return;
    await verifyProjectImageAdmin();

    const { error } = await supabaseClient.storage.from("project-images").remove([path]);
    if (error) throw error;
}

projectCoverInput?.addEventListener("change", () => {
    const file = projectCoverInput.files[0];
    if (!file) return;

    const error = projectCoverFileError(file);
    if (error) {
        projectCoverInput.value = "";
        resetProjectCoverControls(projectForm.dataset.existingCoverImage || "");
        if (projectCoverImageStatus) projectCoverImageStatus.textContent = error;
        message(error, true);
        return;
    }

    projectForm.dataset.removeCoverImage = "false";
    showProjectCoverPreview(URL.createObjectURL(file), "New cover image (not uploaded yet)");
    if (projectCoverImageStatus) projectCoverImageStatus.textContent = "This image uploads when you save the project.";
});

byId("removeProjectCoverButton")?.addEventListener("click", () => {
    const hasExistingCover = Boolean(projectForm.dataset.existingCoverImage);
    if (projectCoverInput) projectCoverInput.value = "";
    clearProjectCoverPreview();
    projectForm.dataset.removeCoverImage = hasExistingCover ? "true" : "false";
    if (projectCoverImageStatus) {
        projectCoverImageStatus.textContent = hasExistingCover
            ? "The cover image will be removed when you save the project."
            : "The selected cover image was removed.";
    }
});

function addProjectMemberRow(member = {}) {
    const row = document.createElement("div");
    row.className = "project-member-row";
    const name = document.createElement("input");
    name.className = "project-member-name";
    name.type = "text";
    name.maxLength = 160;
    name.placeholder = "Enter member name";
    name.value = member.recipient_name || member.member_name || "";
    name.readOnly = member.read_only === true;
    const role = document.createElement("input");
    role.className = "project-member-role";
    role.type = "text";
    role.maxLength = 120;
    role.placeholder = "Role (optional)";
    role.value = member.member_role || "";
    role.readOnly = member.read_only === true;
    const email = document.createElement("input");
    email.className = "project-member-email";
    email.type = "email";
    email.maxLength = 254;
    email.autocomplete = "email";
    email.placeholder = "Private email address";
    email.value = member.recipient_email || "";
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove-project-member";
    remove.textContent = "Remove";
    row.append(name, role, email, remove);
    byId("projectMembersList").appendChild(row);
}
byId("addProjectMemberButton")?.addEventListener("click", () => addProjectMemberRow());
document.addEventListener("click", event => event.target.closest(".remove-project-member")?.closest(".project-member-row")?.remove());
byId("addProjectButton")?.addEventListener("click", () => {
    projectId = "";
    resetForm(projectForm, "Add New Project", byId("saveProjectButton"), "Save Project");
    byId("projectTeamLead").readOnly = false;
    byId("projectMembersList").replaceChildren();
    projectForm.dataset.existingPublished = "false";
    resetProjectCoverControls();
    projectForm.style.display = "block";
    projectForm.scrollIntoView({ behavior: "smooth" });
});
byId("cancelProjectButton")?.addEventListener("click", () => {
    resetForm(projectForm, "Add New Project", byId("saveProjectButton"), "Save Project");
    projectId = "";
    byId("projectTeamLead").readOnly = false;
    byId("projectMembersList").replaceChildren();
    resetProjectCoverControls();
});
async function loadProjects() {
    const list = byId("projectsList"); if (!list) return;
    const { data, error } = await supabaseClient.from("projects").select("*").order("created_at", { ascending: false });
    if (error) return list.innerHTML = `<div class="empty-state">${esc(error.message)}</div>`;
    if (!data?.length) return list.innerHTML = `<div class="empty-state">No projects added yet.</div>`;
    list.innerHTML = data.map(item => `
        <article class="content-card">
            ${item.cover_image_url ? `<img class="admin-content-image" src="${esc(item.cover_image_url)}" alt="${esc(item.title)}">` : ""}
            <div>
                <span class="dashboard-label">${esc(item.category || "Project")}</span>
                <h3>${esc(item.title)}</h3>
                <p>${esc(item.description)}</p>
                <p><strong>Status:</strong> ${esc(item.status || "completed")} · <strong>Review:</strong> ${esc(item.submission_status || "approved")} · ${item.published ? "Published" : "Unpublished"}</p>
                <div class="content-actions">
                    <button type="button" class="approve-project" data-id="${esc(item.id)}">Approve</button>
                    <button type="button" class="reject-project" data-id="${esc(item.id)}">Reject</button>
                    <button type="button" class="toggle-project-publication" data-id="${esc(item.id)}" data-published="${item.published === true}">${item.published ? "Unpublish" : "Publish"}</button>
                </div>
            </div>
            ${buttons(item.id, "edit-project", "delete-project")}
        </article>
    `).join("");
}
async function editProject(id) {
    const { data, error } = await supabaseClient.from("projects").select("*").eq("id", id).single();
    if (error) return message(error.message, true);
    let teamResult;
    let notificationContacts;
    try {
        [teamResult, notificationContacts] = await Promise.all([
            supabaseClient.from("project_team_members")
                .select("member_name,member_role,is_lead,display_order")
                .eq("project_id", id)
                .order("display_order", { ascending: true }),
            callProjectNotifications({ action: "get-project-recipients", project_id: Number(id) })
        ]);
    } catch (error) {
        return message(error.message, true);
    }
    const { data: projectTeam, error: teamError } = teamResult;
    if (teamError) return message(teamError.message, true);
    projectId = id;
    const values = { projectTitle: data.title, projectCategory: data.category, projectHackathon: data.hackathon, projectStatus: data.status, projectDescription: data.description, projectDate: data.project_date, projectProblemStatement: data.problem_statement, projectResult: data.result };
    Object.entries(values).forEach(([key, value]) => { if (byId(key)) byId(key).value = value || ""; });
    if (byId("projectSubmissionStatus")) byId("projectSubmissionStatus").value = data.submission_status || "approved";
    if (byId("projectPublished")) byId("projectPublished").checked = data.published !== false;
    projectForm.dataset.existingPublished = String(data.published === true);
    const privateRecipients = notificationContacts.recipients || [];
    const recipientByName = new Map(privateRecipients.map(recipient => [recipient.recipient_name.toLocaleLowerCase(), recipient]));
    const lead = privateRecipients.find(recipient => recipient.is_lead) ||
        (projectTeam || []).find(member => member.is_lead);
    byId("projectTeamLead").value = lead?.recipient_name || lead?.member_name || "";
    byId("projectTeamLead").readOnly = true;
    byId("projectTeamLeadEmail").value = lead?.recipient_email || "";
    const teamRows = (projectTeam || []).filter(member => !member.is_lead);
    byId("projectMembersList").replaceChildren();
    for (const member of teamRows) {
        const contact = recipientByName.get(String(member.member_name || "").toLocaleLowerCase());
        addProjectMemberRow({ ...member, recipient_email: contact?.recipient_email || "", read_only: true });
    }
    if (!teamRows.length) {
        privateRecipients.filter(recipient => !recipient.is_lead)
            .forEach(recipient => addProjectMemberRow({ ...recipient, read_only: true }));
    }
    resetProjectCoverControls(data.cover_image_url || "");
    projectForm.style.display = "block"; byId("saveProjectButton").textContent = "Update Project"; projectForm.scrollIntoView({ behavior: "smooth" });
}
byId("saveProjectButton")?.addEventListener("click", async () => {
    const saveButton = byId("saveProjectButton");
    const isNewProject = !projectId;
    const projectIdBeforeSave = projectId;
    const wasPublished = projectForm.dataset.existingPublished === "true";
    const requestedPublished = byId("projectPublished")?.checked !== false;
    const leadName = byId("projectTeamLead").value.trim();
    const leadEmail = byId("projectTeamLeadEmail").value.trim().toLowerCase();
    const teamRows = [...document.querySelectorAll(".project-member-row")].map((row, index) => ({
        recipient_name: row.querySelector(".project-member-name")?.value.trim() || "",
        member_role: row.querySelector(".project-member-role")?.value.trim() || null,
        recipient_email: row.querySelector(".project-member-email")?.value.trim().toLowerCase() || "",
        is_lead: false,
        display_order: index + 1
    })).filter(member => member.recipient_name);
    const recipients = [];
    if (leadName && leadEmail) recipients.push({
        recipient_name: leadName,
        recipient_email: leadEmail,
        member_role: "Team Lead",
        is_lead: true,
        display_order: 0
    });
    recipients.push(...teamRows.filter(member => member.recipient_email));
    const existingCoverUrl = projectForm.dataset.existingCoverImage || "";
    const selectedCover = projectCoverInput?.files[0] || null;
    const removeCover = projectForm.dataset.removeCoverImage === "true";
    const record = {
        title: byId("projectTitle").value.trim(),
        category: byId("projectCategory").value.trim(),
        hackathon: byId("projectHackathon").value.trim() || null,
        status: byId("projectStatus").value,
        description: byId("projectDescription").value.trim(),
        project_date: byId("projectDate").value || null,
        problem_statement: byId("projectProblemStatement").value.trim() || null,
        result: byId("projectResult").value.trim() || null,
        submission_status: byId("projectSubmissionStatus")?.value || "approved",
        published: !isNewProject && wasPublished && requestedPublished,
        cover_image_url: removeCover ? null : existingCoverUrl || null
    };

    if (!record.title || !record.category || !record.description) {
        return message("Project title, category and description are required.", true);
    }
    if (requestedPublished && record.submission_status !== "approved") {
        return message("Approve the project before publishing it.", true);
    }
    if (requestedPublished && !wasPublished) {
        const namedMembers = [...(leadName ? [{ name: leadName, email: leadEmail }] : []),
            ...teamRows.map(member => ({ name: member.recipient_name, email: member.recipient_email }))];
        if (!namedMembers.length || namedMembers.some(member =>
            !member.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(member.email))) {
            return message("Enter a valid email address for every team member before publishing.", true);
        }
    }

    if (selectedCover) {
        const validationError = projectCoverFileError(selectedCover);
        if (validationError) {
            if (projectCoverImageStatus) projectCoverImageStatus.textContent = validationError;
            return message(validationError, true);
        }
    }

    let uploadedCover = null;
    let projectSaved = false;
    saveButton.disabled = true;

    try {
        if (selectedCover) {
            message("Uploading image...");
            saveButton.textContent = "Uploading image...";
            try {
                uploadedCover = await uploadProjectCover(selectedCover, projectId);
            } catch (error) {
                throw new Error(`Image upload failed: ${error.message}`);
            }
            record.cover_image_url = uploadedCover.url;
        }

        message("Saving project...");
        saveButton.textContent = "Saving project...";
        const request = projectId
            ? supabaseClient.from("projects").update(record).eq("id", projectId)
            : supabaseClient.from("projects").insert(record).select().single();
        const { data: savedProject, error } = await request;
        if (error) throw new Error(`Project could not be saved: ${error.message}`);
        projectSaved = true;
        const savedProjectId = isNewProject ? savedProject?.id : projectIdBeforeSave;
        if (!savedProjectId) throw new Error("Project was saved but its ID could not be determined.");
        if (isNewProject) {
            projectId = String(savedProjectId);
            projectForm.dataset.existingPublished = "false";
            saveButton.textContent = "Update Project";
        }

        if (isNewProject) {
            const projectPhotos = byId("projectPhotos")?.files || [];
            for (const file of projectPhotos) {
                const imageUrl = await uploadFile("project-photos", file, savedProjectId);
                const { error: photoError } = await supabaseClient.from("project_gallery").insert({ project_id: savedProjectId, image_url: imageUrl, display_order: 0 });
                if (photoError) throw photoError;
            }
            const team = leadName ? [{ project_id: savedProjectId, member_name: leadName, member_role: "Team Lead", is_lead: true, display_order: 0 }] : [];
            team.push(...teamRows.map((item, index) => ({
                project_id: savedProjectId,
                member_name: item.recipient_name,
                member_role: item.member_role,
                is_lead: false,
                display_order: index + 1
            })));
            if (team.length) {
                const { error: teamError } = await supabaseClient.from("project_team_members").insert(team);
                if (teamError) throw teamError;
            }
        }

        await callProjectNotifications({
            action: "save-project-recipients",
            project_id: Number(savedProjectId),
            recipients
        });
        if (requestedPublished && !wasPublished) {
            const { data: publishedProject, error: publishError } = await supabaseClient.from("projects")
                .update({ published: true })
                .eq("id", savedProjectId)
                .eq("submission_status", "approved")
                .select("id")
                .maybeSingle();
            if (publishError) throw publishError;
            if (!publishedProject) throw new Error("Project was saved but could not be published. Confirm it is approved.");
        }

        let cleanupWarning = "";
        if (existingCoverUrl && existingCoverUrl !== record.cover_image_url) {
            try {
                await removeProjectCoverObject(existingCoverUrl);
            } catch (error) {
                cleanupWarning = ` The previous cover could not be deleted from Storage: ${error.message}`;
            }
        }

        resetForm(projectForm, "Add New Project", saveButton, "Save Project");
        projectId = "";
        byId("projectTeamLead").readOnly = false;
        byId("projectMembersList").replaceChildren();
        projectForm.dataset.existingPublished = "false";
        resetProjectCoverControls();
        if (requestedPublished && !wasPublished) {
            try {
                const delivery = await dispatchProjectNotifications();
                message(`Project saved and published. ${delivery.accepted} notification(s) accepted by Resend; ${delivery.failed} failed.${delivery.moreQueued ? " More notifications remain queued." : ""}${cleanupWarning}`, Boolean(delivery.failed || delivery.moreQueued || cleanupWarning));
            } catch (error) {
                message(`Project was published, but email dispatch could not run. Notifications remain queued. ${error.message}${cleanupWarning}`, true);
            }
        } else {
            message(`Project saved successfully.${cleanupWarning}`, Boolean(cleanupWarning));
        }
        await loadProjects();
        await loadStats();
    } catch (error) {
        let cleanupWarning = "";
        if (uploadedCover && !projectSaved) {
            try {
                await removeProjectCoverObject(uploadedCover.url);
            } catch (cleanupError) {
                cleanupWarning = ` The newly uploaded image could not be cleaned up: ${cleanupError.message}`;
            }
        }
        message(`${error.message}${cleanupWarning}`, true);
    } finally {
        saveButton.disabled = false;
        saveButton.textContent = projectId ? "Update Project" : "Save Project";
    }
});

async function removeProject(id) {
    if (!confirm("Are you sure you want to delete this project?")) return;

    const { data: project, error: loadError } = await supabaseClient
        .from("projects")
        .select("cover_image_url")
        .eq("id", id)
        .single();
    if (loadError) return message(loadError.message, true);

    const { error } = await supabaseClient.from("projects").delete().eq("id", id);
    if (error) return message(error.message, true);

    let cleanupWarning = "";
    if (project.cover_image_url) {
        try {
            await removeProjectCoverObject(project.cover_image_url);
        } catch (cleanupError) {
            cleanupWarning = ` The cover image could not be deleted from Storage: ${cleanupError.message}`;
        }
    }

    message(`Project deleted.${cleanupWarning}`, Boolean(cleanupWarning));
    await loadProjects();
    await loadStats();
}

// EVENTS
const eventForm = byId("eventForm"); let eventId = "";
byId("addEventButton")?.addEventListener("click", () => { eventForm.style.display = "block"; eventForm.scrollIntoView({ behavior: "smooth" }); });
byId("cancelEventButton")?.addEventListener("click", () => resetForm(eventForm, "Add New Event", byId("saveEventButton"), "Save Event"));
async function loadEvents() {
    const list = byId("eventsList"); if (!list) return;
    const { data, error } = await supabaseClient.from("events").select("*").order("event_date", { ascending: false });
    if (error) return list.innerHTML = `<div class="empty-state">${esc(error.message)}</div>`;
    if (!data?.length) return list.innerHTML = `<div class="empty-state">No events added yet.</div>`;
    list.innerHTML = data.map(item => `<article class="content-card"><div><h3>${esc(item.title)}</h3><p>${esc(item.event_type || "Event")}</p><p>${esc(item.description)}</p><p><strong>Date:</strong> ${esc(item.event_date)}</p><p><strong>Location:</strong> ${esc(item.location)}</p><div class="content-actions"><button type="button" class="view-registrations" data-id="${item.id}" data-title="${esc(item.title)}">View / Export Registrations</button></div></div>${buttons(item.id, "edit-event", "delete-event")}</article>`).join("");
}
async function editEvent(id) {
    const { data, error } = await supabaseClient.from("events").select("*").eq("id", id).single(); if (error) return message(error.message, true);
    eventId = id; byId("eventTitle").value = data.title || ""; byId("eventType").value = data.event_type || data.category || ""; byId("eventDescription").value = data.description || ""; byId("eventDate").value = data.event_date || ""; byId("eventLocation").value = data.location || ""; byId("eventImage").value = data.cover_image_url || "";
    if (byId("eventRegistrationDeadline")) byId("eventRegistrationDeadline").value = data.registration_deadline ? new Date(data.registration_deadline).toISOString().slice(0,16) : "";
    if (byId("eventRegistrationOpen")) byId("eventRegistrationOpen").checked = data.registration_open !== false;
    eventForm.style.display = "block"; byId("saveEventButton").textContent = "Update Event"; eventForm.scrollIntoView({ behavior: "smooth" });
}
byId("saveEventButton")?.addEventListener("click", async () => {
    const deadlineValue = byId("eventRegistrationDeadline")?.value;
    const record = { title: byId("eventTitle").value.trim(), event_type: byId("eventType").value.trim() || null, description: byId("eventDescription").value.trim() || null, event_date: byId("eventDate").value || null, location: byId("eventLocation").value.trim() || null, venue: byId("eventLocation").value.trim() || null, cover_image_url: byId("eventImage").value.trim() || null, poster_url: byId("eventImage").value.trim() || null, registration_deadline: deadlineValue ? new Date(deadlineValue).toISOString() : null, registration_open: byId("eventRegistrationOpen")?.checked !== false, is_published: true };
    if (!record.title) return message("Event title is required.", true);
    const request = eventId ? supabaseClient.from("events").update(record).eq("id", eventId) : supabaseClient.from("events").insert(record);
    const { error } = await request; if (error) return message(error.message, true);
    message(eventId ? "Event updated." : "Event added."); resetForm(eventForm, "Add New Event", byId("saveEventButton"), "Save Event"); eventId = ""; await loadEvents(); await loadStats();
});

// TEAM MEMBERS
const teamForm = byId("teamMemberForm"); let memberId = "";
byId("addTeamMemberButton")?.addEventListener("click", () => {
    memberId = "";
    resetForm(teamForm, "Add New Team Member", byId("saveTeamMemberButton"), "Save Member");
    byId("memberEmail").value = "";
    teamForm.dataset.originalActive = "false";
    teamForm.style.display = "block";
    teamForm.scrollIntoView({ behavior: "smooth" });
});
byId("cancelTeamMemberButton")?.addEventListener("click", () => {
    memberId = "";
    resetForm(teamForm, "Add New Team Member", byId("saveTeamMemberButton"), "Save Member");
});
async function loadTeamMembers() {
    const list = byId("teamList"); if (!list) return;
    const { data, error } = await supabaseClient.from("team_members").select("*").order("display_order").order("created_at");
    if (error) return list.innerHTML = `<div class="empty-state">${esc(error.message)}</div>`;
    if (!data?.length) return list.innerHTML = `<div class="empty-state">No team members added yet.</div>`;
    list.innerHTML = data.map(item => `<article class="content-card"><div class="admin-record-row">${item.photo_url ? `<img class="admin-thumb" src="${esc(item.photo_url)}" alt="${esc(item.name)}">` : ""}<div><h3>${esc(item.name)}</h3><p>${esc(item.member_type)} · ${esc(item.role || "Member")}</p><p>${esc(item.branch || "Civil Engineering")}</p></div></div>${buttons(item.id, "edit-member", "delete-member")}</article>`).join("");
}
async function editMember(id) {
    const { data, error } = await supabaseClient.from("team_members").select("*").eq("id", id).single(); if (error) return message(error.message, true);
    let contact;
    try {
        contact = await callProjectNotifications({ action: "get-member-contact", member_id: Number(id) });
    } catch (error) {
        return message(error.message, true);
    }
    memberId = id; teamForm.dataset.existingPhoto = data.photo_url || ""; teamForm.dataset.originalActive = String(data.is_active !== false); byId("memberName").value = data.name || ""; byId("memberEmail").value = contact.email || ""; byId("memberType").value = data.member_type || "student"; byId("memberRole").value = data.role || ""; byId("memberDepartment").value = data.branch || ""; byId("memberBio").value = data.bio || ""; byId("memberDisplayOrder").value = data.display_order || 0; byId("memberActive").checked = data.is_active !== false;
    if (byId("memberLinkedIn")) byId("memberLinkedIn").value = data.linkedin_url || "";
    if (byId("memberDesignation")) byId("memberDesignation").value = data.designation || "";
    if (byId("memberYear")) byId("memberYear").value = data.year || "";
    teamForm.style.display = "block"; byId("saveTeamMemberButton").textContent = "Update Member"; teamForm.scrollIntoView({ behavior: "smooth" });
}
byId("saveTeamMemberButton")?.addEventListener("click", async () => {
    const input = byId("memberImage");
    const wasNewMember = !memberId;
    const email = byId("memberEmail").value.trim().toLowerCase();
    const linkedinInput = byId("memberLinkedIn")?.value.trim() || "";
    const linkedinUrl = normalizeLinkedInUrl(linkedinInput);
    if (linkedinInput && !linkedinUrl) {
        return message("Enter a valid LinkedIn profile URL, such as linkedin.com/in/username.", true);
    }
    const record = { name: byId("memberName").value.trim(), member_type: byId("memberType").value, role: byId("memberRole").value.trim() || null, branch: byId("memberDepartment").value.trim() || "Civil Engineering", bio: byId("memberBio").value.trim() || null, display_order: Number(byId("memberDisplayOrder").value) || 0, is_active: byId("memberActive").checked, linkedin_url: linkedinUrl, designation: byId("memberDesignation")?.value.trim() || null, year: byId("memberYear")?.value.trim() || null };
    if (!record.name) return message("Member name is required.", true);
    const isStudent = record.member_type.toLowerCase() === "student";
    const wasActive = teamForm.dataset.originalActive === "true";
    if (isStudent && email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return message("Enter a valid student email address.", true);
    }
    if (isStudent && record.is_active && !email && (!memberId || !wasActive)) {
        return message("Enter a student email address before activating this member.", true);
    }
    const saveButton = byId("saveTeamMemberButton");
    saveButton.disabled = true;
    try {
        if (input?.files[0]) record.photo_url = await uploadFile("team-photos", input.files[0], "members");
        else if (byId("removeMemberPhoto")?.checked) record.photo_url = null;
        else if (memberId) record.photo_url = teamForm.dataset.existingPhoto || null;
        else record.photo_url = null;
        let savedMemberId = memberId;
        if (memberId) {
            if (isStudent && email) {
                await callProjectNotifications({
                    action: "save-member-contact",
                    member_id: Number(memberId),
                    email,
                    member_type: record.member_type,
                    is_active: record.is_active
                });
            }
            const { error } = await supabaseClient.from("team_members").update(record).eq("id", memberId);
            if (error) throw error;
            if (!isStudent) {
                await callProjectNotifications({ action: "save-member-contact", member_id: Number(memberId), email: "" });
            }
        } else {
            const insertRecord = { ...record, is_active: isStudent ? false : record.is_active };
            const { data, error } = await supabaseClient.from("team_members")
                .insert(insertRecord)
                .select("id")
                .single();
            if (error) throw error;
            savedMemberId = String(data.id);
            memberId = savedMemberId;
            teamForm.dataset.originalActive = "false";
            byId("saveTeamMemberButton").textContent = "Update Member";
            if (isStudent && email) {
                await callProjectNotifications({
                    action: "save-member-contact",
                    member_id: Number(savedMemberId),
                    email,
                    member_type: record.member_type,
                    is_active: false
                });
            }
            if (isStudent && record.is_active) {
                const { error: activateError } = await supabaseClient.from("team_members")
                    .update({ is_active: true })
                    .eq("id", savedMemberId);
                if (activateError) throw activateError;
            }
        }
        resetForm(teamForm, "Add New Team Member", saveButton, "Save Member");
        memberId = "";
        const status = isStudent && record.is_active
            ? await dispatchProjectNotifications().then(result =>
                ` Member welcome: ${result.accepted} accepted by Resend, ${result.failed} failed.${result.moreQueued ? " More notifications remain queued." : ""}`)
                .catch(error => ` Member saved, but dispatch could not run; notification remains queued. ${error.message}`)
            : "";
        message(`${wasNewMember ? "Team member added." : "Team member updated."}${status}`);
        await loadTeamMembers(); await loadStats();
    } catch (error) {
        message(error.message, true);
    } finally {
        saveButton.disabled = false;
    }
});

// GALLERY
const galleryList = byId("galleryList"); const galleryInput = byId("galleryFileInput");
const galleryEditForm = byId("galleryEditForm"); let galleryId = "";
byId("uploadGalleryButton")?.addEventListener("click", () => galleryInput?.click());
async function loadGallery() {
    if (!galleryList) return; const { data, error } = await supabaseClient.from("gallery").select("*").order("uploaded_at", { ascending: false });
    if (error) return galleryList.innerHTML = `<div class="empty-state">${esc(error.message)}</div>`;
    if (!data?.length) return galleryList.innerHTML = `<div class="empty-state">No photos uploaded yet.</div>`;
    galleryList.innerHTML = data.map(item => `<article class="content-card"><img class="admin-content-image" src="${esc(item.image_url)}" alt="${esc(item.title)}"><div><h3>${esc(item.title || "Civil Club Photo")}</h3><p>${esc(item.event_name || "")}</p></div>${buttons(item.id, "edit-gallery", "delete-gallery")}</article>`).join("");
}
galleryInput?.addEventListener("change", async () => {
    try { for (const file of galleryInput.files) { const imageUrl = await uploadFile("gallery", file); const { error } = await supabaseClient.from("gallery").insert({ title: byId("newGalleryTitle").value.trim() || file.name, event_name: byId("newGalleryEvent").value.trim() || null, image_url: imageUrl }); if (error) throw error; } message("Gallery image(s) uploaded."); await loadGallery(); } catch (error) { console.error("Gallery upload error:", error); message(error.message, true); } finally { galleryInput.value = ""; }
});
async function editGallery(id) {
    const { data, error } = await supabaseClient.from("gallery").select("*").eq("id", id).single();
    if (error) return message(error.message, true);
    galleryId = id;
    galleryEditForm.dataset.existingImage = data.image_url || "";
    byId("galleryTitle").value = data.title || "";
    byId("galleryEvent").value = data.event_name || "";
    galleryEditForm.style.display = "block";
    galleryEditForm.scrollIntoView({ behavior: "smooth" });
}
byId("cancelGalleryEditButton")?.addEventListener("click", () => { resetForm(galleryEditForm, "Edit Gallery Item", byId("saveGalleryEditButton"), "Update Gallery Item"); galleryId = ""; });
byId("saveGalleryEditButton")?.addEventListener("click", async () => {
    const update = { title: byId("galleryTitle").value.trim() || null, event_name: byId("galleryEvent").value.trim() || null };
    const file = byId("galleryEditImage")?.files[0];
    try {
        if (file) update.image_url = await uploadFile("gallery", file);
        else update.image_url = galleryEditForm.dataset.existingImage || null;
        const { error } = await supabaseClient.from("gallery").update(update).eq("id", galleryId);
        if (error) throw error;
        message("Gallery item updated."); resetForm(galleryEditForm, "Edit Gallery Item", byId("saveGalleryEditButton"), "Update Gallery Item"); galleryId = ""; await loadGallery();
    } catch (error) { message(error.message, true); }
});

// ACHIEVEMENTS
const achievementForm = byId("achievementForm"); let achievementId = "";
let achievementRecords = [];
byId("addAchievementButton")?.addEventListener("click", () => {
    achievementId = "";
    resetForm(achievementForm, "Add New Achievement", byId("saveAchievementButton"), "Save Achievement");
    achievementForm.style.display = "block";
    byId("achievementCurrentAssets").hidden = true;
    achievementForm.scrollIntoView({ behavior: "smooth" });
});
byId("cancelAchievementButton")?.addEventListener("click", () => {
    achievementId = "";
    resetForm(achievementForm, "Add New Achievement", byId("saveAchievementButton"), "Save Achievement");
    byId("achievementCurrentAssets").hidden = true;
});
function renderAchievementList() {
    const list = byId("achievementsList");
    if (!list) return;
    const query = byId("achievementAdminSearch").value.trim().toLocaleLowerCase();
    const status = byId("achievementAdminStatus").value;
    const filtered = achievementRecords.filter(item => {
        if (status === "published" && item.is_published === false) return false;
        if (status === "draft" && item.is_published !== false) return false;
        const searchable = [
            item.title, item.category, item.event_name, item.competition, item.award,
            item.student_names, item.team_name, item.description, item.year
        ].filter(Boolean).join(" ").toLocaleLowerCase();
        return !query || searchable.includes(query);
    });
    if (!filtered.length) {
        list.innerHTML = `<div class="empty-state">${achievementRecords.length ? "No achievements match your filters." : "No achievements added yet."}</div>`;
        return;
    }
    list.innerHTML = filtered.map(item => `
        <article class="content-card achievement-admin-card">
            ${item.image_url ? `<img class="admin-content-image" src="${esc(item.image_url)}" alt="${esc(item.title)}">` : ""}
            <div class="achievement-admin-record">
                <span class="dashboard-label">${esc(item.category || "ACHIEVEMENT")}</span>
                <span class="achievement-status ${item.is_published === false ? "status-draft" : "status-published"}">${item.is_published === false ? "Draft" : "Published"}</span>
                <h3>${esc(item.title)}</h3>
                <p>${esc(item.event_name || item.competition || "")}${item.award ? ` · ${esc(item.award)}` : ""}${item.year ? ` · ${esc(item.year)}` : ""}</p>
                ${item.student_names || item.team_name ? `<p>${esc(item.student_names || item.team_name)}</p>` : ""}
                ${item.description ? `<p>${esc(item.description)}</p>` : ""}
            </div>
            <div class="content-actions">
                <button type="button" class="edit-achievement" data-id="${esc(item.id)}">Edit</button>
                <button type="button" class="toggle-achievement" data-id="${esc(item.id)}" data-published="${item.is_published !== false}">${item.is_published === false ? "Publish" : "Unpublish"}</button>
                <button type="button" class="delete-achievement danger-button" data-id="${esc(item.id)}">Delete</button>
            </div>
        </article>
    `).join("");
}
byId("achievementAdminSearch")?.addEventListener("input", renderAchievementList);
byId("achievementAdminStatus")?.addEventListener("change", renderAchievementList);
async function loadAchievements() {
    const list = byId("achievementsList");
    if (!list) return;
    const { data, error } = await supabaseClient.from("achievements").select("*").order("achievement_date", { ascending: false });
    if (error) {
        list.innerHTML = `<div class="empty-state">${esc(error.message)}</div>`;
        return;
    }
    achievementRecords = data || [];
    renderAchievementList();
}
async function editAchievement(id) {
    const { data, error } = await supabaseClient.from("achievements").select("*").eq("id", id).single();
    if (error) return message(error.message, true);
    achievementId = id;
    achievementForm.dataset.existingImage = data.image_url || "";
    achievementForm.dataset.existingImages = JSON.stringify(Array.isArray(data.images) ? data.images : []);
    achievementForm.dataset.existingCertificate = data.certificate_url || "";
    achievementForm.dataset.existingPoster = data.poster_url || "";
    byId("achievementTitle").value = data.title || "";
    byId("achievementDescription").value = data.description || "";
    byId("achievementDate").value = data.achievement_date || "";
    byId("achievementCategory").value = data.category || "";
    byId("achievementEventName").value = data.event_name || data.competition || "";
    byId("achievementAward").value = data.award || "";
    byId("achievementYear").value = data.year || "";
    byId("achievementStudents").value = data.student_names || "";
    byId("achievementTeam").value = data.team_name || "";
    byId("achievementPublished").checked = data.is_published !== false;
    byId("achievementFeatured").checked = data.is_featured === true;
    byId("removeAchievementImage").checked = false;
    const assets = [
        data.image_url && `<a href="${esc(data.image_url)}" target="_blank" rel="noopener noreferrer">Current cover photograph</a>`,
        data.certificate_url && `<a href="${esc(data.certificate_url)}" target="_blank" rel="noopener noreferrer">Current certificate</a>`,
        data.poster_url && `<a href="${esc(data.poster_url)}" target="_blank" rel="noopener noreferrer">Current poster</a>`,
        ...(Array.isArray(data.images) ? data.images.map((url, index) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Photograph ${index + 1}</a>`) : [])
    ].filter(Boolean);
    byId("achievementCurrentAssets").innerHTML = assets.join("");
    byId("achievementCurrentAssets").hidden = assets.length === 0;
    achievementForm.style.display = "block";
    byId("saveAchievementButton").textContent = "Update Achievement";
    achievementForm.scrollIntoView({ behavior: "smooth" });
}
byId("saveAchievementButton")?.addEventListener("click", async () => {
    const title = byId("achievementTitle").value.trim();
    if (!title) return message("Achievement title is required.", true);
    const yearValue = byId("achievementYear").value;
    const record = {
        title,
        description: byId("achievementDescription").value.trim() || null,
        achievement_date: byId("achievementDate").value || null,
        category: byId("achievementCategory").value || null,
        event_name: byId("achievementEventName").value.trim() || null,
        award: byId("achievementAward").value.trim() || null,
        year: yearValue ? Number(yearValue) : null,
        student_names: byId("achievementStudents").value.trim() || null,
        team_name: byId("achievementTeam").value.trim() || null,
        is_published: byId("achievementPublished").checked,
        is_featured: byId("achievementFeatured").checked,
        image_url: byId("removeAchievementImage").checked ? null : (achievementForm.dataset.existingImage || null),
        images: achievementForm.dataset.existingImages ? JSON.parse(achievementForm.dataset.existingImages) : [],
        certificate_url: achievementForm.dataset.existingCertificate || null,
        poster_url: achievementForm.dataset.existingPoster || null
    };
    try {
        const cover = byId("achievementImage").files[0];
        if (cover) record.image_url = await uploadFile("civil-achievement-assets", cover, "photos");
        const additionalPhotos = [...byId("achievementPhotos").files];
        for (const photo of additionalPhotos) {
            record.images.push(await uploadFile("civil-achievement-assets", photo, "photos"));
        }
        const certificate = byId("achievementCertificate").files[0];
        if (certificate) record.certificate_url = await uploadFile("civil-achievement-assets", certificate, "certificates");
        const poster = byId("achievementPoster").files[0];
        if (poster) record.poster_url = await uploadFile("civil-achievement-assets", poster, "posters");

        const request = achievementId
            ? supabaseClient.from("achievements").update(record).eq("id", achievementId)
            : supabaseClient.from("achievements").insert(record);
        const { error } = await request;
        if (error) throw error;
        message(achievementId ? "Achievement updated." : "Achievement added.");
        achievementId = "";
        resetForm(achievementForm, "Add New Achievement", byId("saveAchievementButton"), "Save Achievement");
        byId("achievementCurrentAssets").hidden = true;
        await loadAchievements();
        await loadStats();
    } catch (error) {
        message(error.message || "Unable to save the achievement.", true);
    }
});

async function toggleAchievementPublished(id, currentlyPublished) {
    const nextPublished = !currentlyPublished;
    const { error } = await supabaseClient.from("achievements").update({ is_published: nextPublished }).eq("id", id);
    if (error) return message(error.message, true);
    message(nextPublished ? "Achievement published." : "Achievement unpublished.");
    await loadAchievements();
}

async function reviewProject(id, status) {
    const { error } = await supabaseClient.from("projects")
        .update({ submission_status: status, published: false })
        .eq("id", id);
    if (error) return message(error.message, true);
    message(status === "approved" ? "Project approved. Publish it separately when ready." : "Project rejected.");
    await loadProjects();
    await loadStats();
}

async function toggleProjectPublished(id, currentlyPublished) {
    const nextPublished = !currentlyPublished;
    const { data: project, error: loadError } = await supabaseClient.from("projects")
        .select("submission_status")
        .eq("id", id)
        .single();
    if (loadError) return message(loadError.message, true);
    if (nextPublished && project.submission_status !== "approved") {
        return message("Approve the project before publishing it.", true);
    }
    if (nextPublished) {
        try {
            const { recipients } = await callProjectNotifications({
                action: "get-project-recipients",
                project_id: Number(id)
            });
            if (!recipients.length) {
                return message("Add at least one private team email in Edit Project before publishing.", true);
            }
        } catch (error) {
            return message(error.message, true);
        }
    }
    const { data: changedProject, error } = await supabaseClient.from("projects")
        .update({ published: nextPublished })
        .eq("id", id)
        .select("id")
        .maybeSingle();
    if (error) return message(error.message, true);
    if (!changedProject) return message("Project publication state was not changed.", true);
    if (!nextPublished) {
        message("Project unpublished.");
        await loadProjects();
        return;
    }
    try {
        const result = await dispatchProjectNotifications();
        message(`Project published. ${result.accepted} notification(s) accepted by Resend; ${result.failed} failed.${result.moreQueued ? " More notifications remain queued." : ""}`, Boolean(result.failed || result.moreQueued));
    } catch (error) {
        message(`Project published, but dispatch could not run. Notifications remain queued. ${error.message}`, true);
    }
    await loadProjects();
}

async function loadProjectSubmissions() {
    const list = byId("projectSubmissionsList");
    if (!list) return;
    let data;
    try {
        ({ submissions: data } = await callProjectNotifications({ action: "project-submissions" }));
    } catch (error) {
        list.innerHTML = `<div class="empty-state">${esc(error.message)}</div>`;
        return;
    }
    if (!data?.length) {
        list.innerHTML = '<div class="empty-state">No pending submissions.</div>';
        return;
    }
    list.innerHTML = data.map(item => {
        const members = Array.isArray(item.team_members)
            ? item.team_members.map(member => {
                if (typeof member === "string") {
                    return { source: {}, details: member, full_name: member.split(/\s+[—–|]\s+/)[0].trim(), email: "", member_role: "" };
                }
                const details = member.details || member.full_name || member.name || "";
                return {
                    source: member,
                    details,
                    full_name: member.full_name || member.name || details.split(/\s+[—–|]\s+/)[0].trim(),
                    email: member.email || "",
                    member_role: member.member_role || ""
                };
            }).filter(member => member.full_name || member.details)
            : [];
        return `<article class="content-card">
            <div>
                <span class="dashboard-label">${esc(item.category || "Project")}</span>
                <h3>${esc(item.title)}</h3>
                <p>${esc(item.description || "")}</p>
                ${item.technologies ? `<p><strong>Technologies:</strong> ${esc(item.technologies)}</p>` : ""}
                ${members.length ? `
                    <p><strong>Team:</strong> ${esc(members.map(member => member.full_name || member.details).join(", "))}</p>
                    <div class="submission-team-contacts">
                        ${members.map((member, index) => `
                            <label>${esc(member.full_name || member.details)} email
                                <input class="submission-team-contact" type="email" maxlength="254"
                                    data-member-name="${esc(member.full_name || member.details)}"
                                    data-member-details="${esc(member.details)}"
                                    data-member-role="${esc(member.member_role)}"
                                    data-member-source="${esc(JSON.stringify(member.source))}"
                                    value="${esc(member.email)}"
                                    placeholder="student@nmit.ac.in">
                            </label>
                        `).join("")}
                    </div>
                ` : ""}
                <label>Submitting student
                    <input class="submission-student-name" type="text" maxlength="160" value="${esc(item.submitter_name || "")}" placeholder="Student full name" required>
                </label>
                <label>Student email
                    <input class="submission-student-email" type="email" maxlength="254" value="${esc(item.submitter_email || "")}" placeholder="student@nmit.ac.in" required>
                </label>
                <p><strong>Submitted:</strong> ${esc(formatAdminDate(item.created_at))}</p>
            </div>
            <div class="content-actions">
                <button type="button" class="approve-submission primary-button" data-id="${esc(item.id)}">Approve</button>
                <button type="button" class="reject-submission danger-button" data-id="${esc(item.id)}">Reject</button>
            </div>
        </article>`;
    }).join("");
}

async function reviewSubmission(id, approve) {
    const button = [...document.querySelectorAll(approve ? ".approve-submission" : ".reject-submission")]
        .find(item => item.dataset.id === String(id));
    const card = button?.closest(".content-card");
    const submitterName = card?.querySelector(".submission-student-name")?.value.trim() || "";
    const submitterEmail = card?.querySelector(".submission-student-email")?.value.trim() || "";
    const teamMembers = [...(card?.querySelectorAll(".submission-team-contact") || [])].map(input => ({
        ...JSON.parse(input.dataset.memberSource || "{}"),
        full_name: input.dataset.memberName || "",
        details: input.dataset.memberDetails || "",
        member_role: input.dataset.memberRole || null,
        email: input.value.trim().toLowerCase()
    }));
    if (!submitterName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(submitterEmail)) {
        return message("Enter the submitting student's name and a valid email address before review.", true);
    }
    if (approve && teamMembers.some(member =>
        !member.email || member.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(member.email))) {
        return message("Enter a valid email address for every team member before approval.", true);
    }
    if (!confirm(approve
        ? "Approve this submission? Publication is a separate action."
        : "Reject this project submission?")) return;
    const rejectionReason = approve ? null : window.prompt("Optional rejection reason for the student:", "");
    if (!approve && rejectionReason === null) return;
    const { data, error } = await supabaseClient.rpc("review_civil_project_submission_with_notifications", {
        p_submission_id: Number(id),
        p_approve: approve,
        p_rejection_reason: rejectionReason,
        p_submitter_name: submitterName,
        p_submitter_email: submitterEmail,
        p_team_members: approve ? teamMembers : null
    });
    if (error) return message(error.message, true);
    let deliveryMessage = "";
    try {
        const result = await dispatchProjectNotifications();
        deliveryMessage = ` ${result.accepted} email(s) accepted by Resend; ${result.failed} failed.${result.moreQueued ? " More notifications remain queued." : ""}`;
    } catch (dispatchError) {
        deliveryMessage = ` Email dispatch could not run; notifications remain queued. ${dispatchError.message}`;
    }
    message(approve
        ? `Submission approved as project ${data}; it remains unpublished until you publish it.${deliveryMessage}`
        : `Submission rejected.${deliveryMessage}`);
    await Promise.all([loadProjectSubmissions(), loadProjects(), loadStats()]);
}

async function exportEventRegistrations(id, title) {
    const { data, error } = await supabaseClient
        .from("event_registrations")
        .select("*")
        .eq("event_id", id)
        .order("created_at", { ascending: true });
    if (error) return message(error.message, true);
    if (!data?.length) return message("No registrations have been submitted yet.");

    const headers = ["Full Name","USN","Email","Phone","Department","Academic Year","Participation","Team Name","Registered At"];
    const rows = data.map(row => [
        row.full_name,row.usn,row.email,row.phone,row.department,row.academic_year,
        row.participation_type,row.team_name || "",row.created_at
    ]);
    const csv = [headers, ...rows].map(row => row.map(value => `"${String(value ?? "").replace(/"/g,'""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${String(title).replace(/[^a-z0-9]+/gi,"-").toLowerCase()}-registrations.csv`;
    link.click();
    URL.revokeObjectURL(url);
    message(`${data.length} registration(s) exported.`);
}

function formatAdminDate(value) {
    if (!value) return "—";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
}

async function loadNotificationHistory() {
    const list = byId("notificationHistoryList");
    const status = byId("notificationHistoryMessage");
    if (!list) return;
    list.innerHTML = '<div class="empty-state">Loading notification history...</div>';
    try {
        const { notifications } = await callProjectNotifications({ action: "history" });
        if (!notifications.length) {
            list.innerHTML = '<div class="empty-state">No notification activity yet.</div>';
            return;
        }
        const labels = {
            project_approved: "Project approved",
            project_rejected: "Project rejected",
            project_published: "Project published",
            member_welcome: "Club member welcome"
        };
        list.innerHTML = notifications.map(item => `
            <article class="content-card notification-history-card">
                <div>
                    <span class="dashboard-label">${esc(labels[item.event_type] || item.event_type)}</span>
                    <h3>${item.event_type === "member_welcome" ? "Member:" : "Project:"} ${esc(item.entity_title || "Notification")}</h3>
                    <p><strong>Recipient:</strong> ${esc(item.recipient_name)} · ${esc(item.recipient_email)}</p>
                    <p><strong>Status:</strong> ${item.status === "accepted" ? "Accepted by Resend" : esc(item.status)}</p>
                    <p><strong>Created:</strong> ${esc(formatAdminDate(item.created_at))} · <strong>Last attempt:</strong> ${esc(formatAdminDate(item.last_attempt_at))} · <strong>Accepted:</strong> ${esc(formatAdminDate(item.accepted_at))}</p>
                    <p><strong>Attempts:</strong> ${esc(item.attempt_count)}</p>
                    ${item.last_error ? `<p class="error-message"><strong>Failure:</strong> ${esc(item.last_error)}</p>` : ""}
                    ${item.provider_message_id ? `<p><strong>Provider reference:</strong> ${esc(item.provider_message_id)}</p>` : ""}
                </div>
                ${item.status === "failed" ? `<button type="button" class="retry-notification secondary-button" data-id="${esc(item.id)}">Retry email</button>` : ""}
            </article>
        `).join("");
        if (status) status.textContent = "Resend acceptance is shown as provider accepted; it does not confirm inbox delivery.";
    } catch (error) {
        list.innerHTML = `<div class="empty-state">${esc(error.message)}</div>`;
        if (status) status.textContent = "Unable to load notification history.";
    }
}

async function retryNotification(id) {
    if (!confirm("Retry this failed email?")) return;
    try {
        const result = await callProjectNotifications({ action: "retry", id });
        message(result.status === "accepted"
            ? "Email accepted by Resend."
            : "Retry attempted, but the provider did not accept the email.", result.status !== "accepted");
    } catch (error) {
        message(error.message, true);
    }
    await loadNotificationHistory();
}

byId("refreshNotificationHistory")?.addEventListener("click", loadNotificationHistory);
byId("processNotificationQueue")?.addEventListener("click", async () => {
    const button = byId("processNotificationQueue");
    button.disabled = true;
    try {
        const result = await dispatchProjectNotifications();
        message(`${result.accepted} email(s) accepted by Resend; ${result.failed} failed; ${result.processed} attempted.${result.moreQueued ? " More notifications remain queued." : ""}`, Boolean(result.failed || result.moreQueued));
    } catch (error) {
        message(error.message, true);
    } finally {
        button.disabled = false;
    }
    await loadNotificationHistory();
});

async function loadAdminManagement() {
    if (currentAdminRole !== "super_admin" || !byId("administratorsList")) return;
    byId("administratorsList").innerHTML = '<p class="empty-state">Loading administrators…</p>';
    byId("pendingInvitationsList").innerHTML = '<p class="empty-state">Loading invitations…</p>';
    try {
        const { administrators, invitations } = await callAdminManagement({ action: "list" });
        byId("administratorsList").innerHTML = administrators.length
            ? administrators.map(admin => `
                <article class="admin-management-card">
                    <div class="admin-management-person">
                        <strong>${esc(admin.full_name || "Administrator")}</strong>
                        <span>${esc(admin.email || "")}</span>
                        <small>Added ${esc(formatAdminDate(admin.created_at))} · Last login ${esc(formatAdminDate(admin.last_login))}</small>
                    </div>
                    <span class="role-badge role-${esc(admin.role)}">${esc(admin.role.replace("_", " "))}</span>
                    <span class="account-status status-${esc(admin.status)}">${esc(admin.status)}</span>
                    <div class="admin-management-actions">
                        ${admin.status === "active" ? `
                            <label class="sr-only" for="adminRole-${esc(admin.user_id)}">Role for ${esc(admin.full_name || admin.email)}</label>
                            <select id="adminRole-${esc(admin.user_id)}" class="admin-role-select" data-admin-role>
                                ${["super_admin","admin","content_manager"].map(role => `<option value="${role}" ${role === admin.role ? "selected" : ""}>${role.replace("_", " ")}</option>`).join("")}
                            </select>
                            <button type="button" class="secondary-button change-admin-role" data-user-id="${esc(admin.user_id)}">Change Role</button>
                            <button type="button" class="secondary-button suspend-admin" data-user-id="${esc(admin.user_id)}" ${admin.user_id === currentAdminUserId ? "disabled" : ""}>Suspend</button>
                            <button type="button" class="danger-button remove-admin" data-user-id="${esc(admin.user_id)}" ${admin.user_id === currentAdminUserId ? "disabled" : ""}>Remove Access</button>
                        ` : `<span class="form-help">Access is inactive</span>`}
                    </div>
                </article>`).join("")
            : '<p class="empty-state">No administrators are registered yet.</p>';

        byId("pendingInvitationsList").innerHTML = invitations.length
            ? invitations.map(invite => `
                <article class="admin-management-card">
                    <div class="admin-management-person">
                        <strong>${esc(invite.full_name)}</strong>
                        <span>${esc(invite.email)}</span>
                        <small>Invited ${esc(formatAdminDate(invite.created_at))}</small>
                    </div>
                    <span class="role-badge role-${esc(invite.role)}">${esc(invite.role.replace("_", " "))}</span>
                    <span class="account-status status-invited">pending</span>
                    <div class="admin-management-actions">
                        <button type="button" class="secondary-button resend-admin-invite" data-invitation-id="${esc(invite.id)}">Resend</button>
                        <button type="button" class="danger-button revoke-admin-invite" data-invitation-id="${esc(invite.id)}">Revoke Invitation</button>
                    </div>
                </article>`).join("")
            : '<p class="empty-state">No pending invitations.</p>';
    } catch (error) {
        byId("administratorsList").innerHTML = `<p class="empty-state">${esc(error.message)}</p>`;
        byId("pendingInvitationsList").replaceChildren();
    }
}

const inviteAdminModal = byId("inviteAdminModal");
byId("inviteAdminButton")?.addEventListener("click", () => {
    byId("inviteAdminError").textContent = "";
    inviteAdminModal.hidden = false;
});
document.querySelectorAll("[data-close-admin-modal]").forEach(button => button.addEventListener("click", () => {
    inviteAdminModal.hidden = true;
}));
byId("inviteAdminForm")?.addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = byId("sendAdminInviteButton");
    const errorBox = byId("inviteAdminError");
    button.disabled = true;
    button.textContent = "Sending Invitation…";
    errorBox.textContent = "";
    const fields = Object.fromEntries(new FormData(form).entries());
    try {
        const result = await callAdminManagement({
            action: "invite",
            full_name: fields.full_name,
            email: fields.email,
            role: fields.role,
        });
        message(result.message || "Invitation email sent.");
        form.reset();
        inviteAdminModal.hidden = true;
        await loadAdminManagement();
    } catch (error) {
        errorBox.textContent = error.message;
    } finally {
        button.disabled = false;
        button.textContent = "Send Invitation";
    }
});

async function runAdminManagementAction(action, id, extra = {}) {
    try {
        await callAdminManagement({ action, ...extra, ...(action.includes("invitation") ? { id } : { user_id: id }) });
        message("Administrator access updated.");
        await loadAdminManagement();
    } catch (error) {
        message(error.message, true);
    }
}

async function loadAnnouncements() {
    const list = byId("announcementsList");
    if (!list) return;
    const { data, error } = await supabaseClient.from("announcements")
        .select("*").order("created_at", { ascending: false });
    if (error) {
        list.innerHTML = `<div class="empty-state">${esc(error.message)}</div>`;
        return;
    }
    list.innerHTML = data?.length ? data.map(item => `
        <article class="content-card">
            <div><h3>${esc(item.title)}</h3><p>${esc(item.content || "")}</p>
            <p><strong>${item.is_published ? "Published" : "Draft"}</strong> · ${esc(formatAdminDate(item.created_at))}</p></div>
            <div class="content-actions">
                <button type="button" class="edit-announcement" data-id="${esc(item.id)}">Edit</button>
                <button type="button" class="delete-announcement danger-button" data-id="${esc(item.id)}">Delete</button>
            </div>
        </article>`).join("") : '<div class="empty-state">No announcements yet.</div>';
}

let announcementId = "";
byId("addAnnouncementButton")?.addEventListener("click", () => {
    announcementId = "";
    byId("announcementTitle").value = "";
    byId("announcementContent").value = "";
    byId("announcementPublished").checked = true;
    byId("announcementForm").hidden = false;
});
byId("cancelAnnouncementButton")?.addEventListener("click", () => {
    byId("announcementForm").hidden = true;
    announcementId = "";
});
byId("saveAnnouncementButton")?.addEventListener("click", async () => {
    const record = {
        title: byId("announcementTitle").value.trim(),
        content: byId("announcementContent").value.trim() || null,
        is_published: byId("announcementPublished").checked,
    };
    if (!record.title) return message("Announcement title is required.", true);
    const request = announcementId
        ? supabaseClient.from("announcements").update(record).eq("id", announcementId)
        : supabaseClient.from("announcements").insert(record);
    const { error } = await request;
    if (error) return message(error.message, true);
    byId("announcementForm").hidden = true;
    announcementId = "";
    message("Announcement saved.");
    await loadAnnouncements();
});
async function editAnnouncement(id) {
    const { data, error } = await supabaseClient.from("announcements").select("*").eq("id", id).single();
    if (error) return message(error.message, true);
    announcementId = id;
    byId("announcementTitle").value = data.title || "";
    byId("announcementContent").value = data.content || "";
    byId("announcementPublished").checked = data.is_published !== false;
    byId("announcementForm").hidden = false;
    byId("announcementForm").scrollIntoView({ behavior: "smooth" });
}

// Delegated row actions keep dynamically refreshed lists working.
document.addEventListener("click", event => {
    const adminButton = event.target.closest(".admin-management-actions button");
    if (adminButton) {
        const userId = adminButton.dataset.userId;
        const invitationId = adminButton.dataset.invitationId;
        if (adminButton.classList.contains("change-admin-role")) {
            const role = adminButton.parentElement.querySelector("[data-admin-role]").value;
            if (confirm(`Change this administrator's role to ${role.replace("_", " ")}?`)) runAdminManagementAction("change-role", userId, { role });
        } else if (adminButton.classList.contains("suspend-admin")) {
            if (confirm("Suspend this administrator? Their database access will be revoked immediately.")) runAdminManagementAction("suspend", userId);
        } else if (adminButton.classList.contains("remove-admin")) {
            if (confirm("Remove this administrator's access? This cannot be undone from this page.")) runAdminManagementAction("remove", userId);
        } else if (adminButton.classList.contains("resend-admin-invite")) {
            if (confirm("Invalidate the previous invitation link and send a fresh invitation?")) runAdminManagementAction("resend-invitation", invitationId);
        } else if (adminButton.classList.contains("revoke-admin-invite")) {
            if (confirm("Revoke this pending invitation?")) runAdminManagementAction("revoke-invitation", invitationId);
        }
        return;
    }
    const submissionButton = event.target.closest(".approve-submission, .reject-submission");
    if (submissionButton) {
        reviewSubmission(submissionButton.dataset.id, submissionButton.classList.contains("approve-submission"));
        return;
    }
    const retryButton = event.target.closest(".retry-notification");
    if (retryButton) {
        retryNotification(retryButton.dataset.id);
        return;
    }
    const button = event.target.closest("button[data-id]"); if (!button) return; const id = button.dataset.id;
    if (button.classList.contains("edit-project")) editProject(id); if (button.classList.contains("delete-project")) removeProject(id);
    if (button.classList.contains("edit-event")) editEvent(id); if (button.classList.contains("delete-event")) removeRecord("events", id, "event", loadEvents);
    if (button.classList.contains("edit-member")) editMember(id); if (button.classList.contains("delete-member")) removeRecord("team_members", id, "team member", loadTeamMembers);
    if (button.classList.contains("edit-gallery")) editGallery(id); if (button.classList.contains("delete-gallery")) removeRecord("gallery", id, "gallery item", loadGallery);
    if (button.classList.contains("edit-achievement")) editAchievement(id); if (button.classList.contains("delete-achievement")) removeRecord("achievements", id, "achievement", loadAchievements);
    if (button.classList.contains("toggle-achievement")) toggleAchievementPublished(id, button.dataset.published === "true");
    if (button.classList.contains("approve-project")) reviewProject(id, "approved");
    if (button.classList.contains("reject-project")) reviewProject(id, "rejected");
    if (button.classList.contains("toggle-project-publication")) toggleProjectPublished(id, button.dataset.published === "true");
    if (button.classList.contains("view-registrations")) exportEventRegistrations(id, button.dataset.title);
    if (button.classList.contains("edit-announcement")) editAnnouncement(id);
    if (button.classList.contains("delete-announcement")) removeRecord("announcements", id, "announcement", loadAnnouncements);
});

async function loadStats() {
    const counts = [["projects", "projectsCount"]];
    if (currentAdminRole === "super_admin" || currentAdminRole === "admin") {
        counts.push(["team_members", "membersCount"], ["events", "eventsCount"]);
    }
    if (currentAdminRole === "super_admin") counts.push(["achievements", "achievementsCount"]);
    for (const [table, id] of counts) {
        const { count, error } = await supabaseClient.from(table).select("*", { count: "exact", head: true });
        if (error) message(error.message, true);
        else if (byId(id)) byId(id).textContent = count ?? 0;
    }
    const { count, error } = await supabaseClient.from("projects").select("*", { count: "exact", head: true }).not("hackathon", "is", null).neq("hackathon", "");
    if (error) message(error.message, true);
    else if (byId("hackathonsCount")) byId("hackathonsCount").textContent = count ?? 0;
}

(async () => {
    if (!byId("logoutButton")) return;
    if (!await requireAdmin()) return;
    showSection("overview");
    const loads = [loadProjects(), loadProjectSubmissions(), loadGallery(), loadStats()];
    if (currentAdminRole === "super_admin") {
        loads.push(loadWebsiteSettings(), loadEvents(), loadTeamMembers(), loadAchievements(), loadAdminManagement(), loadAnnouncements());
    } else if (currentAdminRole === "admin") {
        loads.push(loadEvents(), loadTeamMembers());
    } else if (currentAdminRole === "content_manager") {
        loads.push(loadAnnouncements());
    }
    await Promise.all(loads);
})();
