const SUPABASE_URL = "https://glndtqrdalbsggzszfcv.supabase.co";
const SUPABASE_KEY = "sb_publishable_Td0EeZNm8bY8fFmubDrKAQ_3DAvzR_a";
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const inviteForm = document.getElementById("acceptInviteForm");
const inviteStatus = document.getElementById("inviteStatus");
const inviteMessage = document.getElementById("acceptInviteMessage");
const inviteButton = document.getElementById("acceptInviteButton");

async function initializeInvitation() {
    const { data, error } = await supabaseClient.auth.getSession();
    if (error || !data.session) {
        inviteStatus.textContent = "This invitation link is invalid or expired. Ask a Super Admin to send a new invitation.";
        return;
    }
    inviteStatus.hidden = true;
    inviteForm.hidden = false;
}

inviteForm.addEventListener("submit", async event => {
    event.preventDefault();
    const password = document.getElementById("newPassword").value;
    const confirmation = document.getElementById("confirmPassword").value;
    if (password.length < 12) {
        inviteMessage.textContent = "Use a password with at least 12 characters.";
        return;
    }
    if (password !== confirmation) {
        inviteMessage.textContent = "The passwords do not match.";
        return;
    }

    inviteButton.disabled = true;
    inviteButton.textContent = "Activating account…";
    inviteMessage.textContent = "";
    const { error: passwordError } = await supabaseClient.auth.updateUser({ password });
    if (passwordError) {
        inviteMessage.textContent = passwordError.message;
        inviteButton.disabled = false;
        inviteButton.textContent = "Set Password & Accept";
        return;
    }

    const { error: activationError } = await supabaseClient.functions.invoke("admin-management", {
        body: { action: "accept-invitation" },
    });
    if (activationError) {
        inviteMessage.textContent = `Password saved, but invitation activation failed: ${activationError.message}. You may retry this page or ask for a new invitation.`;
        inviteButton.disabled = false;
        inviteButton.textContent = "Retry Activation";
        return;
    }

    await supabaseClient.auth.signOut();
    window.location.replace("login.html?invitation=accepted");
});

initializeInvitation();
