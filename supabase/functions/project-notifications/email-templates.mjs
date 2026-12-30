const CLUB_NAME = "Civil Club NMIT";

export function isValidEmail(value) {
  return typeof value === "string" &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) &&
    value.trim().length <= 254;
}

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

export function publicProjectUrl(siteUrl, projectId) {
  const url = new URL("projects.html", `${siteUrl.replace(/\/$/, "")}/`);
  url.searchParams.set("project", String(projectId));
  return url.href;
}

export function idempotencyKey(eventKey) {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(eventKey))
    .then((digest) => `civilclub-${Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("")}`);
}

export function buildNotificationEmail(delivery, siteUrl) {
  const name = delivery.recipient_name || "Student";
  const title = delivery.entity_title || "your project";
  let subject;
  let paragraphs;

  if (delivery.event_type === "project_approved") {
    subject = "Your Civil Club NMIT Project Has Been Approved!";
    paragraphs = [
      "Congratulations!",
      `Your project, "${title}", has been reviewed and approved by the Civil Club NMIT administration team.`,
      "Your submission has successfully passed the review process and is eligible for publication on our website.",
      "You will receive another notification once your project is published.",
      "Thank you for sharing your work with us.",
    ];
  } else if (delivery.event_type === "project_rejected") {
    subject = "Update on Your Civil Club NMIT Project Submission";
    paragraphs = [
      `Thank you for submitting "${title}" to Civil Club NMIT.`,
      "After review, we are unable to approve this project at this time.",
      ...(delivery.rejection_reason
        ? [`Administrator feedback: ${delivery.rejection_reason}`]
        : ["We encourage you to continue refining your work and submit again in the future."]),
      "Thank you for your interest and for sharing your work with us.",
    ];
  } else if (delivery.event_type === "project_published") {
    subject = "Your Project Is Now Published on the Civil Club NMIT Website!";
    const projectUrl = publicProjectUrl(siteUrl, delivery.project_id);
    paragraphs = [
      `We are happy to inform you that your team project, "${title}", has been successfully published on the official Civil Club NMIT website.`,
      "Your work is now available for visitors to explore.",
      `Visit your project: ${projectUrl}`,
      `Explore more student work on the Civil Club NMIT website: ${siteUrl}`,
      "Congratulations to you and your entire team!",
      "Thank you for being part of Civil Club NMIT.",
    ];
  } else if (delivery.event_type === "member_welcome") {
    subject = "Welcome to Civil Club NMIT!";
    paragraphs = [
      "Welcome to Civil Club NMIT!",
      "We are pleased to have you as a member of the Civil Club at NMIT.",
      "Through the club, you can participate in technical activities, workshops, events, competitions and student projects.",
      "We look forward to seeing your ideas, skills and contributions.",
      `Stay connected through our official website: ${siteUrl}`,
      "Welcome aboard!",
    ];
  } else {
    throw new Error("Unsupported notification type.");
  }

  const text = [
    `Dear ${name},`,
    "",
    ...paragraphs,
    "",
    "Regards,",
    CLUB_NAME,
    "NMIT Bangalore",
  ].join("\n\n");
  const htmlParagraphs = paragraphs.map((paragraph) => {
    const escaped = escapeHtml(paragraph);
    const projectUrl = delivery.event_type === "project_published"
      ? publicProjectUrl(siteUrl, delivery.project_id)
      : null;
    if (projectUrl && paragraph.endsWith(projectUrl)) {
      return `<p>Visit your project: <a href="${escapeHtml(projectUrl)}">${escapeHtml(projectUrl)}</a></p>`;
    }
    if (paragraph.endsWith(siteUrl)) {
      const label = delivery.event_type === "member_welcome"
        ? "Stay connected through our official website:"
        : "Explore more student work on the Civil Club NMIT website:";
      return `<p>${label} <a href="${escapeHtml(siteUrl)}">${escapeHtml(siteUrl)}</a></p>`;
    }
    return `<p>${escaped}</p>`;
  }).join("");

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <style>
      @media only screen and (max-width: 480px) {
        .email-shell { padding: 16px 8px !important; }
        .email-header, .email-content, .email-footer { padding-left: 18px !important; padding-right: 18px !important; }
        .email-title { font-size: 21px !important; }
      }
    </style>
  </head>
  <body style="margin:0;background:#f4f0e6;color:#252b33;font-family:Arial,Helvetica,sans-serif;">
    <div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(subject)}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" class="email-shell" style="padding:28px 12px;background:#f4f0e6;">
      <tr><td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#fff;border-radius:12px;overflow:hidden;">
          <tr><td class="email-header" style="padding:24px 30px;background:#24483c;color:#f4f0e6;">
            <p style="margin:0;color:#e7c879;font-size:12px;letter-spacing:1.5px;">NMIT · CIVIL ENGINEERING</p>
            <h1 class="email-title" style="margin:8px 0 0;font-size:24px;">Civil Club</h1>
          </td></tr>
          <tr><td class="email-content" style="padding:28px 30px;line-height:1.65;">
            <p style="margin-top:0;">Dear ${escapeHtml(name)},</p>
            ${htmlParagraphs}
            <p style="margin-bottom:0;">Regards,<br><strong>${CLUB_NAME}</strong><br>NMIT Bangalore</p>
          </td></tr>
          <tr><td class="email-footer" style="padding:14px 30px;background:#dce6ef;color:#252b33;font-size:12px;">
            Civil Club NMIT · NMIT Bangalore
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;

  return { subject, html, text };
}
