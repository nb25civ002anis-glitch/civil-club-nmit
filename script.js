// =========================================
// CIVIL CLUB WEBSITE
// Dynamic Public Website
// =========================================

const SUPABASE_URL =
    "https://glndtqrdalbsggzszfcv.supabase.co";

const SUPABASE_KEY =
    "sb_publishable_Td0EeZNm8bY8fFmubDrKAQ_3DAvzR_a";

const supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_KEY
);

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    }[character]));
}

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

function getInitials(name, fallback = "CE") {
    const initials = String(name || "")
        .split(/\s+/)
        .filter(Boolean)
        .map(word => word[0])
        .join("")
        .substring(0, 2)
        .toUpperCase();
    return initials || fallback;
}


// =========================================
// NAVBAR
// =========================================

const navbar = document.querySelector(".navbar");

window.addEventListener("scroll", () => {
    if (!navbar) return;
    navbar.classList.toggle("scrolled", window.scrollY > 50);
});


// =========================================
// SMOOTH SCROLL
// =========================================

document.querySelectorAll('a[href^="#"]').forEach(link => {

    link.addEventListener("click", function (event) {

        const targetId = this.getAttribute("href");

        if (targetId === "#") return;

        const target = document.querySelector(targetId);

        if (target) {
            event.preventDefault();

            target.scrollIntoView({
                behavior: "smooth",
                block: "start"
            });
            if (navToggle?.getAttribute("aria-expanded") === "true") {
                navToggle.setAttribute("aria-expanded", "false");
                navToggle.setAttribute("aria-label", "Open navigation");
                primaryNavigation?.classList.remove("open");
            }
        }

    });

});

const navToggle = document.querySelector(".nav-toggle");
const primaryNavigation = document.getElementById("primaryNavigation");
navToggle?.addEventListener("click", () => {
    const open = navToggle.getAttribute("aria-expanded") === "true";
    navToggle.setAttribute("aria-expanded", String(!open));
    navToggle.setAttribute("aria-label", open ? "Open navigation" : "Close navigation");
    primaryNavigation?.classList.toggle("open", !open);
});

function populateProjectFilters(projects) {
    const categoryFilter = document.getElementById("projectCategoryFilter");
    if (!categoryFilter) return;
    const categories = [...new Set(projects.map(project => project.category).filter(Boolean))].sort();
    categoryFilter.innerHTML = '<option value="">All categories</option>' +
        categories.map(category => `<option value="${escapeHtml(category)}">${escapeHtml(category)}</option>`).join("");
}

function applyProjectFilters() {
    const search = (document.getElementById("projectSearch")?.value || "").toLowerCase();
    const category = document.getElementById("projectCategoryFilter")?.value || "";
    const status = document.getElementById("projectStatusFilter")?.value || "";
    const filtered = (window.publicProjects || []).filter(project =>
        (!search || `${project.title} ${project.description} ${project.technologies || ""}`.toLowerCase().includes(search)) &&
        (!category || project.category === category) &&
        (!status || project.status === status)
    );
    renderProjectCards(filtered);
}

["projectSearch", "projectCategoryFilter", "projectStatusFilter"].forEach(id => {
    document.getElementById(id)?.addEventListener(id === "projectSearch" ? "input" : "change", applyProjectFilters);
});


// =========================================
// LOAD PROJECTS
// =========================================

async function loadProjects() {

    const container = document.querySelector(".project-grid");

    if (!container) return;

    const { data, error } = await supabaseClient
        .from("projects")
        .select("*")
        .eq("published", true)
        .eq("submission_status", "approved")
        .order("created_at", {
            ascending: false
        });

    if (error) {
        console.error("Projects error:", error);

        container.innerHTML = `
            <div class="empty-state">
                Unable to load projects.
            </div>
        `;

        return;
    }

    if (!data || data.length === 0) {

        container.innerHTML = `
            <div class="empty-state">
                No projects added yet.
            </div>
        `;

        return;
    }

    container.innerHTML = "";
    window.publicProjects = data;
    populateProjectFilters(data);
    renderProjectCards(data);
    const requestedProjectId = new URLSearchParams(window.location.search).get("project");
    if (requestedProjectId) {
        const projectButton = [...container.querySelectorAll(".project-details-button")]
            .find(button => button.dataset.projectId === requestedProjectId);
        projectButton?.click();
    }

}

function renderProjectCards(projects) {
    const container = document.querySelector(".project-grid");
    if (!container) return;
    container.innerHTML = "";
    if (!projects.length) {
        container.innerHTML = '<div class="empty-state">No projects match your filters.</div>';
        return;
    }
    projects.forEach(project => {

        const card = document.createElement("article");

        card.className = "project-card";

        const imageUrl = project.cover_image_url || "";

        const category =
            project.category || "ENGINEERING";

        const title =
            project.title || "Untitled Project";

        const description =
            project.description || "";

        const hackathon =
            project.hackathon || "";

        const status = project.status || "";

        card.innerHTML = `
            <div class="project-image${imageUrl ? " has-cover" : ""}" aria-hidden="true">
                ${imageUrl ? `
                    <img
                        class="project-cover"
                        src="${escapeHtml(imageUrl)}"
                        alt=""
                        loading="lazy"
                    >
                ` : ""}
                <span class="project-image-mark"></span>
            </div>

            <div class="project-content">
                <span class="project-category">${escapeHtml(category)}</span>
                <h3>${escapeHtml(title)}</h3>

                ${description ? `<p>${escapeHtml(description)}</p>` : ""}

                ${
                    hackathon
                    ? `
                        <p class="project-meta">
                            <strong>Hackathon:</strong>
                            ${escapeHtml(hackathon)}
                        </p>
                    `
                    : ""
                }

                <div class="project-card-footer">
                    ${status ? `<span class="project-status">${escapeHtml(status)}</span>` : ""}
                    <button
                        type="button"
                        class="project-details-button"
                        data-project-id="${escapeHtml(project.id)}"
                    >
                        View Project <span aria-hidden="true">→</span>
                    </button>
                </div>

            </div>

        `;

        const cover = card.querySelector(".project-cover");
        cover?.addEventListener("error", () => {
            const media = cover.parentElement;
            cover.remove();
            media.classList.remove("has-cover");
        });

        container.appendChild(card);

    });

}
// =========================================
// PROJECT DETAILS BUTTON
// =========================================

let projectModalTrigger = null;

document.addEventListener("click", async (event) => {

    const button = event.target.closest(".project-details-button");

    if (!button) return;

    const projectId = button.getAttribute("data-project-id");

    if (!projectId) return;

    projectModalTrigger = button;

    console.log("Project selected:", projectId);

    const { data: project, error } = await supabaseClient
        .from("projects")
        .select("*")
        .eq("id", projectId)
        .single();

    if (error) {

        console.error("Project details error:", error);

        alert("Unable to load project details.");

        return;
    }

    if (!project) return;
    // Load project-specific team members

const { data: projectTeam, error: teamError } =
    await supabaseClient
        .from("project_team_members")
        .select("*")
        .eq("project_id", project.id)
        .order("display_order", {
            ascending: true
        });

if (teamError) {

    console.error(
        "Project team error:",
        teamError
    );

}
// ========================================
// LOAD PROJECT GALLERY
// ========================================

const { data: projectGallery, error: galleryError } =
    await supabaseClient
        .from("project_gallery")
        .select("*")
        .eq("project_id", project.id)
        .order("display_order", {
            ascending: true
        });

if (galleryError) {
    console.error("Project gallery error:", galleryError);
}

    // Modal elements

    const modal =
        document.getElementById("projectModal");

    const modalImage =
        document.getElementById("projectModalImage");

    const modalCover =
        document.getElementById("projectModalCover");

    const modalCategory =
        document.getElementById("projectModalCategory");

    const modalTitle =
        document.getElementById("projectModalTitle");

    const modalHackathon =
        document.getElementById("projectModalHackathon");

    const modalStatus =
        document.getElementById("projectModalStatus");

    const modalDescription =
        document.getElementById("projectModalDescription");
        const modalTeam =
    document.getElementById("projectModalTeam");


    if (!modal) {
        console.error("Project modal not found.");
        return;
    }
// Clear dynamically added project details from previous project
document
    .querySelectorAll(".project-modal-info, .project-gallery-section")
    .forEach(element => element.remove());

    // Fill modal content

    const coverUrl = project.cover_image_url || "";
    modalCover.hidden = !coverUrl;
    modalCover.dataset.coverUrl = coverUrl;
    modalImage.classList.toggle("has-cover", Boolean(coverUrl));
    modalCover.onerror = () => {
        if (modalCover.dataset.coverUrl !== coverUrl) return;
        modalCover.hidden = true;
        modalCover.removeAttribute("src");
        modalImage.classList.remove("has-cover");
    };
    if (coverUrl) {
        modalCover.src = coverUrl;
    } else {
        modalCover.removeAttribute("src");
    }


    modalCategory.textContent =
        project.category || "ENGINEERING";


    modalTitle.textContent =
        project.title || "Untitled Project";


    modalHackathon.innerHTML =
        project.hackathon
            ? `<strong>Hackathon:</strong> ${escapeHtml(project.hackathon)}`
            : "";


    modalStatus.textContent =
        project.status
            ? `Status: ${project.status}`
            : "";


    modalDescription.textContent =
        project.description || "";
        // =========================================
// PROJECT PHOTO GALLERY
// =========================================

const gallerySection = document.createElement("div");
gallerySection.className = "project-gallery-section";

const galleryTitle = document.createElement("h3");
galleryTitle.textContent = "Project Gallery";

gallerySection.appendChild(galleryTitle);

const galleryGrid = document.createElement("div");
galleryGrid.className = "project-gallery-grid";

if (projectGallery && projectGallery.length > 0) {

    projectGallery.forEach(photo => {

        const imageWrapper = document.createElement("div");
        imageWrapper.className = "project-gallery-item";

        const image = document.createElement("img");
        image.src = photo.image_url;
        image.alt = photo.caption || project.title || "Project photo";
        image.loading = "lazy";

        imageWrapper.appendChild(image);

        if (photo.caption) {
            const caption = document.createElement("p");
            caption.textContent = photo.caption;
            imageWrapper.appendChild(caption);
        }

        galleryGrid.appendChild(imageWrapper);
    });

    gallerySection.appendChild(galleryGrid);

    modalDescription.parentElement.appendChild(gallerySection);
}

    
        // ==========================================
// PROJECT INFORMATION
// ==========================================

const projectInfo = document.createElement("div");

projectInfo.className = "project-modal-info";

projectInfo.innerHTML = `

    ${
        project.project_date
            ? `
                <div class="project-info-item">

                    <span>DATE</span>

                    <strong>
                        ${new Date(project.project_date)
                            .toLocaleDateString("en-IN", {
                                day: "numeric",
                                month: "long",
                                year: "numeric"
                            })}
                    </strong>

                </div>
              `
            : ""
    }


    ${
        project.problem_statement
            ? `
                <div class="project-info-block">

                    <span>PROBLEM STATEMENT</span>

                    <p>
                        ${escapeHtml(project.problem_statement)}
                    </p>

                </div>
              `
            : ""
    }


    ${
        project.result
            ? `
                <div class="project-info-block">

                    <span>RESULT / ACHIEVEMENT</span>

                    <p>
                        ${escapeHtml(project.result)}
                    </p>

                </div>
              `
            : ""
    }

`;

const modalContent =
    document.querySelector(".project-modal-body");

if (modalContent) {

    modalContent.appendChild(projectInfo);

}
// ==========================================
// DISPLAY PROJECT TEAM
// ==========================================

if (modalTeam) {

    if (projectTeam && projectTeam.length > 0) {

        modalTeam.innerHTML = `

            <div class="project-team-heading">

                <span>PROJECT TEAM</span>

                <h3>Participating Members</h3>

            </div>

            <div class="project-team-list">

                ${projectTeam.map(member => {
                    const linkedinUrl = normalizeLinkedInUrl(member.linkedin_url);
                    return `

                    <div class="project-team-member">

                        <div class="project-team-avatar">

                            ${escapeHtml(getInitials(member.member_name))}

                        </div>

                        <div class="project-team-member-info">

                            <strong>
                                ${escapeHtml(member.member_name)}
                            </strong>

                            <span>

                                ${
                                    member.is_lead
                                        ? "Team Lead"
                                        : escapeHtml(member.member_role || "Member")
                                }

                            </span>
                            ${linkedinUrl ? `
                                <a class="team-linkedin-link"
                                   href="${escapeHtml(linkedinUrl)}"
                                   target="_blank"
                                   rel="noopener noreferrer"
                                   aria-label="View ${escapeHtml(member.member_name || "team member")} on LinkedIn">
                                    View LinkedIn Profile
                                </a>
                            ` : ""}

                        </div>

                    </div>

                `;
                }).join("")}

            </div>

        `;

    } else {

        modalTeam.innerHTML = "";

    }

}


    // Open modal

    modal.classList.add("active");
    modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
    window.requestAnimationFrame(() => modal.querySelector(".project-modal-close")?.focus());

});

// =========================================
// CLOSE PROJECT DETAILS MODAL
// =========================================

const projectModal =
    document.getElementById("projectModal");

const projectModalClose =
    document.getElementById("projectModalClose");

const projectModalOverlay =
    document.querySelector(".project-modal-overlay");


function closeProjectModal() {

    const modal = document.getElementById("projectModal");

    if (!modal) return;

    modal.classList.remove("active");
    projectModalTrigger?.focus();
    projectModalTrigger = null;
    modal.setAttribute("aria-hidden", "true");

    document.body.classList.remove("modal-open");

}
// Close button

document.addEventListener("click", (event) => {

    const closeButton =
        event.target.closest("#projectModalClose");

    if (!closeButton) return;

    event.preventDefault();
    event.stopPropagation();

    closeProjectModal();

});


// Close when clicking outside the modal

document.addEventListener("click", event => {
    if (event.target.matches?.(".project-modal-overlay")) {
        closeProjectModal();
    }
});


// Close with Escape key

document.addEventListener("keydown", (event) => {

    if (event.key === "Escape") {

        closeProjectModal();

    }

});
// =========================================
// LOAD EVENTS
// =========================================

async function loadEvents() {

    const container = document.querySelector(".event-list");

    if (!container) return;

    const { data, error } = await supabaseClient
        .from("events")
        .select("*")
        .eq("is_published", true)
        .order("event_date", {
            ascending: true
        });

    if (error) {
        console.error("Events error:", error);
        container.innerHTML = '<div class="empty-state">Unable to load events.</div>';
        return;
    }

    if (!data || data.length === 0) {

        container.innerHTML = `
            <div class="empty-state">
                No events announced yet.
            </div>
        `;

        return;
    }

    container.innerHTML = "";

    data.forEach(event => {

        const date = event.event_date
            ? new Date(event.event_date)
            : null;

        const day = date
            ? date.getDate().toString().padStart(2, "0")
            : "--";

        const card = document.createElement("div");

        card.className = "event-card";

        card.innerHTML = `

            <div class="event-date">

                <strong>${day}</strong>

                <span>
                    ${escapeHtml(event.event_type || "EVENT")}
                </span>

            </div>

            <div class="event-info">

                <span>
                    ${escapeHtml(event.event_type || "EVENT")}
                </span>

                <h3>
                    ${escapeHtml(event.title || "Event")}
                </h3>

                <p>
                    ${escapeHtml(event.description || "")}
                </p>
                <button type="button" class="event-register-button" data-event-id="${escapeHtml(event.id)}"
                    data-event-title="${escapeHtml(event.title || "Event")}"
                    data-deadline="${escapeHtml(event.registration_deadline || "")}">
                    ${event.registration_open === false ? "Registration Closed" : "Register"}
                </button>
            </div>

            <div class="event-arrow">
                →
            </div>

        `;

        container.appendChild(card);

    });
}


// =========================================
// LOAD TEAM
// =========================================

async function loadTeam() {

    const container = document.querySelector(".team-grid");

    if (!container) return;

    try {

        const { data, error } = await supabaseClient
            .from("team_members")
            .select("*")
            .eq("is_active", true)
            .order("display_order", {
                ascending: true
            })
            .order("created_at", {
                ascending: true
            });

        if (error) {
            throw error;
        }

        if (!data || data.length === 0) {
            container.innerHTML = `
                <div class="empty-state">
                    No team members added yet.
                </div>
            `;
            return;
        }

        // -----------------------------------------
        // SEPARATE FACULTY AND STUDENTS
        // -----------------------------------------

        const faculty = data.filter(member =>
            (member.member_type || "").toLowerCase().includes("faculty") ||
            (member.member_type || "").toLowerCase().includes("mentor")
        );

        const students = data.filter(member =>
            !(member.member_type || "").toLowerCase().includes("faculty") &&
            !(member.member_type || "").toLowerCase().includes("mentor")
        );

        // -----------------------------------------
        // CREATE MEMBER CARD
        // -----------------------------------------
function createMemberCard(member, showPhoto = true) {

    const initials = getInitials(member.name);

    const photoHTML =
        showPhoto && member.photo_url
            ? `
                <div class="team-photo-wrapper">
                    <img
                        src="${escapeHtml(member.photo_url)}"
                        alt="${escapeHtml(member.name || "Team Member")}"
                        class="team-member-photo"
                        data-fallback-initials="${escapeHtml(initials)}"
                    >
                </div>
            `
            : `
                <div class="team-avatar">
                    ${escapeHtml(initials)}
                </div>
            `;

        const role = member.role || (
            (member.member_type || "").toLowerCase().includes("faculty")
                ? "Faculty Mentor"
                : "Member"
        );
        const linkedinUrl = normalizeLinkedInUrl(member.linkedin_url);

    return `
        <div class="team-card">

            <div class="team-card-top">
                ${photoHTML}
            </div>

            <div class="team-card-content">

                <h3>
                    ${escapeHtml(member.name || "Team Member")}
                </h3>

                <span class="team-role-badge">
                    ${escapeHtml(role)}
                </span>

                <p class="team-branch">
                    ${escapeHtml(member.branch || "Civil Engineering")}
                </p>
                ${linkedinUrl ? `
                    <a href="${escapeHtml(linkedinUrl)}" target="_blank" rel="noopener noreferrer"
                       class="team-linkedin-link" aria-label="View ${escapeHtml(member.name || "team member")} on LinkedIn">
                        View LinkedIn Profile
                    </a>
                ` : ""}

            </div>

        </div>
    `;
}
        // -----------------------------------------
        // BUILD PUBLIC TEAM SECTION
        // -----------------------------------------

        let html = "";

        // FACULTY MENTORS
        if (faculty.length > 0) {

            html += `
                <div class="team-category faculty-category">

                    <div class="team-category-heading">
                        <span>FACULTY</span>
                        <h2>Faculty Mentors</h2>
                        <p>
                            Faculty members guiding and supporting the Civil Engineering Club.
                        </p>
                    </div>

                    <div class="team-category-grid">
                        ${faculty
                            .map(member => createMemberCard(member, true))
                            .join("")}
                    </div>

                </div>
            `;
        }

        // STUDENTS
        if (students.length > 0) {

            html += `
                <div class="team-category student-category">

                    <div class="team-category-heading">
                        <span>STUDENTS</span>
                        <h2>Student Leadership & Members</h2>
                        <p>
                            Students working together to build a stronger Civil Engineering community.
                        </p>
                    </div>

                    <div class="team-category-grid">
                        ${students
                            .map(member => createMemberCard(member, true))
                            .join("")}
                    </div>

                </div>
            `;
        }

        container.innerHTML = html;

        container.querySelectorAll(".team-member-photo").forEach(image => {
            image.addEventListener("error", () => {
                const avatar = document.createElement("div");
                avatar.className = "team-avatar";
                avatar.textContent = image.dataset.fallbackInitials || "CE";
                image.parentElement.replaceWith(avatar);
            }, { once: true });
        });

    } catch (error) {

        console.error("Team error:", error);

        container.innerHTML = `
            <div class="empty-state">
                Failed to load team members.
            </div>
        `;
    }
}

// =========================================
// LOAD GALLERY
// =========================================

async function loadGallery() {

    const container = document.querySelector(".gallery-grid");
    const toggle = document.getElementById("publicGalleryToggle");

    if (!container) return;

    const { data, error } = await supabaseClient
        .from("gallery")
        .select("*")
        .order("uploaded_at", {
            ascending: false
        });

    if (error) {
        console.error("Gallery error:", error);
        container.replaceChildren();
        const emptyState = document.createElement("p");
        emptyState.className = "gallery-empty-state";
        emptyState.textContent = "Unable to load gallery photos.";
        container.appendChild(emptyState);
        if (toggle) toggle.hidden = true;
        return;
    }

    if (!data || data.length === 0) {
        container.replaceChildren();
        const emptyState = document.createElement("p");
        emptyState.className = "gallery-empty-state";
        emptyState.textContent = "No gallery photos available.";
        container.appendChild(emptyState);
        if (toggle) {
            toggle.hidden = true;
            toggle.setAttribute("aria-expanded", "false");
        }
        return;
    }

    container.replaceChildren();

    data.forEach((photo, index) => {

        const item = document.createElement("div");

        item.className = "gallery-item";
        item.hidden = index >= 6;

        // Make the first image the large gallery item
        if (index === 0) {
            item.classList.add("gallery-large");
        }

        // Actual image
        const img = document.createElement("img");

        img.src = photo.image_url;
        img.alt = photo.title || "Civil Engineering Club activity";

        // Prevent broken images from looking ugly
        img.onerror = () => {
            img.style.display = "none";
        };

        // Gallery content
        const content = document.createElement("div");

        content.className = "gallery-item-content";

        const category = document.createElement("span");
        category.textContent = photo.event_name || "EVENT";

        const title = document.createElement("h3");
        title.textContent = photo.title || "";

        content.appendChild(category);
        content.appendChild(title);

        // Add image + content
        item.appendChild(img);
        item.appendChild(content);

        // =========================================
        // CLICK IMAGE → OPEN FULL SIZE
        // =========================================

        item.addEventListener("click", () => {

            openGalleryLightbox(
                photo.image_url,
                photo.title || "Civil Engineering Club"
            );

        });

        container.appendChild(item);

    });

    if (toggle) {
        toggle.hidden = data.length <= 6;
        toggle.setAttribute("aria-expanded", "false");
        toggle.innerHTML = 'View More <span aria-hidden="true">→</span>';
    }
}

document.addEventListener("click", event => {
    const toggle = event.target.closest("#publicGalleryToggle");
    if (!toggle) return;

    const expanded = toggle.getAttribute("aria-expanded") === "true";
    document.querySelectorAll("#publicGallery .gallery-item").forEach((item, index) => {
        item.hidden = expanded && index >= 6;
    });

    toggle.setAttribute("aria-expanded", String(!expanded));
    toggle.innerHTML = expanded
        ? 'View More <span aria-hidden="true">→</span>'
        : 'View Less <span aria-hidden="true">↑</span>';
});
// =========================================
// GALLERY LIGHTBOX
// =========================================

function openGalleryLightbox(imageUrl, title = "") {

    // Remove existing lightbox if any
    const existing = document.querySelector(".gallery-lightbox");

    if (existing) {
        existing.remove();
    }

    const lightbox = document.createElement("div");

    lightbox.className = "gallery-lightbox";

    lightbox.innerHTML = `
        <button class="gallery-lightbox-close" aria-label="Close">
            &times;
        </button>

        <div class="gallery-lightbox-content">
        </div>
    `;

    const lightboxContent =
        lightbox.querySelector(".gallery-lightbox-content");

    const image = document.createElement("img");
    image.src = imageUrl;
    image.alt = title;
    lightboxContent.appendChild(image);

    if (title) {
        const caption = document.createElement("p");
        caption.textContent = title;
        lightboxContent.appendChild(caption);
    }

    document.body.appendChild(lightbox);

    // Close button
    const closeButton =
        lightbox.querySelector(".gallery-lightbox-close");

    closeButton.addEventListener("click", () => {
        lightbox.remove();
    });

    // Click outside image → close
    lightbox.addEventListener("click", (event) => {

        if (event.target === lightbox) {
            lightbox.remove();
        }

    });

    // ESC key → close
    document.addEventListener("keydown", function escapeHandler(event) {

        if (event.key === "Escape") {

            lightbox.remove();

            document.removeEventListener(
                "keydown",
                escapeHandler
            );

        }

    });

}

// =========================================
// LOAD ACHIEVEMENTS
// =========================================

async function loadAchievements() {
    const preview = document.getElementById("achievements-list");
    const catalog = document.getElementById("achievementsCatalog");
    if (!preview && !catalog) return;

    let { data, error } = await supabaseClient
        .from("achievements")
        .select("*")
        .eq("is_published", true)
        .order("is_featured", { ascending: false })
        .order("achievement_date", { ascending: false });

    if (error?.code === "42703") {
        console.warn("Achievement catalog migration is pending; loading existing achievement fields.");
        const legacyResult = await supabaseClient
            .from("achievements")
            .select("*")
            .order("achievement_date", { ascending: false });
        data = legacyResult.data;
        error = legacyResult.error;
    }

    if (error) {
        console.error("Achievements error:", error);
        const errorState = '<div class="empty-state">Unable to load achievements.</div>';
        if (preview) preview.innerHTML = errorState;
        if (catalog) catalog.innerHTML = errorState;
        return;
    }

    const achievements = data || [];
    if (!achievements.length) {
        const emptyState = '<div class="empty-state">No achievements published yet.</div>';
        if (preview) preview.innerHTML = emptyState;
        if (catalog) catalog.innerHTML = emptyState;
        return;
    }

    const yearFor = item => item.year || (item.achievement_date ? String(item.achievement_date).slice(0, 4) : "");
    const cardFor = (item, detailed) => {
        const image = safeAchievementAssetUrl(item.image_url);
        const metadata = [
            item.event_name || item.competition,
            item.award,
            yearFor(item),
            item.student_names,
            item.team_name
        ].filter(Boolean);
        const details = metadata.map(value => `<span>${escapeHtml(value)}</span>`).join("");
        return `
            <article class="achievement-card">
                ${image
                    ? `<div class="achievement-image"><img src="${escapeHtml(image)}" alt="${escapeHtml(item.title)}" loading="lazy"></div>`
                    : `<div class="achievement-image achievement-image-placeholder" aria-hidden="true"><span>Recognition</span></div>`}
                <div class="achievement-content">
                    ${item.category ? `<span class="achievement-category">${escapeHtml(item.category)}</span>` : ""}
                    <h3>${escapeHtml(item.title)}</h3>
                    ${details ? `<div class="achievement-card-meta">${details}</div>` : ""}
                    ${item.description ? `<p>${escapeHtml(item.description)}</p>` : ""}
                    ${detailed
                        ? `<button type="button" class="achievement-details-button" data-achievement-id="${escapeHtml(item.id)}">View Details <span aria-hidden="true">→</span></button>`
                        : `<a class="achievement-details-button" href="achievements.html?id=${encodeURIComponent(item.id)}">View Details <span aria-hidden="true">→</span></a>`}
                </div>
            </article>
        `;
    };

    if (preview) {
        const featured = achievements.filter(item => item.is_featured);
        const previewItems = (featured.length ? featured : achievements).slice(0, 3);
        preview.innerHTML = previewItems.map(item => cardFor(item, false)).join("");
    }

    if (catalog) {
        const search = document.getElementById("achievementSearch");
        const categoryFilter = document.getElementById("achievementCategoryFilter");
        const knownCategories = new Set([...categoryFilter.options].map(option => option.value).filter(Boolean));
        [...new Set(achievements.map(item => item.category).filter(Boolean))]
            .filter(category => !knownCategories.has(category))
            .sort()
            .forEach(category => categoryFilter.add(new Option(category, category)));

        const renderCatalog = () => {
            const query = (search.value || "").trim().toLocaleLowerCase();
            const category = categoryFilter.value;
            const filtered = achievements.filter(item => {
                if (category && item.category !== category) return false;
                const searchable = [
                    item.title, item.event_name, item.competition, item.award,
                    item.category, item.student_names, item.team_name, item.description,
                    yearFor(item)
                ].filter(Boolean).join(" ").toLocaleLowerCase();
                return !query || searchable.includes(query);
            });
            catalog.innerHTML = filtered.length
                ? filtered.map(item => cardFor(item, true)).join("")
                : '<div class="empty-state">No achievements match your search.</div>';
        };

        search.addEventListener("input", renderCatalog);
        categoryFilter.addEventListener("change", renderCatalog);
        catalog.addEventListener("click", event => {
            const button = event.target.closest("[data-achievement-id]");
            if (!button) return;
            const item = achievements.find(achievement => String(achievement.id) === button.dataset.achievementId);
            if (item) openAchievementDetails(item);
        });
        renderCatalog();

        const selectedId = new URLSearchParams(window.location.search).get("id");
        if (selectedId) {
            const selected = achievements.find(item => String(item.id) === selectedId);
            if (selected) openAchievementDetails(selected);
        }
    }
}

function safeAchievementAssetUrl(value) {
    if (!value || typeof value !== "string") return "";
    try {
        const url = new URL(value, window.location.href);
        return ["http:", "https:"].includes(url.protocol) ? url.href : "";
    } catch {
        return "";
    }
}

function openAchievementDetails(item) {
    const modal = document.getElementById("achievementDetailsModal");
    if (!modal) return;

    const year = item.year || (item.achievement_date ? String(item.achievement_date).slice(0, 4) : "");
    const category = document.getElementById("achievementDetailsCategory");
    const title = document.getElementById("achievementDetailsTitle");
    const meta = document.getElementById("achievementDetailsMeta");
    const description = document.getElementById("achievementDetailsDescription");
    const assets = document.getElementById("achievementDetailsAssets");
    category.textContent = item.category || "Achievement";
    title.textContent = item.title || "";
    description.textContent = item.description || "";
    description.hidden = !item.description;

    const fields = [
        ["Event / competition", item.event_name || item.competition],
        ["Award / recognition", item.award],
        ["Year", year],
        ["Student name(s)", item.student_names],
        ["Team name", item.team_name]
    ].filter(([, value]) => value);
    meta.innerHTML = fields.map(([label, value]) =>
        `<div><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`
    ).join("");

    let extraImages = Array.isArray(item.images) ? item.images : [];
    if (typeof item.images === "string") {
        try {
            const parsed = JSON.parse(item.images);
            if (Array.isArray(parsed)) extraImages = parsed;
        } catch {
            extraImages = [];
        }
    }
    const photos = [item.image_url, ...extraImages]
        .map(safeAchievementAssetUrl)
        .filter((url, index, list) => url && list.indexOf(url) === index);
    const linkedAssets = [
        ...photos.map((url, index) => ({ url, label: `Achievement photograph ${index + 1}`, image: true })),
        ...(item.certificate_url ? [{ url: safeAchievementAssetUrl(item.certificate_url), label: "View certificate" }] : []),
        ...(item.poster_url ? [{ url: safeAchievementAssetUrl(item.poster_url), label: "View poster" }] : [])
    ].filter(asset => asset.url);
    assets.innerHTML = linkedAssets.map(asset => asset.image
        ? `<a class="achievement-asset-photo" href="${escapeHtml(asset.url)}" target="_blank" rel="noopener noreferrer"><img src="${escapeHtml(asset.url)}" alt="${escapeHtml(asset.label)}" loading="lazy"></a>`
        : `<a class="achievement-asset-link" href="${escapeHtml(asset.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(asset.label)} <span aria-hidden="true">↗</span></a>`
    ).join("");
    assets.hidden = !linkedAssets.length;
    modal.classList.add("active");
    modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
}

document.addEventListener("click", event => {
    if (event.target.closest("[data-close-achievement-modal]")) {
        const modal = document.getElementById("achievementDetailsModal");
        if (modal) {
            modal.classList.remove("active");
            modal.setAttribute("aria-hidden", "true");
            document.body.classList.remove("modal-open");
        }
    }
});

document.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    const modal = document.getElementById("achievementDetailsModal");
    if (modal?.classList.contains("active")) {
        modal.classList.remove("active");
        modal.setAttribute("aria-hidden", "true");
        document.body.classList.remove("modal-open");
    }
});


// =========================================
// LOAD WEBSITE SETTINGS
// =========================================

async function loadWebsiteSettings() {

    const { data, error } = await supabaseClient
        .from("club_settings")
        .select("*")
        .limit(1)
        .single();

    if (error) {
        console.error("Settings error:", error);
        const contactEmail = document.getElementById("contactEmailDisplay");
        if (contactEmail?.parentElement) contactEmail.parentElement.hidden = true;
        return;
    }

    if (!data) return;

    const logoImages = document.querySelectorAll(".website-logo");
    const defaultLogos = document.querySelectorAll(".default-logo-mark");
    logoImages.forEach(image => {
        image.hidden = !data.logo_url;
        image.src = data.logo_url || "";
        image.onerror = () => {
            image.hidden = true;
            image.removeAttribute("src");
            image.parentElement.querySelector(".default-logo-mark")?.removeAttribute("hidden");
        };
    });
    defaultLogos.forEach(mark => {
        mark.hidden = Boolean(data.logo_url);
    });

    document
        .querySelectorAll(".logo h2")
        .forEach(element => {
            element.textContent = data.club_name || "Civil Club";
        });

    document
        .querySelectorAll(".logo span")
        .forEach(element => {
            element.textContent = `${data.institution_name || "NMIT"} • ${data.department_name || "Civil Engineering"}`;
        });

    const heroText = document.querySelector(".hero-content > p");
    if (heroText && data.description) {
        heroText.textContent = data.description;
    }

    const contactEmail = data.contact_email || "";
    const contactLink = document.querySelector(".contact-link");
    const emailDisplay = document.getElementById("contactEmailDisplay");

    if (contactLink) {
        contactLink.hidden = !contactEmail;
        contactLink.href = contactEmail ? `mailto:${contactEmail}` : "#";
        if (contactEmail) {
            contactLink.setAttribute("aria-label", `Contact the club at ${contactEmail}`);
        }
    }

    if (emailDisplay) {
        emailDisplay.parentElement.hidden = !contactEmail;
        emailDisplay.textContent = contactEmail;
    }

    const footerClubName = document.querySelector(".footer-content h2");
    if (footerClubName) {
        footerClubName.textContent = data.club_name || "Civil Club";
    }

    const footerAddress = document.querySelector(".footer-content p");
    if (footerAddress) {
        footerAddress.innerHTML = `${escapeHtml(data.department_name || "Department of Civil Engineering")}<br>${escapeHtml(data.institution_name || "NMIT")}`;
    }
}


// =========================================
// REVEAL ANIMATION
// =========================================

function initializeRevealAnimations() {

    const revealElements =
        document.querySelectorAll(
            ".section-heading, .about-card, .project-card, .event-card, .team-card, .gallery-item"
        );

    const observer =
        new IntersectionObserver(
            entries => {

                entries.forEach(entry => {

                    if (entry.isIntersecting) {

                        entry.target.classList.add("visible");

                        observer.unobserve(
                            entry.target
                        );

                    }

                });

            },
            {
                threshold: 0.12
            }
        );

    revealElements.forEach(element => {
        observer.observe(element);
    });

}

document.getElementById("projectSubmissionForm")?.addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitButton = form.querySelector("button[type='submit']");
    const message = document.getElementById("projectSubmissionMessage");
    const data = Object.fromEntries(new FormData(form).entries());
    const submitterName = String(data.submitter_name || "").trim();
    const submitterEmail = String(data.submitter_email || "").trim().toLowerCase();
    const memberDetails = String(data.team_members || "").split("\n").map(line => line.trim()).filter(Boolean);
    const memberEmails = String(data.team_member_emails || "").split("\n").map(line => line.trim()).filter(Boolean);
    if (!submitterName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(submitterEmail) || submitterEmail.length > 254) {
        if (message) message.textContent = "Enter your name and a valid college email address.";
        return;
    }
    if (memberDetails.length !== memberEmails.length ||
        memberEmails.some(email => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)) {
        if (message) message.textContent = "Enter one valid team-member email per name, in the same order.";
        return;
    }
    const teamMembers = memberDetails.map((details, index) => {
        const [fullName, memberRole] = details.split(/\s+[—–|]\s+/);
        return {
            details,
            full_name: fullName.trim() || details,
            member_role: memberRole || null,
            email: memberEmails[index].toLowerCase()
        };
    });
    submitButton.disabled = true;
    submitButton.textContent = "Submitting...";
    if (message) message.textContent = "";

    try {
        const { data: result, error } = await supabaseClient.functions.invoke("project-notifications", {
            body: {
                action: "submit-project",
                submission: {
                    title: data.title,
                    category: data.category,
                    description: data.description,
                    technologies: data.technologies || null,
                    github_url: data.github_url || null,
                    live_url: data.live_url || null,
                    demo_video_url: data.demo_video_url || null,
                    submitter_name: submitterName,
                    submitter_email: submitterEmail,
                    team_members: teamMembers
                }
            }
        });
        if (error) throw error;
        if (result?.error) throw new Error(result.error);
        form.reset();
        if (message) message.textContent = "Project submitted successfully. An administrator will review it before publication.";
    } catch (error) {
        if (message) message.textContent = `Submission failed: ${error.message}`;
    } finally {
        submitButton.disabled = false;
        submitButton.textContent = "Submit for Review";
    }
});

let eventRegistrationTrigger = null;

function closeEventModal() {
    const modal = document.getElementById("eventRegistrationModal");
    modal?.classList.remove("active");
    eventRegistrationTrigger?.focus();
    eventRegistrationTrigger = null;
    modal?.setAttribute("aria-hidden", "true");
    document.body.classList.remove("modal-open");
}

document.addEventListener("click", event => {
    const button = event.target.closest(".event-register-button");
    if (button) {
        const deadline = button.dataset.deadline;
        if (button.textContent.trim() === "Registration Closed" ||
            (deadline && new Date(deadline).getTime() < Date.now())) {
            alert("Registration for this event is closed.");
            return;
        }
        eventRegistrationTrigger = button;
        document.getElementById("registrationEventId").value = button.dataset.eventId;
        document.getElementById("eventRegistrationTitle").textContent = `Register — ${button.dataset.eventTitle}`;
        document.getElementById("eventRegistrationDeadline").textContent = deadline
            ? `Registration deadline: ${new Date(deadline).toLocaleString("en-IN")}`
            : "Registration deadline will be announced.";
        document.getElementById("eventRegistrationModal").classList.add("active");
        document.getElementById("eventRegistrationModal").setAttribute("aria-hidden", "false");
        document.body.classList.add("modal-open");
        window.requestAnimationFrame(() => document.getElementById("eventModalClose")?.focus());
    }
    if (event.target.closest("#eventModalClose") || event.target.matches("[data-close-event-modal]")) closeEventModal();
});

document.getElementById("participationType")?.addEventListener("change", event => {
    const teamField = document.getElementById("teamNameField");
    const isTeam = event.target.value === "team";
    teamField.hidden = !isTeam;
    teamField.querySelector("input").required = isTeam;
});

document.getElementById("eventRegistrationForm")?.addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitButton = form.querySelector("button[type='submit']");
    const message = document.getElementById("eventRegistrationMessage");
    const data = Object.fromEntries(new FormData(form).entries());
    submitButton.disabled = true;
    submitButton.textContent = "Registering...";
    if (message) message.textContent = "";

    const { error } = await supabaseClient.from("event_registrations").insert({
        event_id: Number(data.event_id),
        full_name: data.full_name,
        usn: data.usn.trim().toUpperCase(),
        email: data.email.trim().toLowerCase(),
        phone: data.phone,
        department: data.department,
        academic_year: data.academic_year,
        participation_type: data.participation_type,
        team_name: data.participation_type === "team" ? data.team_name : null
    });

    if (error) {
        if (message) message.textContent = error.code === "23505"
            ? "This USN or email is already registered for the event."
            : `Registration failed: ${error.message}`;
    } else {
        form.reset();
        if (message) message.textContent = "Registration confirmed. Please retain this confirmation for the event.";
    }
    submitButton.disabled = false;
    submitButton.textContent = "Complete Registration";
});


// =========================================
// INITIALIZE WEBSITE
// =========================================

async function loadPublicAnnouncements() {
    const container = document.getElementById("publicAnnouncements");
    if (!container) return;
    const { data, error } = await supabaseClient.from("announcements")
        .select("title,content,created_at")
        .eq("is_published", true)
        .order("created_at", { ascending: false })
        .limit(3);
    if (error) {
        console.error("Announcements error:", error);
        container.textContent = "Unable to load announcements.";
        return;
    }
    container.replaceChildren();
    if (!data?.length) {
        const empty = document.createElement("p");
        empty.className = "empty-state";
        empty.textContent = "No announcements have been published.";
        container.appendChild(empty);
        return;
    }
    data.forEach(item => {
        const card = document.createElement("article");
        card.className = "announcement-card";
        const date = document.createElement("time");
        date.dateTime = item.created_at;
        date.textContent = new Date(item.created_at).toLocaleDateString("en-IN", {
            day: "numeric", month: "long", year: "numeric"
        });
        const title = document.createElement("h3");
        title.textContent = item.title;
        const content = document.createElement("p");
        content.textContent = item.content || "";
        card.append(date, title, content);
        container.appendChild(card);
    });
}

async function initializeWebsite() {

    console.log(
        "Civil Club website loading..."
    );

    await Promise.allSettled([
        loadWebsiteSettings(),
        loadProjects(),
        loadEvents(),
        loadTeam(),
        loadGallery(),
        loadAchievements(),
        loadPublicAnnouncements()
    ]);

    initializeRevealAnimations();

    console.log(
        "Civil Club website loaded successfully."
    );
}

initializeWebsite();